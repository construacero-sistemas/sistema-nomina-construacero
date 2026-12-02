// api/lib/nominaUtils.js
// Motor de cálculo de nómina: campos de asistencia + línea de liquidación.
// Se usa desde api/handlers/nomina.js para calcular antes de insertar.

import { calcularDescansoRemunerado, diasHabilesPresuntos, esDescansoSinTrabajo, esFaltaJustificada, normalizarFechasVacaciones } from './nominaDescanso.js'
import { diaSemanaDeFecha, trabajaEnFecha } from './nominaHorarios.js'
import { dividirHorasExtraNocturna, horaCorteValida } from './nominaReglasLey.js'

/**
 * Calcula los campos derivados de un registro de asistencia.
 * @param {string} fecha - YYYY-MM-DD
 * @param {string|null} horaEntrada - HH:MM
 * @param {string|null} horaSalida  - HH:MM
 * @param {number} horasJornada     - horas normales del día (ej. 8)
 * @param {boolean} esFeriado
 * @param {boolean} esAusencia      - forzado desde UI (sin horas)
 * @param {number} horasDescanso    - horas de descanso/almuerzo a descontar (ej. 1, 0.5, 0)
 */
export function calcularCamposAsistencia(fecha, horaEntrada, horaSalida, horasJornada, esFeriado = false, esAusencia = false, horasDescanso = 0) {
  const dow = new Date(`${fecha}T12:00:00`).getDay() // 0=dom,6=sab
  const esSabado  = dow === 6
  const esDomingo = dow === 0
  const esFeriadoEfectivo = Boolean(esFeriado || esDomingo)

  // Sin horas o marcada como ausencia → 0 horas
  if (esAusencia || !horaEntrada || !horaSalida) {
    return {
      horas_trabajadas: 0,
      horas_normales:   0,
      horas_extra:      0,
      horas_descanso:   0,
      es_sabado:        esSabado,
      es_domingo:       esDomingo,
      es_feriado:       esFeriadoEfectivo,
      es_ausencia:      !esFeriadoEfectivo, // feriado/domingo sin asistencia ≠ ausencia
    }
  }

  // Convertir HH:MM a minutos. La validación vive en el dominio para que
  // ningún handler pueda insertar NaN o aceptar horas fuera de rango.
  const toMin = (t) => {
    if (typeof t !== 'string') {
      throw new RangeError('Hora inválida: use HH:MM')
    }
    const clean = t.trim().slice(0, 5)
    if (!/^\d{2}:\d{2}$/.test(clean)) {
      throw new RangeError('Hora inválida: use HH:MM')
    }
    const [h, m] = clean.split(':').map(Number)
    if (h > 23 || m > 59) throw new RangeError('Hora inválida: fuera de rango')
    return h * 60 + m
  }

  const entMin = toMin(horaEntrada)
  let salMin   = toMin(horaSalida)

  if (salMin === entMin) throw new RangeError('La salida no puede ser igual a la entrada')

  // Si salida < entrada asumir que pasó medianoche (guardia nocturna)
  if (salMin < entMin) salMin += 24 * 60

  const tiempoTranscurrido = Math.max(0, (salMin - entMin) / 60)
  const descansoNumero     = Number(horasDescanso)
  const descanso           = Number.isFinite(descansoNumero) && descansoNumero > 0 ? descansoNumero : 0
  const horasTrabajadas    = Math.max(0, tiempoTranscurrido - descanso)
  const jornadaNumero      = Number(horasJornada)
  const jornada            = Number.isFinite(jornadaNumero) ? Math.max(0.01, jornadaNumero) : 8
  const horasNormales      = Math.min(horasTrabajadas, jornada)
  const horasExtra         = Math.max(0, horasTrabajadas - jornada)

  return {
    horas_trabajadas: round4(horasTrabajadas),
    horas_normales:   round4(horasNormales),
    horas_extra:      round4(horasExtra),
    horas_descanso:   round4(descanso),
    es_sabado:        esSabado,
    es_domingo:       esDomingo,
    es_feriado:       esFeriadoEfectivo,
    es_ausencia:      false,
  }
}

/**
 * ¿La fila es una jornada que quedó abierta? (marcó entrada y no hay salida)
 *
 * Contrato único compartido por el motor y `handleCalcularPeriodo`: una jornada
 * abierta NO se paga y NO es una ausencia. El cálculo debe detenerse con 409 y
 * exigir confirmación explícita antes de liquidar un período que las contenga,
 * porque el importe depende de que el operador corrija el marcaje.
 * @param {object} asistencia - fila de registro_asistencia (o recorte equivalente)
 * @returns {boolean}
 */
