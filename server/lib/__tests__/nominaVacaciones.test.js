import { describe, expect, it } from 'vitest'
import {
  estaDeVacaciones,
  fechasVacacionesEmpleado,
  rangosSeSolapan,
  vacacionActiva,
  validarRangoVacaciones,
} from '../nominaVacaciones.js'

describe('nominaVacaciones — dominio puro', () => {
  it('valida rangos válidos, fechas reales, orden y tope de 366 días', () => {
    expect(validarRangoVacaciones({ desde: '2026-12-07', hasta: '2026-12-07' })).toEqual({
      ok: true, desde: '2026-12-07', hasta: '2026-12-07', dias: 1,
    })
    expect(validarRangoVacaciones({ desde: '2026-12-07', hasta: '2026-12-20' }).dias).toBe(14)
    expect(validarRangoVacaciones({ desde: '2026-02-29', hasta: '2026-03-01' }).ok).toBe(false)
    expect(validarRangoVacaciones({ desde: '2026-12-10', hasta: '2026-12-09' }).ok).toBe(false)
    expect(validarRangoVacaciones({ desde: '2026-01-01', hasta: '2027-01-03' }).ok).toBe(false)
    expect(validarRangoVacaciones({ desde: '2026-01-01', hasta: '2027-01-02' }).ok).toBe(true)
  })

  it('detecta solapamiento incluyendo bordes compartidos', () => {
    expect(rangosSeSolapan({ desde: '2026-12-07', hasta: '2026-12-13' }, { desde: '2026-12-13', hasta: '2026-12-20' })).toBe(true)
    expect(rangosSeSolapan({ desde: '2026-12-07', hasta: '2026-12-13' }, { desde: '2026-12-14', hasta: '2026-12-20' })).toBe(false)
    expect(rangosSeSolapan({ desde: '2026-12-09', hasta: '2026-12-11' }, { desde: '2026-12-07', hasta: '2026-12-20' })).toBe(true)
  })

  it('devuelve solo fechas no anuladas del empleado intersectadas con el período', () => {
    const vacaciones = [
      { id: '1', empleado_id: 'emp-1', desde: '2026-12-05', hasta: '2026-12-10', anulada: false },
      { id: '2', empleado_id: 'emp-1', desde: '2026-12-11', hasta: '2026-12-12', anulada: true },
      { id: '3', empleado_id: 'emp-2', desde: '2026-12-07', hasta: '2026-12-13', anulada: false },
    ]
    const set = fechasVacacionesEmpleado(vacaciones, 'emp-1', '2026-12-07', '2026-12-13')
    expect([...set]).toEqual(['2026-12-07', '2026-12-08', '2026-12-09', '2026-12-10'])
  })

  it('estaDeVacaciones y vacacionActiva ignoran registros anulados y otros empleados', () => {
    const vacaciones = [
      { id: 'v1', empleado_id: 'emp-1', desde: '2026-12-07', hasta: '2026-12-11', anulada: true },
      { id: 'v2', empleado_id: 'emp-1', desde: '2026-12-14', hasta: '2026-12-18', anulada: false },
    ]
    expect(estaDeVacaciones(vacaciones, 'emp-1', '2026-12-08')).toBe(false)
    expect(estaDeVacaciones(vacaciones, 'emp-1', '2026-12-14')).toBe(true)
    expect(estaDeVacaciones(vacaciones, 'emp-1', '2026-12-18')).toBe(true)
    expect(estaDeVacaciones(vacaciones, 'emp-2', '2026-12-15')).toBe(false)
    expect(vacacionActiva(vacaciones, 'emp-1', '2026-12-15')?.id).toBe('v2')
    expect(vacacionActiva(vacaciones, 'emp-1', '2026-12-19')).toBeNull()
  })

  it('vacaciones que cruzan dos períodos cuentan solo su intersección en cada período', () => {
    const vacaciones = [
      { id: 'v1', empleado_id: 'emp-1', desde: '2026-12-11', hasta: '2026-12-16', anulada: false },
    ]
    const p1 = fechasVacacionesEmpleado(vacaciones, 'emp-1', '2026-12-07', '2026-12-13')
    const p2 = fechasVacacionesEmpleado(vacaciones, 'emp-1', '2026-12-14', '2026-12-20')
    expect([...p1]).toEqual(['2026-12-11', '2026-12-12', '2026-12-13'])
    expect([...p2]).toEqual(['2026-12-14', '2026-12-15', '2026-12-16'])
  })
})
