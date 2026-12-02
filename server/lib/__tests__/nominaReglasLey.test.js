// Reglas de la ley editables (migración 263): valores por defecto, lectura y validación.
import { describe, it, expect } from 'vitest'
import { REGLAS_LEY_DEFAULT, dividirHorasExtraNocturna, reglasLeyDeConfig, validarReglasLey } from '../nominaReglasLey.js'
import { calcularDescansoRemunerado } from '../nominaDescanso.js'
import { calcularLineaNomina } from '../nominaUtils.js'

describe('reglasLeyDeConfig', () => {
  it('sin configuración usa la ley vigente (LOTTT 2012)', () => {
    expect(reglasLeyDeConfig(undefined)).toEqual({
      divisorMensual: 30, diasLaborablesDefault: [1, 2, 3, 4, 5], descansoRemunerado: true, faltasPierdeDescanso: 0, bonoSemanalUsd: 35,
      horaExtraNocturnaDesde: '20:00', montoHoraExtraNocturnaUsd: 5,
    })
    expect(REGLAS_LEY_DEFAULT.divisorMensual).toBe(30)
  })

  it('toma los valores guardados por la empresa', () => {
    const r = reglasLeyDeConfig({
      nomina_divisor_mensual: 31, nomina_dias_laborables_default: [1, 2, 3, 4, 5, 6],
      nomina_descanso_remunerado: false, nomina_faltas_pierde_descanso: 0, nomina_bono_semanal_usd: '40.5',
      nomina_hora_extra_nocturna_desde: '19:30', nomina_monto_hora_extra_nocturna_usd: '6.5',
    })
    expect(r).toEqual({
      divisorMensual: 31, diasLaborablesDefault: [1, 2, 3, 4, 5, 6], descansoRemunerado: false, faltasPierdeDescanso: 0, bonoSemanalUsd: 40.5,
      horaExtraNocturnaDesde: '19:30', montoHoraExtraNocturnaUsd: 6.5,
    })
  })

  it('un valor guardado inválido vuelve al de la ley en vez de romper el cálculo', () => {
    const r = reglasLeyDeConfig({ nomina_divisor_mensual: 0, nomina_dias_laborables_default: [0, 7], nomina_faltas_pierde_descanso: 9 })
    expect(r.divisorMensual).toBe(30)
    expect(r.diasLaborablesDefault).toEqual([1, 2, 3, 4, 5])
    expect(r.faltasPierdeDescanso).toBe(0)
  })
})

describe('validarReglasLey', () => {
  it('acepta valores en rango y ordena los días', () => {
    const { fields, error } = validarReglasLey({
      nomina_divisor_mensual: 30, nomina_dias_laborables_default: [5, 1, 3], nomina_descanso_remunerado: true, nomina_faltas_pierde_descanso: 3,
    })
    expect(error).toBeNull()
    expect(fields.nomina_dias_laborables_default).toEqual([1, 3, 5])
  })

  it.each([
    [{ nomina_divisor_mensual: 0 }, /divisor/i],
    [{ nomina_divisor_mensual: 30.5 }, /divisor/i],
    [{ nomina_dias_laborables_default: [] }, /días laborables/i],
    [{ nomina_dias_laborables_default: [0, 1] }, /días laborables/i],
    [{ nomina_descanso_remunerado: 'si' }, /descanso/i],
    [{ nomina_faltas_pierde_descanso: 8 }, /faltas/i],
  ])('rechaza %j', (body, mensaje) => {
    expect(validarReglasLey(body).error).toMatch(mensaje)
  })

  it('no toca lo que no viene en el cuerpo', () => {
    expect(validarReglasLey({ nomina_factor_hora_extra: 2.5 })).toEqual({ fields: {}, error: null })
  })
})

