// server/handlers/nomina.vacaciones.js
// CRUD de vacaciones por empleado y guardia fail-open para escrituras de asistencia.
import { json, jsonError, isValidUuid } from '../lib/utils.js'
import { validateOperator } from '../lib/auth.js'
import { requireCapacidad } from '../lib/permissions.js'
import { registrarAuditoria } from '../lib/audit.js'
import { nominaTenantFilter } from '../lib/nominaTenant.js'
import { validarRangoVacaciones } from '../lib/nominaVacaciones.js'
import {
  fechaNominaValida,
  svcHeaders,
  tenantGuard,
  textoNominaValido,
} from './nomina.shared.js'

const MS_DIA = 24 * 60 * 60 * 1000
const MAX_RANGO_CONSULTA_DIAS = 800

function formatearDiaMes(fecha) {
  const iso = String(fecha || '').slice(0, 10)
  if (!/^\d{4}-\d{2}-\d{2}$/.test(iso)) return iso
  return `${iso.slice(8, 10)}/${iso.slice(5, 7)}`
}

/**
 * Consulta si el empleado tiene vacaciones activas (no anuladas) en `fecha`.
 * Devuelve la fila `{ id, desde, hasta, nota }` o `null`.
 */
export async function fetchVacacionDelDia(env, headers, operador, empleadoId, fecha) {
  if (!empleadoId || !fechaNominaValida(fecha)) return null
  try {
    const response = await fetch(
      `${env.SUPABASE_URL}/rest/v1/nomina_vacaciones?empleado_id=eq.${empleadoId}&anulada=eq.false&desde=lte.${fecha}&hasta=gte.${fecha}${nominaTenantFilter(operador.cuenta_id)}&select=id,desde,hasta,nota&limit=1`,
      { headers },
    )
    if (!response.ok) return null
    const [row] = await response.json()
    return row || null
  } catch {
    return null
  }
}

/**
 * Guardia fail-open para handlers de asistencia: si el empleado está de
 * vacaciones en `fecha`, devuelve un 409 claro; ante error de red o tabla
 * faltante permite continuar (el motor ya ignora esos días).
 */
export async function bloqueoPorVacaciones(env, headers, operador, empleadoId, fecha, request) {
  try {
    const vac = await fetchVacacionDelDia(env, headers, operador, empleadoId, fecha)
    if (!vac) return null
    return jsonError(
      `Está de vacaciones del ${formatearDiaMes(vac.desde)} al ${formatearDiaMes(vac.hasta)}; anula o ajusta las vacaciones para registrar asistencia`,
      409,
      request,
    )
  } catch {
    return null
  }
}

async function periodoCerradoQueSolapa(env, headers, cuentaId, desde, hasta) {
  const response = await fetch(
    `${env.SUPABASE_URL}/rest/v1/nomina_periodos?desde=lte.${hasta}&hasta=gte.${desde}&estado=neq.abierto${nominaTenantFilter(cuentaId)}&select=id,nombre,estado&limit=1`,
    { headers },
  )
  if (!response.ok) return { error: true, row: null }
  const [row] = await response.json()
  return { error: false, row: row || null }
}

