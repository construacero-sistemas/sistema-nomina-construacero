// server/handlers/finanzas.subcategorias.js
// Handlers de gestión de subcategorías financieras (crear / baja / restaurar / renombrar).
import { json, jsonError, isValidUuid } from '../lib/utils.js'
import { validateOperator, supaServiceHeaders } from '../lib/auth.js'
import { registrarAuditoria } from '../lib/audit.js'
import { requireCapacidad } from '../lib/permissions.js'
import { DEFAULT_SUBCATEGORIES, capitalizarPalabras } from '../lib/finanzasUtils.js'

function serviceHeaders(env, prefer = 'return=representation') {
  return { ...supaServiceHeaders(env), Prefer: prefer }
}

function accountFilter(accountId) {
  return `cuenta_id=eq.${encodeURIComponent(accountId)}`
}

function operarContext(request, env) {
  return validateOperator(request, env).then(result => {
    if (result.error) return result
    const denied = requireCapacidad(result.operador, 'operarFinanzas', request)
    if (denied) return { error: denied }
    if (!isValidUuid(result.operador.cuenta_id)) {
      return { error: jsonError('Cuenta inválida', 403, request) }
    }
    return result
  })
}

async function readBody(request) {
  try {
    return { body: await request.json() }
  } catch {
    return { error: jsonError('Body inválido', 400, request) }
  }
}