describe('reglas aplicadas al cálculo', () => {
  const habiles = ['2026-09-10', '2026-09-11', '2026-09-14', '2026-09-15', '2026-09-16']
  const dia = (fecha, extra = {}) => ({ fecha, horas_normales: 8, horas_extra: 0, es_ausencia: false, hora_entrada: '08:00', hora_salida: '17:00', ...extra })
  const ctx = { desde: '2026-09-10', hasta: '2026-09-16', diasLaborables: [1, 2, 3, 4, 5], feriados: [], hoy: '2026-11-17' }
  const dosFaltas = [
    dia(habiles[0]),
    dia(habiles[1]),
    dia(habiles[2]),
    dia(habiles[3], { es_ausencia: true }),
    dia(habiles[4], { es_ausencia: true }),
  ]

  it('faltasPierde = 0: el descanso nunca se pierde', () => {
    expect(calcularDescansoRemunerado({ ...ctx, asistencias: dosFaltas, faltasPierde: 0 }).diasDescanso).toBe(2)
  })

  it('faltasPierde = 3: con dos faltas todavía se paga', () => {
    expect(calcularDescansoRemunerado({ ...ctx, asistencias: dosFaltas, faltasPierde: 3 }).diasDescanso).toBe(2)
    expect(calcularDescansoRemunerado({ ...ctx, asistencias: dosFaltas, faltasPierde: 2 }).diasDescanso).toBe(0)
  })

  it('descanso apagado: se vuelve a pagar solo lo trabajado', () => {
    const r = calcularLineaNomina(habiles.map(f => dia(f)), { salario_dia_usd: 10, horas_jornada: 8 }, {}, 0, 0, 0, { ...ctx, descansoRemunerado: false })
    expect(r.dias_descanso).toBe(0)
    expect(r.monto_normal_usd).toBe(50)
  })

  it('factor 2,5 de hora extra y factor 1 en sábado (regla de la empresa)', () => {
    // 240 al mes → 8 por día → 1 por hora; sábado trabajado = descanso + 1 día más.
    const sabado = dia('2026-09-12', { es_sabado: true })
    const semana = habiles.map(f => dia(f, f === '2026-09-10' ? { horas_extra: 4 } : {}))
    const r = calcularLineaNomina(
      [...semana, sabado],
      { salario_dia_usd: 8, horas_jornada: 8 },
      { nomina_factor_hora_extra: 2.5, nomina_factor_sabado: 1 }, 0, 0, 0, ctx,
    )
    expect(r.dias_descanso).toBe(2)
    expect(r.monto_normal_usd).toBe(64)   // (6 trabajados + 2 descanso) × 8
    expect(r.monto_sabado_usd).toBe(0)    // factor 1: sin recargo, el día ya va en el normal
    expect(r.monto_extra_usd).toBe(10)    // 4 h × 1 × 2,5
  })
})

// Regla del usuario (19/11/2026): bono semanal editable (migración 268).
describe('bono semanal editable', () => {
  it('valida el monto: acepta decimales con coma y rechaza negativos o vacíos', () => {
    expect(validarReglasLey({ nomina_bono_semanal_usd: '37,5' }).fields.nomina_bono_semanal_usd).toBe(37.5)
    expect(validarReglasLey({ nomina_bono_semanal_usd: 0 }).fields.nomina_bono_semanal_usd).toBe(0)
    expect(validarReglasLey({ nomina_bono_semanal_usd: -1 }).error).toMatch(/bono semanal/i)
    expect(validarReglasLey({ nomina_bono_semanal_usd: '' }).error).toMatch(/bono semanal/i)
  })
  it('un bono guardado inválido vuelve a $35', () => {
    expect(reglasLeyDeConfig({ nomina_bono_semanal_usd: 'abc' }).bonoSemanalUsd).toBe(35)
  })
})