export async function handleGetVacaciones(request, env) {
  const v = await validateOperator(request, env)
  if (v.error) return v.error
  const { operador, headers } = v
  const denegadoVer = requireCapacidad(operador, 'verNomina', request)
  if (denegadoVer) return denegadoVer
  const tenantError = tenantGuard(operador, request)
  if (tenantError) return tenantError

  const url = new URL(request.url)
  const desde = url.searchParams.get('desde')
  const hasta = url.searchParams.get('hasta')
  const empleadoId = url.searchParams.get('empleadoId')

  if (!fechaNominaValida(desde) || !fechaNominaValida(hasta)) {
    return jsonError('Rango de fechas inválido', 400, request)
  }
  const rangoMs = Date.parse(`${hasta}T12:00:00Z`) - Date.parse(`${desde}T12:00:00Z`)
  if (rangoMs < 0 || rangoMs > MAX_RANGO_CONSULTA_DIAS * MS_DIA) {
    return jsonError(`El rango debe estar entre 0 y ${MAX_RANGO_CONSULTA_DIAS} días`, 400, request)
  }
  if (empleadoId && !isValidUuid(empleadoId)) {
    return jsonError('empleadoId inválido', 400, request)
  }

  const empleadoFilter = empleadoId ? `&empleado_id=eq.${empleadoId}` : ''
  const response = await fetch(
    `${env.SUPABASE_URL}/rest/v1/nomina_vacaciones?anulada=eq.false&desde=lte.${hasta}&hasta=gte.${desde}${nominaTenantFilter(operador.cuenta_id)}${empleadoFilter}&select=id,empleado_id,desde,hasta,nota,creado_en&order=desde.asc&limit=500`,
    { headers },
  )
  if (!response.ok) {
    const detalle = await response.text().catch(() => '')
    if (response.status === 404 || detalle.includes('PGRST205') || detalle.includes('42P01') || detalle.includes('nomina_vacaciones')) {
      console.warn('[nomina] Falta la migración 271 (vacaciones); se devuelve lista vacía')
      return json([], 200, request)
    }
    return jsonError('Error al leer vacaciones', 500, request)
  }
  return json(await response.json() ?? [], 200, request)
}

export async function handleCrearVacaciones(request, env) {
  const v = await validateOperator(request, env)
  if (v.error) return v.error
  const { operador, headers, ip } = v
  const denegadoAdmin = requireCapacidad(operador, 'administrarNomina', request)
  if (denegadoAdmin) return denegadoAdmin
  const tenantError = tenantGuard(operador, request)
  if (tenantError) return tenantError

  let body
  try { body = await request.json() } catch { return jsonError('Body inválido', 400, request) }
  const { empleadoId, desde, hasta, nota } = body || {}
  if (!empleadoId || !isValidUuid(empleadoId)) return jsonError('empleadoId inválido', 400, request)

  const rango = validarRangoVacaciones({ desde, hasta })
  if (!rango.ok) return jsonError(rango.error, 400, request)
  if (!textoNominaValido(nota, 300)) return jsonError('La nota no puede superar 300 caracteres', 400, request)

  const tenantFilter = nominaTenantFilter(operador.cuenta_id)
  const [empRes, overlapRes, cerradoCheck] = await Promise.all([
    fetch(`${env.SUPABASE_URL}/rest/v1/clientes?id=eq.${empleadoId}&tipo_cliente=eq.personal${tenantFilter}&select=id&limit=1`, { headers }),
    fetch(`${env.SUPABASE_URL}/rest/v1/nomina_vacaciones?empleado_id=eq.${empleadoId}&anulada=eq.false&desde=lte.${rango.hasta}&hasta=gte.${rango.desde}${tenantFilter}&select=id,desde,hasta&limit=1`, { headers }),
    periodoCerradoQueSolapa(env, headers, operador.cuenta_id, rango.desde, rango.hasta),
  ])

  if (!empRes.ok) return jsonError('No se pudo verificar el empleado', 500, request)
  const [empleado] = await empRes.json()
  if (!empleado) return jsonError('Empleado no encontrado', 404, request)

  if (!overlapRes.ok) return jsonError('No se pudieron verificar vacaciones existentes', 500, request)
  const [solape] = await overlapRes.json()
  if (solape) {
    return jsonError(`Ya tiene vacaciones del ${formatearDiaMes(solape.desde)} al ${formatearDiaMes(solape.hasta)}`, 409, request)
  }

  if (cerradoCheck.error) return jsonError('No se pudo verificar el estado de los períodos', 500, request)
  if (cerradoCheck.row) {
    return jsonError(`El período «${cerradoCheck.row.nombre}» ya está cerrado; reábrelo para registrar estas vacaciones`, 409, request)
  }

  const payload = {
    empleado_id: empleadoId,
    desde: rango.desde,
    hasta: rango.hasta,
    nota: nota?.trim() || null,
    cuenta_id: operador.cuenta_id,
    creado_por: operador.id,
  }
  const response = await fetch(`${env.SUPABASE_URL}/rest/v1/nomina_vacaciones?select=id,empleado_id,desde,hasta,nota,anulada,creado_en`, {
    method: 'POST',
    headers: svcHeaders(env, 'return=representation'),
    body: JSON.stringify(payload),
  })
  if (!response.ok) return jsonError('No se pudieron registrar las vacaciones', 500, request)
  const [vacaciones] = await response.json()

  registrarAuditoria(env, svcHeaders(env, 'return=minimal'), {
    usuarioId: operador.id,
    usuarioNombre: operador.nombre,
    usuarioRol: operador.rol,
    cuentaId: operador.cuenta_id,
    categoria: 'NOMINA',
    accion: 'CREAR_VACACIONES',
    entidadTipo: 'nomina_vacaciones',
    entidadId: vacaciones?.id || null,
    meta: { empleadoId, desde: rango.desde, hasta: rango.hasta },
    ip,
  }).catch(() => {})

  return json({ ok: true, vacaciones }, 201, request)
}