function claveNombre(nombre) {
  const base = String(nombre || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
    .replace(/[^a-z0-9ñ ]/g, ' ').replace(/\s+/g, ' ').trim()
  return base.length > 4 ? base.replace(/s$/, '') : base
}

function esSubcategoriaPredeterminada(categoriaNombre, nombre) {
  const defaults = DEFAULT_SUBCATEGORIES[String(categoriaNombre || '').toLowerCase().trim()] || []
  return defaults.some(s => s.toLowerCase() === String(nombre || '').toLowerCase().trim())
}

async function subcategoriaParecida(env, cuentaId, categoriaNombre, nombre) {
  const response = await fetch(
    `${env.SUPABASE_URL}/rest/v1/finanzas_subcategorias?${accountFilter(cuentaId)}` +
      `&categoria_nombre=ilike.${encodeURIComponent(categoriaNombre)}&activo=eq.true&select=nombre&limit=200`,
    { headers: serviceHeaders(env, 'return=minimal') },
  )
  const activas = response.ok ? await response.json().catch(() => []) : []
  const defaults = DEFAULT_SUBCATEGORIES[categoriaNombre.toLowerCase().trim()] || []
  const todas = [...(Array.isArray(activas) ? activas.map(a => a.nombre) : []), ...defaults]
  const clave = claveNombre(nombre)
  return todas.find(n => n.trim().toLowerCase() !== nombre.trim().toLowerCase() && claveNombre(n) === clave) || null
}

export async function handleCrearFinanzasSubcategoria(request, env) {
  const context = await operarContext(request, env)
  if (context.error) return context.error
  const parsed = await readBody(request)
  if (parsed.error) return parsed.error

  const categoriaNombre = String(parsed.body?.categoriaNombre || parsed.body?.categoria_nombre || '').trim()
  const nombre = capitalizarPalabras(parsed.body?.nombre || '')
  if (!categoriaNombre || categoriaNombre.length > 80) return jsonError('Categoría requerida (máx. 80 caracteres)', 400, request)
  if (!nombre || nombre.length < 2 || nombre.length > 80) return jsonError('Nombre de subcategoría inválido (2-80 caracteres)', 400, request)

  if (esSubcategoriaPredeterminada(categoriaNombre, nombre)) {
    return jsonError('Esa subcategoría ya existe como predeterminada', 409, request)
  }

  const parecida = await subcategoriaParecida(env, context.operador.cuenta_id, categoriaNombre, nombre)
  if (parecida) {
    return json({ error: `Ya existe una subcategoría parecida: «${parecida}». Úsala en lugar de crear otra.`, code: 'SUBCATEGORIA_PARECIDA', parecida }, 409, request)
  }

  const response = await fetch(`${env.SUPABASE_URL}/rest/v1/finanzas_subcategorias`, {
    method: 'POST',
    headers: serviceHeaders(env),
    body: JSON.stringify({
      cuenta_id: context.operador.cuenta_id,
      categoria_nombre: categoriaNombre,
      nombre,
      creado_por: context.operador.id,
    }),
  })
  if (!response.ok) {
    const detail = (await response.text()).toLowerCase()
    if (!detail.includes('unique')) return jsonError('No se pudo crear la subcategoría', 500, request)

    const lookup = await fetch(
      `${env.SUPABASE_URL}/rest/v1/finanzas_subcategorias?${accountFilter(context.operador.cuenta_id)}` +
        `&categoria_nombre=ilike.${encodeURIComponent(categoriaNombre)}&nombre=ilike.${encodeURIComponent(nombre)}&select=id,categoria_nombre,nombre,activo&limit=1`,
      { headers: serviceHeaders(env, 'return=minimal') },
    )
    const [existing] = lookup.ok ? await lookup.json().catch(() => []) : []
    if (!existing || existing.activo) return jsonError('La subcategoría ya existe', 409, request)

    const reactivar = await fetch(
      `${env.SUPABASE_URL}/rest/v1/finanzas_subcategorias?id=eq.${encodeURIComponent(existing.id)}&${accountFilter(context.operador.cuenta_id)}`,
      { method: 'PATCH', headers: serviceHeaders(env), body: JSON.stringify({ activo: true }) },
    )
    if (!reactivar.ok) return jsonError('No se pudo reactivar la subcategoría', 500, request)
    const [row] = await reactivar.json().catch(() => [])
    return json({ ok: true, subcategoria: row, reactivada: true }, 200, request)
  }

  const [row] = await response.json()
  registrarAuditoria(env, serviceHeaders(env, 'return=minimal'), {
    usuarioId: context.operador.id, usuarioNombre: context.operador.nombre,
    usuarioRol: context.operador.rol, cuentaId: context.operador.cuenta_id,
    categoria: 'FINANZAS', accion: 'SUBCATEGORIA_CREADA', entidadTipo: 'finanzas_subcategorias',
    entidadId: row?.id || null, meta: { categoria_nombre: categoriaNombre, nombre }, ip: context.ip,
  }).catch(() => {})
  return json({ ok: true, subcategoria: row }, 201, request)
}

export async function handleEliminarFinanzasSubcategoria(request, env) {
  const context = await operarContext(request, env)
  if (context.error) return context.error
  const parsed = await readBody(request)
  if (parsed.error) return parsed.error

  const id = String(parsed.body?.id || '').trim()
  if (!isValidUuid(id)) return jsonError('id inválido', 400, request)

  const lookup = await fetch(
    `${env.SUPABASE_URL}/rest/v1/finanzas_subcategorias?id=eq.${encodeURIComponent(id)}&${accountFilter(context.operador.cuenta_id)}&select=id,categoria_nombre,nombre,activo&limit=1`,
    { headers: serviceHeaders(env, 'return=minimal') },
  )
  if (!lookup.ok) return jsonError('No se pudo validar la subcategoría', 500, request)
  const [row] = await lookup.json().catch(() => [])
  if (!row) return jsonError('Subcategoría no encontrada', 404, request)
  if (esSubcategoriaPredeterminada(row.categoria_nombre, row.nombre)) {
    return jsonError('Las subcategorías predeterminadas no se pueden eliminar', 400, request)
  }
  if (!row.activo) return json({ ok: true, idempotente: true, id }, 200, request)

  const response = await fetch(
    `${env.SUPABASE_URL}/rest/v1/finanzas_subcategorias?id=eq.${encodeURIComponent(id)}&${accountFilter(context.operador.cuenta_id)}`,
    { method: 'PATCH', headers: serviceHeaders(env), body: JSON.stringify({ activo: false }) },
  )
  if (!response.ok) return jsonError('No se pudo eliminar la subcategoría', 500, request)

  registrarAuditoria(env, serviceHeaders(env, 'return=minimal'), {
    usuarioId: context.operador.id, usuarioNombre: context.operador.nombre,
    usuarioRol: context.operador.rol, cuentaId: context.operador.cuenta_id,
    categoria: 'FINANZAS', accion: 'SUBCATEGORIA_ELIMINADA', entidadTipo: 'finanzas_subcategorias',
    entidadId: id, meta: { logico: true, categoria_nombre: row.categoria_nombre, nombre: row.nombre }, ip: context.ip,
  }).catch(() => {})
  return json({ ok: true, id, nombre: row.nombre }, 200, request)
}

export async function handleRestaurarFinanzasSubcategoria(request, env) {
  const context = await operarContext(request, env)
  if (context.error) return context.error
  const parsed = await readBody(request)
  if (parsed.error) return parsed.error

  const id = String(parsed.body?.id || '').trim()
  if (!isValidUuid(id)) return jsonError('id inválido', 400, request)

  const response = await fetch(
    `${env.SUPABASE_URL}/rest/v1/finanzas_subcategorias?id=eq.${encodeURIComponent(id)}&${accountFilter(context.operador.cuenta_id)}`,
    { method: 'PATCH', headers: serviceHeaders(env), body: JSON.stringify({ activo: true }) },
  )
  if (!response.ok) return jsonError('No se pudo restaurar la subcategoría', 500, request)
  const [row] = await response.json().catch(() => [])
  if (!row) return jsonError('Subcategoría no encontrada', 404, request)

  registrarAuditoria(env, serviceHeaders(env, 'return=minimal'), {
    usuarioId: context.operador.id, usuarioNombre: context.operador.nombre,
    usuarioRol: context.operador.rol, cuentaId: context.operador.cuenta_id,
    categoria: 'FINANZAS', accion: 'SUBCATEGORIA_RESTAURADA', entidadTipo: 'finanzas_subcategorias',
    entidadId: id, meta: { categoria_nombre: row.categoria_nombre, nombre: row.nombre }, ip: context.ip,
  }).catch(() => {})
  return json({ ok: true, subcategoria: row }, 200, request)
}

export async function handleRenombrarFinanzasSubcategoria(request, env) {
  const context = await operarContext(request, env)
  if (context.error) return context.error
  const parsed = await readBody(request)
  if (parsed.error) return parsed.error

  const id = String(parsed.body?.id || '').trim()
  const nombre = capitalizarPalabras(parsed.body?.nombre || '')
  if (!isValidUuid(id)) return jsonError('id inválido', 400, request)
  if (!nombre || nombre.length < 2 || nombre.length > 80) return jsonError('Nombre inválido (2-80 caracteres)', 400, request)

  const response = await fetch(
    `${env.SUPABASE_URL}/rest/v1/finanzas_subcategorias?id=eq.${encodeURIComponent(id)}&${accountFilter(context.operador.cuenta_id)}`,
    { method: 'PATCH', headers: serviceHeaders(env), body: JSON.stringify({ nombre }) },
  )
  if (!response.ok) {
    const detail = (await response.text()).toLowerCase()
    if (detail.includes('unique')) return jsonError('Ya existe una subcategoría con ese nombre', 409, request)
    return jsonError('No se pudo renombrar la subcategoría', 500, request)
  }
  const [row] = await response.json().catch(() => [])
  if (!row) return jsonError('Subcategoría no encontrada', 404, request)

  registrarAuditoria(env, serviceHeaders(env, 'return=minimal'), {
    usuarioId: context.operador.id, usuarioNombre: context.operador.nombre,
    usuarioRol: context.operador.rol, cuentaId: context.operador.cuenta_id,
    categoria: 'FINANZAS', accion: 'SUBCATEGORIA_RENOMBRADA', entidadTipo: 'finanzas_subcategorias',
    entidadId: id, meta: { categoria_nombre: row.categoria_nombre, nombre }, ip: context.ip,
  }).catch(() => {})
  return json({ ok: true, subcategoria: row }, 200, request)
}
