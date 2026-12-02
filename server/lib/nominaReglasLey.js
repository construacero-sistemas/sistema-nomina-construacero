// server/lib/nominaReglasLey.js
// Reglas de la ley laboral que la empresa puede editar en Configuración (por si
// cambia la ley). Única fuente de sus valores por defecto, de su lectura desde
// `configuracion_negocio` (migración 263) y de su validación. La interfaz importa
// este mismo archivo para no duplicar los rangos.
//
// Predeterminados = LOTTT vigente (Gaceta 6.076, 2012):
//   divisorMensual        30            art. 113 (salario diario = mensual ÷ 30)
//   diasLaborablesDefault lunes–viernes art. 173 (5 días, 2 de descanso)
//   descansoRemunerado    sí            art. 119 (descanso y feriados se pagan)
//   faltasPierdeDescanso  0             regla del usuario (19/11/2026): una falta sin justificativo
//                                       descuenta SOLO el día faltado, nunca el descanso; 0 = nunca
//                                       (la ley, art. 119, lo quita desde la 2.ª falta)

export const REGLAS_LEY_DEFAULT = Object.freeze({
  divisorMensual: 30,
  diasLaborablesDefault: Object.freeze([1, 2, 3, 4, 5]),
  descansoRemunerado: true,
  faltasPierdeDescanso: 0,
  // Regla del usuario (19/11/2026): el bono semanal sale de la semana (no se suma
  // al sueldo). Por defecto $35, editable en Configuración (migración 268).
  bonoSemanalUsd: 35,
  // Regla del usuario (02/12/2026): las horas extras corridas a partir de la hora
  // de corte (por defecto 20:00 / 8:00 PM) se pagan a un monto fijo USD (por defecto $5).
  horaExtraNocturnaDesde: '20:00',
  montoHoraExtraNocturnaUsd: 5,
})

/** Lo que manda la ley (art. 119): el descanso se pierde desde la 2.ª falta. */
export const FALTAS_PIERDE_DESCANSO_LEY = 2

export const LIMITES_REGLAS_LEY = Object.freeze({
  divisorMensual: Object.freeze({ min: 1, max: 31 }),
  faltasPierdeDescanso: Object.freeze({ min: 0, max: 7 }),
  bonoSemanalUsd: Object.freeze({ min: 0, max: 10000 }),
  montoHoraExtraNocturnaUsd: Object.freeze({ min: 0.01, max: 10000 }),
  // 1 = lunes … 6 = sábado. El domingo nunca es laborable (art. 184: es feriado).
  diaLaborable: Object.freeze({ min: 1, max: 6 }),
})

/** Columnas de `configuracion_negocio` que guardan estas reglas. */
export const COLUMNAS_REGLAS_LEY = Object.freeze([
  'nomina_divisor_mensual',
  'nomina_dias_laborables_default',
  'nomina_descanso_remunerado',
  'nomina_faltas_pierde_descanso',
  'nomina_bono_semanal_usd',
  'nomina_hora_extra_nocturna_desde',
  'nomina_monto_hora_extra_nocturna_usd',
])

function diasValidos(dias) {
  if (!Array.isArray(dias)) return null
  const lista = [...new Set(dias.map(Number))]
  if (!lista.length || lista.length > 6) return null
  const { min, max } = LIMITES_REGLAS_LEY.diaLaborable
  if (!lista.every(dia => Number.isInteger(dia) && dia >= min && dia <= max)) return null
  return lista.sort((a, b) => a - b)
}

function montoEnRango(valor, { min, max }) {
  if (valor === null || valor === undefined || valor === '') return null
  const n = Number(String(valor).replace(',', '.'))
  return Number.isFinite(n) && n >= min && n <= max ? Math.round(n * 100) / 100 : null
}

function enteroEnRango(valor, { min, max }) {
  const n = Number(valor)
  return Number.isInteger(n) && n >= min && n <= max ? n : null
}

/** Valida una hora de corte `HH:MM` (acepta `HH:MM:SS`) y devuelve `HH:MM`, o `null`. */
export function horaCorteValida(valor) {
  if (typeof valor !== 'string') return null
  const match = /^([01]\d|2[0-3]):([0-5]\d)(?::[0-5]\d)?$/.exec(valor.trim())
  return match ? `${match[1]}:${match[2]}` : null
}

function minutosDeHHMM(hora) {
  const limpia = horaCorteValida(hora)
  if (!limpia) return null
  return Number(limpia.slice(0, 2)) * 60 + Number(limpia.slice(3, 5))
}

/**
 * Divide las horas extras corridas al final de la jornada en normales (antes de
 * `corteHHMM`) y nocturnas (a partir de `corteHHMM`, incluyendo cruce de medianoche).
 * Única fuente compartida por el motor de cálculo y las vistas previas de asistencia.
 */
export function dividirHorasExtraNocturna({ horaEntrada = null, horaSalida = null, horasExtra = 0, corteHHMM = null }) {
  const total = Number(horasExtra)
  if (!Number.isFinite(total) || total <= 0) return { normales: 0, nocturnas: 0 }
  const corteMin = minutosDeHHMM(corteHHMM)
  let salMin = minutosDeHHMM(horaSalida)
  if (corteMin === null || salMin === null) return { normales: Math.round(total * 10000) / 10000, nocturnas: 0 }

  const entMin = minutosDeHHMM(horaEntrada)
  const extraMin = Math.round(total * 60)
  if ((entMin !== null && salMin < entMin) || (entMin === null && salMin < extraMin)) {
    salMin += 24 * 60
  }

  const inicioExtra = salMin - extraMin
  const nocMin = Math.min(extraMin, Math.max(0, salMin - Math.max(inicioExtra, corteMin)))
  const nocturnas = Math.round((nocMin / 60) * 10000) / 10000
  const normales = Math.round(Math.max(0, total - nocturnas) * 10000) / 10000
  return { normales, nocturnas }
}