export async function handleAnularVacaciones(request, env) {
  const v = await validateOperator(request, env)
  if (v.error) return v.error
  const { operador, headers, ip } = v
  const denegadoAdmin = requireCapacidad(operador, 'administrarNomina', request)
  if (denegadoAdmin) return denegadoAdmin
  const tenantError = tenantGuard(operador, request)
  if (tenantError) return tenantError

  let body
  try { body = await request.json() } catch { return jsonError('Body inválido', 400, request) }
  const { id } = body || {}
  if (!id || !isValidUuid(id)) return jsonError('id inválido', 400, request)

  const tenantFilter = nominaTenantFilter(operador.cuenta_id)
  const recordResponse = await fetch(
    `${env.SUPABASE_URL}/rest/v1/nomina_vacaciones?id=eq.${id}&anulada=eq.false${tenantFilter}&select=id,empleado_id,desde,hasta,nota&limit=1`,
    { headers },
  )
  if (!recordResponse.ok) return jsonError('No se pudieron consultar las vacaciones', 500, request)
  const [record] = await recordResponse.json()
  if (!record) return jsonError('Vacaciones no encontradas o ya anuladas', 404, request)

  const cerradoCheck = await periodoCerradoQueSolapa(env, headers, operador.cuenta_id, record.desde, record.hasta)
  if (cerradoCheck.error) return jsonError('No se pudo verificar el estado de los períodos', 500, request)
  if (cerradoCheck.row) {
    return jsonError(`El período «${cerradoCheck.row.nombre}» ya está cerrado; reábrelo para anular estas vacaciones`, 409, request)
  }

  const patchResponse = await fetch(
    `${env.SUPABASE_URL}/rest/v1/nomina_vacaciones?id=eq.${id}&anulada=eq.false${tenantFilter}&select=id,empleado_id,desde,hasta,anulada,anulada_en`,
    {
      method: 'PATCH',
      headers: svcHeaders(env, 'return=representation'),
      body: JSON.stringify({
        anulada: true,
        anulada_en: new Date().toISOString(),
        anulada_por: operador.id,
      }),
    },
  )
  if (!patchResponse.ok) return jsonError('Error al anular las vacaciones', 500, request)
  const [actualizada] = await patchResponse.json()
  if (!actualizada) return jsonError('Las vacaciones ya fueron modificadas. Actualiza la vista.', 409, request)

  registrarAuditoria(env, svcHeaders(env, 'return=minimal'), {
    usuarioId: operador.id,
    usuarioNombre: operador.nombre,
    usuarioRol: operador.rol,
    cuentaId: operador.cuenta_id,
    categoria: 'NOMINA',
    accion: 'ANULAR_VACACIONES',
    entidadTipo: 'nomina_vacaciones',
    entidadId: id,
    meta: { empleadoId: record.empleado_id, desde: record.desde, hasta: record.hasta },
    ip,
  }).catch(() => {})

  return json({ ok: true, vacaciones: actualizada }, 200, request)
}