export function esJornadaAbierta(asistencia) {
  if (!asistencia || asistencia.es_ausencia) return false
  return asistencia.estado_marcaje === 'entrada' || (!!asistencia.hora_entrada && !asistencia.hora_salida)
}

/**
 * Calcula la línea de nómina de un empleado para un período.
 * @param {Array}  asistencias    - registros de registro_asistencia del período
 * @param {object} configEmpleado - fila de nomina_config_empleado
 * @param {object} configNomina   - factores de configuracion_negocio
 * @param {number} bonosUsd       - ajuste manual (puede venir de DB)
 * @param {number} deduccionesUsd - ajuste manual
 * @param {number} comisionesPosUsd
 * @param {object|null} contexto   - período para el descanso remunerado (art. 119):
 *   `{ desde, hasta, diasLaborables, feriados, hoy, fechaIngreso, fechasVacaciones }`. Sin contexto
 *   no se paga descanso (comportamiento anterior, usado por pruebas y conciliación).
 */
export function calcularLineaNomina(asistencias, configEmpleado, configNomina, bonosUsd = 0, deduccionesUsd = 0, comisionesPosUsd = 0, contexto = null) {
  const salarioNumero = Number(configEmpleado.salario_dia_usd)
  const jornadaNumero = Number(configEmpleado.horas_jornada)
  const salarioDia    = Number.isFinite(salarioNumero) ? Math.max(0, salarioNumero) : 0
  const horasJornada  = Number.isFinite(jornadaNumero) ? Math.max(0.01, jornadaNumero) : 8
  const tarifaHora    = salarioDia / horasJornada

  const factorExtraNumero   = Number(configNomina.nomina_factor_hora_extra)
  const factorSabadoNumero  = Number(configNomina.nomina_factor_sabado)
  const factorFeriadoNumero = Number(configNomina.nomina_factor_feriado)
  const factorExtra   = Number.isFinite(factorExtraNumero) ? Math.max(1, factorExtraNumero) : 1.5
  const factorSabado  = Number.isFinite(factorSabadoNumero) ? Math.max(1, factorSabadoNumero) : 1.25
  const factorFeriado = Number.isFinite(factorFeriadoNumero) ? Math.max(1, factorFeriadoNumero) : 2.0

  // Montos fijos USD (migración 225). Si el monto existe (> 0) manda sobre el
  // factor; si falta, se conserva el cálculo histórico para no pagar 0.
  const montoExtraFijoNumero   = Number(configNomina.nomina_monto_hora_extra_usd)
  const montoSabadoFijoNumero  = Number(configNomina.nomina_monto_sabado_usd)
  const montoFeriadoFijoNumero = Number(configNomina.nomina_monto_feriado_usd)
  const usaExtraFija   = Number.isFinite(montoExtraFijoNumero) && montoExtraFijoNumero > 0
  const usaSabadoFijo  = Number.isFinite(montoSabadoFijoNumero) && montoSabadoFijoNumero > 0
  const modoFeriado    = configNomina.nomina_feriado_modo === 'monto_fijo' ? 'monto_fijo' : 'factor'
  const usaFeriadoFijo = modoFeriado === 'monto_fijo' && Number.isFinite(montoFeriadoFijoNumero) && montoFeriadoFijoNumero > 0

  // Tarifa nocturna para horas extras corridas a partir de la hora de corte (migración 272).
  // NULL o vacío = desactivada (todas las horas extras usan la tarifa normal).
  const montoExtraNocturnaRaw    = configNomina.nomina_monto_hora_extra_nocturna_usd
  const montoExtraNocturnaNumero = Number(montoExtraNocturnaRaw)
  const corteNocturno            = horaCorteValida(configNomina.nomina_hora_extra_nocturna_desde) || '20:00'
  const usaExtraNocturna         = montoExtraNocturnaRaw !== null && montoExtraNocturnaRaw !== ''
    && Number.isFinite(montoExtraNocturnaNumero) && montoExtraNocturnaNumero > 0

  let diasTrabajados      = 0
  let horasNormales       = 0
  let horasExtra          = 0
  let horasExtraNormales  = 0
  let horasExtraNocturnas = 0
  let diasSabado          = 0
  let diasSabadoSinFeriado = 0
  let diasFeriado         = 0
  let diasAusencia        = 0
  let diasJustificados    = 0

  const vac = normalizarFechasVacaciones(contexto?.fechasVacaciones)
  const asistenciasEfectivas = vac.size
    ? (asistencias || []).filter(a => !vac.has(String(a?.fecha || '').slice(0, 10)))
    : (asistencias || [])

  // Art. 119: los descansos y feriados se pagan aunque no se trabajen. Una fila
  // de esos días registrada sin trabajo no suma como día trabajado: ya la cubre
  // el descanso pagado (evita pagar dos veces el mismo domingo o feriado).
  // `descansoRemunerado: false` (Configuración) apaga la regla: cálculo anterior.
  const usaDescanso = Boolean(contexto) && contexto.descansoRemunerado !== false
  const descanso = usaDescanso
    ? calcularDescansoRemunerado({ ...contexto, asistencias: asistenciasEfectivas, fechasVacaciones: vac })
    : null
  const esDiaDeDescanso = fila => usaDescanso && (fila.es_domingo || fila.es_feriado
    || (fila.fecha && !trabajaEnFecha(contexto.diasLaborables, String(fila.fecha).slice(0, 10))))

  // Cada fila responde dos preguntas distintas y NINGUNA se infiere de qué
  // columnas pidió el llamador (antes el resultado cambiaba según la consulta
  // incluyera `horas_trabajadas` o no):
  //   1. ¿es una ausencia declarada?          → no paga.
  //   2. ¿es una jornada que quedó abierta?   → no paga y NO es una ausencia:
  //      la persona marcó entrada y se fue sin marcar salida, así que el pago
  //      depende de que el operador corrija el marcaje. `handleCalcularPeriodo`
  //      exige confirmación explícita antes de liquidar un período con estas
  //      jornadas, para que nadie cobre (ni deje de cobrar) por accidente.
  // Un día cerrado o un registro manual sin horas se siguen pagando como día
  // trabajado, que es el comportamiento histórico.
  for (const a of asistenciasEfectivas) {
    if (a.es_ausencia) {
      // Regla del usuario (19/11/2026): la falta CON justificativo se paga con el
      // salario diario (sin horas extra); la que no lo tiene descuenta solo ese día.
      // Si cayera en un día de descanso, ya la cubre el descanso pagado.
      if (esFaltaJustificada(a)) {
        if (!esDiaDeDescanso(a)) diasJustificados += 1
      } else {
        diasAusencia += 1
      }
      continue
    }
    if (esJornadaAbierta(a)) continue
    if (esDiaDeDescanso(a) && esDescansoSinTrabajo(a)) continue

    diasTrabajados += 1
    if (a.es_feriado) diasFeriado += 1
    if (a.es_sabado) {
      diasSabado += 1
      // Un sábado que también es feriado lo maneja el modo de feriado; evita
      // pagar monto fijo de sábado y recargo de feriado sobre el mismo día.
      if (!a.es_feriado) diasSabadoSinFeriado += 1
    }

    horasNormales += Number(a.horas_normales || 0)
    const extraFila = Number(a.horas_extra || 0)
    horasExtra += extraFila
    if (usaExtraNocturna && extraFila > 0) {
      const { normales, nocturnas } = dividirHorasExtraNocturna({
        horaEntrada: a.hora_entrada,
        horaSalida: a.hora_salida,
        horasExtra: extraFila,
        corteHHMM: corteNocturno,
      })
      horasExtraNormales  += normales
      horasExtraNocturnas += nocturnas
    } else {
      horasExtraNormales  += extraFila
    }
  }

  // Asistencia por defecto (Opción A, 24/11/2026): todo día hábil del período
  // sin registro explícito en DB cuenta como trabajado con su horario del día.
  if (contexto) {
    const presuntos = diasHabilesPresuntos({ ...contexto, asistencias: asistenciasEfectivas, fechasVacaciones: vac })
    for (const p of presuntos) {
      diasTrabajados += 1
      const dow = diaSemanaDeFecha(p.fecha)
      const horasDia = Number(contexto.horariosPorDia?.[dow]?.horas_jornada) || horasJornada
      horasNormales += horasDia
      if (p.esFeriadoLaborable) diasFeriado += 1
      if (p.esSabado) {
        diasSabado += 1
        if (!p.esFeriadoLaborable) diasSabadoSinFeriado += 1
      }
    }
  }

  let diasVacaciones = 0
  if (contexto && vac.size) {
    const desdeCtx = contexto.desde ? String(contexto.desde).slice(0, 10) : null
    const hastaCtx = contexto.hasta ? String(contexto.hasta).slice(0, 10) : null
    const ingresoCtx = contexto.fechaIngreso ? String(contexto.fechaIngreso).slice(0, 10) : null
    for (const fechaVac of vac) {
      if (desdeCtx && fechaVac < desdeCtx) continue
      if (hastaCtx && fechaVac > hastaCtx) continue
      if (ingresoCtx && fechaVac < ingresoCtx) continue
      diasVacaciones += 1
    }
  }

  // Montos. Con monto fijo por hora extra: cada hora extra normal paga la cifra fija.
  // Si aplica tarifa nocturna (migración 272), el tramo >= hora de corte se paga al monto nocturno.
  const montoExtraNormal = usaExtraFija
    ? round4(horasExtraNormales * montoExtraFijoNumero)
    : round4(horasExtraNormales * tarifaHora * factorExtra)
  const montoExtraNocturna = usaExtraNocturna && horasExtraNocturnas > 0
    ? round4(horasExtraNocturnas * montoExtraNocturnaNumero)
    : 0
  const montoExtra = round4(montoExtraNormal + montoExtraNocturna)
  // Sábado fijo: el monto SUSTITUYE el pago del día, así que esos días salen
  // del pago normal. Sin monto fijo: el día suma normal y solo se paga el recargo.
  // Feriado en modo monto fijo sigue la misma convención que el sábado fijo.
  const diasNormales = diasTrabajados
    - (usaSabadoFijo ? diasSabadoSinFeriado : 0)
    - (usaFeriadoFijo ? diasFeriado : 0)
  // Días pagados sin trabajar: descansos y feriados (art. 119) más las faltas
  // justificadas. Van dentro del monto normal (salario diario × días): así
  // cualquier recálculo del total que sume los conceptos sigue cuadrando, y la
  // hoja semanal los cuenta en la semana (no en el bono ni en las extras).
  // Un día hábil ya pasado sin ningún registro no se paga y cuenta como falta sin
  // justificativo (solo se muestra: el pago ya lo excluye). Regla del 19/11/2026.
  if (descanso) diasAusencia += descanso.diasSinRegistro || 0
  const diasDescanso = (descanso ? descanso.diasDescanso : 0) + diasJustificados
  const montoNormal  = round4((Math.max(0, diasNormales) + diasDescanso) * salarioDia)
  const montoSabado  = usaSabadoFijo
    ? round4(diasSabadoSinFeriado * montoSabadoFijoNumero)
    : round4(diasSabado  * salarioDia * (factorSabado  - 1))
  const montoFeriado = usaFeriadoFijo
    ? round4(diasFeriado * montoFeriadoFijoNumero)
    : round4(diasFeriado * salarioDia * (factorFeriado - 1))

  const bonos = Number(bonosUsd)
  const deducciones = Number(deduccionesUsd)
  const comisiones = Number(comisionesPosUsd)
  const bonosSeguros = Number.isFinite(bonos) ? Math.max(0, bonos) : 0
  const deduccionesSeguras = Number.isFinite(deducciones) ? Math.max(0, deducciones) : 0
  const comisionesSeguras = Number.isFinite(comisiones) ? Math.max(0, comisiones) : 0
  const totalBruto = round4(montoNormal + montoExtra + montoSabado + montoFeriado + bonosSeguros + comisionesSeguras)
  const totalNeto  = round4(Math.max(0, totalBruto - deduccionesSeguras))

  return {
    cargo_snap:           configEmpleado.cargo || null,
    salario_dia_usd_snap: salarioDia,
    horas_jornada_snap:   horasJornada,
    dias_trabajados:      round1(diasTrabajados),
    horas_normales:                 round2(horasNormales),
    horas_extra:                    round2(horasExtra),
    horas_extra_nocturnas:          round2(horasExtraNocturnas),
    dias_sabado:                    diasSabado,
    dias_feriado:                   diasFeriado,
    dias_ausencia:                  diasAusencia,
    dias_descanso:                  diasDescanso,
    dias_vacaciones:                diasVacaciones,
    monto_normal_usd:               montoNormal,
    monto_extra_usd:                montoExtra,
    monto_extra_nocturna_usd:       montoExtraNocturna,
    hora_extra_nocturna_desde_snap: usaExtraNocturna && horasExtraNocturnas > 0 ? corteNocturno : null,
    monto_sabado_usd:     montoSabado,
    monto_feriado_usd:    montoFeriado,
    bonos_usd:            round4(bonosSeguros),
    deducciones_usd:      round4(deduccionesSeguras),
    comisiones_pos_usd:   round4(comisionesSeguras),
    total_bruto_usd:      totalBruto,
    total_neto_usd:       totalNeto,
  }
}

// ── Helpers ───────────────────────────────────────────────────────────────────
function round4(n) { return Math.round(Number(n) * 10000) / 10000 }
function round2(n) { return Math.round(Number(n) * 100)   / 100   }
function round1(n) { return Math.round(Number(n) * 10)    / 10    }