// Regla del usuario (02/12/2026): hora extra nocturna editable (migración 272).
describe('hora extra nocturna configurable', () => {
  it('valida hora de corte y monto (null desactiva la tarifa nocturna)', () => {
    expect(validarReglasLey({ nomina_hora_extra_nocturna_desde: '20:00', nomina_monto_hora_extra_nocturna_usd: '5,5' })).toEqual({
      fields: { nomina_hora_extra_nocturna_desde: '20:00', nomina_monto_hora_extra_nocturna_usd: 5.5 },
      error: null,
    })
    expect(validarReglasLey({ nomina_monto_hora_extra_nocturna_usd: null })).toEqual({
      fields: { nomina_monto_hora_extra_nocturna_usd: null },
      error: null,
    })
    expect(validarReglasLey({ nomina_hora_extra_nocturna_desde: '25:00' }).error).toMatch(/corte/i)
    expect(validarReglasLey({ nomina_monto_hora_extra_nocturna_usd: 0 }).error).toMatch(/nocturna/i)
    expect(reglasLeyDeConfig({ nomina_monto_hora_extra_nocturna_usd: null }).montoHoraExtraNocturnaUsd).toBeNull()
  })

  it('divide horas extras corridas antes y después de la hora de corte (incluye medianoche)', () => {
    expect(dividirHorasExtraNocturna({ horaEntrada: '08:00', horaSalida: '19:30', horasExtra: 2.5, corteHHMM: '20:00' })).toEqual({ normales: 2.5, nocturnas: 0 })
    expect(dividirHorasExtraNocturna({ horaEntrada: '08:00', horaSalida: '22:00', horasExtra: 5, corteHHMM: '20:00' })).toEqual({ normales: 3, nocturnas: 2 })
    expect(dividirHorasExtraNocturna({ horaEntrada: '08:00', horaSalida: '01:00', horasExtra: 8, corteHHMM: '20:00' })).toEqual({ normales: 3, nocturnas: 5 })
    expect(dividirHorasExtraNocturna({ horaEntrada: '12:00', horaSalida: '23:00', horasExtra: 2, corteHHMM: '20:00' })).toEqual({ normales: 0, nocturnas: 2 })
    expect(dividirHorasExtraNocturna({ horaEntrada: '08:00', horaSalida: '21:00', horasExtra: 4, corteHHMM: '19:00' })).toEqual({ normales: 2, nocturnas: 2 })
  })

  it('calcularLineaNomina paga el tramo nocturno a $5 y el normal con la tarifa vigente', () => {
    // Jornada 08:00-17:00 (8h), 5h extras → salida 22:00: 3h normales ($2.50/h) + 2h >8pm ($5/h) = $17.50
    const r = calcularLineaNomina(
      [{ fecha: '2026-12-01', hora_entrada: '08:00', hora_salida: '22:00', horas_normales: 8, horas_extra: 5, es_ausencia: false }],
      { salario_dia_usd: 8, horas_jornada: 8 },
      { nomina_monto_hora_extra_usd: 2.5, nomina_hora_extra_nocturna_desde: '20:00', nomina_monto_hora_extra_nocturna_usd: 5 },
    )
    expect(r.horas_extra).toBe(5)
    expect(r.horas_extra_nocturnas).toBe(2)
    expect(r.monto_extra_nocturna_usd).toBe(10)
    expect(r.monto_extra_usd).toBe(17.5)
    expect(r.hora_extra_nocturna_desde_snap).toBe('20:00')
  })

  it('calcularLineaNomina con tarifa nocturna desactivada (null) cobra todas al precio normal', () => {
    const r = calcularLineaNomina(
      [{ fecha: '2026-12-01', hora_entrada: '08:00', hora_salida: '22:00', horas_normales: 8, horas_extra: 5, es_ausencia: false }],
      { salario_dia_usd: 8, horas_jornada: 8 },
      { nomina_monto_hora_extra_usd: 2.5, nomina_hora_extra_nocturna_desde: '20:00', nomina_monto_hora_extra_nocturna_usd: null },
    )
    expect(r.horas_extra_nocturnas).toBe(0)
    expect(r.monto_extra_nocturna_usd).toBe(0)
    expect(r.monto_extra_usd).toBe(12.5)
    expect(r.hora_extra_nocturna_desde_snap).toBeNull()
  })
})
