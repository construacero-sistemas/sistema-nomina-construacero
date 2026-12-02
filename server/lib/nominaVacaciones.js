// server/lib/nominaVacaciones.js
// Reglas puras de vacaciones (compartidas entre Worker y UI).
// Todo día dentro del rango `desde..hasta` (inclusive) queda en $0 en la
// nómina (hábiles, sábados, domingos y feriados) y no cuenta como falta.

const MS_DIA = 24 * 60 * 60 * 1000
const FECHA_RE = /^\d{4}-\d{2}-\d{2}$/
export const VACACIONES_MAX_DIAS = 366

function aFechaIso(valor) {
  const texto = String(valor || '').slice(0, 10)
  return FECHA_RE.test(texto) ? texto : null
}

function parsearUtc(fecha) {
  const iso = aFechaIso(fecha)
  if (!iso) return null
  const [anio, mes, dia] = iso.split('-').map(Number)
  const ms = Date.UTC(anio, mes - 1, dia)
  const dt = new Date(ms)
  if (dt.getUTCFullYear() !== anio || dt.getUTCMonth() !== mes - 1 || dt.getUTCDate() !== dia) {
    return null
  }
  return ms
}

/** Valida que `desde` y `hasta` sean fechas reales `YYYY-MM-DD`, con `hasta >= desde` y hasta 366 días de diferencia. */
export function validarRangoVacaciones({ desde, hasta } = {}) {
  const desdeIso = aFechaIso(desde)
  const hastaIso = aFechaIso(hasta)
  if (!desdeIso || !hastaIso) {
    return { ok: false, error: 'Las fechas de vacaciones deben tener formato YYYY-MM-DD' }
  }
  const inicio = parsearUtc(desdeIso)
  const fin = parsearUtc(hastaIso)
  if (inicio === null || fin === null) {
    return { ok: false, error: 'Fecha de vacaciones inválida en el calendario' }
  }
  if (fin < inicio) {
    return { ok: false, error: 'La fecha hasta no puede ser anterior a la fecha desde' }
  }
  const diferencia = Math.round((fin - inicio) / MS_DIA)
  if (diferencia > VACACIONES_MAX_DIAS) {
    return { ok: false, error: `El rango de vacaciones no puede superar ${VACACIONES_MAX_DIAS} días` }
  }
  return { ok: true, desde: desdeIso, hasta: hastaIso, dias: diferencia + 1 }
}

/** ¿Dos rangos `[desde, hasta]` (inclusive) comparten al menos un día? */
export function rangosSeSolapan(a, b) {
  const aDesde = aFechaIso(a?.desde)
  const aHasta = aFechaIso(a?.hasta)
  const bDesde = aFechaIso(b?.desde)
  const bHasta = aFechaIso(b?.hasta)
  if (!aDesde || !aHasta || !bDesde || !bHasta) return false
  return aDesde <= bHasta && bDesde <= aHasta
}

/** Devuelve el registro activo (no anulado) de vacaciones del empleado en `fecha`, o `null`. */
export function vacacionActiva(vacaciones = [], empleadoId, fecha) {
  const fechaIso = aFechaIso(fecha)
  if (!empleadoId || !fechaIso || !Array.isArray(vacaciones)) return null
  for (const v of vacaciones) {
    if (!v || v.anulada === true) continue
    if (v.empleado_id !== empleadoId) continue
    const desde = aFechaIso(v.desde)
    const hasta = aFechaIso(v.hasta)
    if (desde && hasta && fechaIso >= desde && fechaIso <= hasta) return v
  }
  return null
}

/** ¿El empleado está de vacaciones en `fecha`? */
export function estaDeVacaciones(vacaciones = [], empleadoId, fecha) {
  return Boolean(vacacionActiva(vacaciones, empleadoId, fecha))
}

/**
 * Devuelve un `Set<string>` con todas las fechas (`YYYY-MM-DD`) de vacaciones
 * no anuladas del empleado intersectadas con `[desde, hasta]`.
 */
export function fechasVacacionesEmpleado(vacaciones = [], empleadoId, desde, hasta) {
  const set = new Set()
  if (!empleadoId || !Array.isArray(vacaciones)) return set
  const rangoInicio = parsearUtc(desde)
  const rangoFin = parsearUtc(hasta)
  if (rangoInicio === null || rangoFin === null || rangoFin < rangoInicio) return set

  for (const v of vacaciones) {
    if (!v || v.anulada === true || v.empleado_id !== empleadoId) continue
    const vInicio = parsearUtc(v.desde)
    const vFin = parsearUtc(v.hasta)
    if (vInicio === null || vFin === null || vFin < vInicio) continue
    const inicio = Math.max(rangoInicio, vInicio)
    const fin = Math.min(rangoFin, vFin)
    if (fin < inicio) continue
    for (let t = inicio, i = 0; t <= fin && i <= VACACIONES_MAX_DIAS + 4; t += MS_DIA, i += 1) {
      set.add(new Date(t).toISOString().slice(0, 10))
    }
  }
  return set
}