/** Reglas efectivas a partir de una fila de configuración (cualquier campo ausente o inválido → ley vigente). */
export function reglasLeyDeConfig(config = {}) {
  const cfg = config || {}
  const montoNocturnoRaw = cfg.nomina_monto_hora_extra_nocturna_usd
  const montoHoraExtraNocturnaUsd = montoNocturnoRaw === null || montoNocturnoRaw === ''
    ? null
    : montoNocturnoRaw === undefined
      ? REGLAS_LEY_DEFAULT.montoHoraExtraNocturnaUsd
      : (montoEnRango(montoNocturnoRaw, LIMITES_REGLAS_LEY.montoHoraExtraNocturnaUsd) ?? REGLAS_LEY_DEFAULT.montoHoraExtraNocturnaUsd)
  return {
    divisorMensual: enteroEnRango(cfg.nomina_divisor_mensual, LIMITES_REGLAS_LEY.divisorMensual) ?? REGLAS_LEY_DEFAULT.divisorMensual,
    diasLaborablesDefault: diasValidos(cfg.nomina_dias_laborables_default) ?? [...REGLAS_LEY_DEFAULT.diasLaborablesDefault],
    descansoRemunerado: typeof cfg.nomina_descanso_remunerado === 'boolean' ? cfg.nomina_descanso_remunerado : REGLAS_LEY_DEFAULT.descansoRemunerado,
    faltasPierdeDescanso: enteroEnRango(cfg.nomina_faltas_pierde_descanso, LIMITES_REGLAS_LEY.faltasPierdeDescanso) ?? REGLAS_LEY_DEFAULT.faltasPierdeDescanso,
    bonoSemanalUsd: montoEnRango(cfg.nomina_bono_semanal_usd, LIMITES_REGLAS_LEY.bonoSemanalUsd) ?? REGLAS_LEY_DEFAULT.bonoSemanalUsd,
    horaExtraNocturnaDesde: horaCorteValida(cfg.nomina_hora_extra_nocturna_desde) ?? REGLAS_LEY_DEFAULT.horaExtraNocturnaDesde,
    montoHoraExtraNocturnaUsd,
  }
}

/**
 * Valida los campos de reglas presentes en `body` (los ausentes no se tocan).
 * @returns {{ fields: object, error: string|null }}
 */
export function validarReglasLey(body = {}) {
  const fields = {}
  if (body.nomina_divisor_mensual !== undefined) {
    const valor = enteroEnRango(body.nomina_divisor_mensual, LIMITES_REGLAS_LEY.divisorMensual)
    if (valor === null) return { fields: {}, error: 'El divisor del sueldo mensual debe ser un número entero entre 1 y 31' }
    fields.nomina_divisor_mensual = valor
  }
  if (body.nomina_dias_laborables_default !== undefined) {
    const dias = diasValidos(body.nomina_dias_laborables_default)
    if (!dias) return { fields: {}, error: 'Los días laborables deben ser entre 1 y 6 días de lunes a sábado' }
    fields.nomina_dias_laborables_default = dias
  }
  if (body.nomina_descanso_remunerado !== undefined) {
    if (typeof body.nomina_descanso_remunerado !== 'boolean') return { fields: {}, error: 'El descanso pagado debe ser sí o no' }
    fields.nomina_descanso_remunerado = body.nomina_descanso_remunerado
  }
  if (body.nomina_faltas_pierde_descanso !== undefined) {
    const valor = enteroEnRango(body.nomina_faltas_pierde_descanso, LIMITES_REGLAS_LEY.faltasPierdeDescanso)
    if (valor === null) return { fields: {}, error: 'Las faltas para perder el descanso deben ser un número entero entre 0 y 7' }
    fields.nomina_faltas_pierde_descanso = valor
  }
  if (body.nomina_bono_semanal_usd !== undefined) {
    const valor = montoEnRango(body.nomina_bono_semanal_usd, LIMITES_REGLAS_LEY.bonoSemanalUsd)
    if (valor === null) return { fields: {}, error: 'El bono semanal debe ser un monto entre $0 y $10.000' }
    fields.nomina_bono_semanal_usd = valor
  }
  if (body.nomina_hora_extra_nocturna_desde !== undefined) {
    const hora = horaCorteValida(body.nomina_hora_extra_nocturna_desde)
    if (!hora) return { fields: {}, error: 'La hora de corte nocturna debe tener formato HH:MM (ej. 20:00)' }
    fields.nomina_hora_extra_nocturna_desde = hora
  }
  if (body.nomina_monto_hora_extra_nocturna_usd !== undefined) {
    if (body.nomina_monto_hora_extra_nocturna_usd === null || body.nomina_monto_hora_extra_nocturna_usd === '') {
      fields.nomina_monto_hora_extra_nocturna_usd = null
    } else {
      const valor = montoEnRango(body.nomina_monto_hora_extra_nocturna_usd, LIMITES_REGLAS_LEY.montoHoraExtraNocturnaUsd)
      if (valor === null) return { fields: {}, error: 'El monto de la hora extra nocturna debe ser mayor que $0 y hasta $10.000' }
      fields.nomina_monto_hora_extra_nocturna_usd = valor
    }
  }
  return { fields, error: null }
}
