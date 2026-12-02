// @vitest-environment jsdom
import { describe, expect, it, vi, beforeEach } from 'vitest'

const textos = []
const ctorCalls = []
const docStub = {
  internal: {
    pageSize: { getWidth: () => 279.4, getHeight: () => 215.9 },
    getNumberOfPages: () => 1,
  },
  setPage: vi.fn(),
  addPage: vi.fn(),
  setGState: vi.fn(),
  GState: function GState() {},
  addImage: vi.fn(),
  setFillColor: vi.fn(),
  setDrawColor: vi.fn(),
  setLineWidth: vi.fn(),
  rect: vi.fn(),
  roundedRect: vi.fn(),
  line: vi.fn(),
  triangle: vi.fn(),
  circle: vi.fn(),
  setFont: vi.fn(),
  setFontSize: vi.fn(),
  setTextColor: vi.fn(),
  text: vi.fn((txt) => textos.push(String(txt))),
  autoPrint: vi.fn(),
  output: vi.fn(() => 'blob:mock'),
  save: vi.fn(),
}

vi.mock('jspdf', () => ({
  jsPDF: function MockJsPDF(opts) {
    ctorCalls.push(opts)
    return docStub
  },
}))
vi.mock('../../../../compat/services/pdf/pdfLogo.js', () => ({ cargarLogo: vi.fn(async () => null) }))

describe('nominaResumenPDF — hoja semanal horizontal', () => {
  beforeEach(() => {
    textos.length = 0
    ctorCalls.length = 0
    vi.clearAllMocks()
  })

  it('genera PDF horizontal con sueldo semanal, bono semanal, descuentos y tasa congelada si cerró', async () => {
    const { generarNominaResumenPDFImpl } = await import('../nominaResumenPDF.impl.js')
    await generarNominaResumenPDFImpl({
      periodo: { nombre: 'Semana 48', desde: '2026-11-19', hasta: '2026-11-25', estado: 'pagado' },
      lineas: [{
        id: 'l1',
        empleado: { nombre: 'alejandra hidalgo' },
        salario_dia_usd_snap: 9.3333,
        dias_trabajados: 5,
        dias_descanso: 2,
        horas_extra: 2,
        monto_extra_usd: 5,
        bonos_usd: 0,
        comisiones_pos_usd: 0,
        deducciones_usd: 10,
        total_bruto_usd: 70.33,
        total_neto_usd: 60.33,
        pagado: true,
        tasa_pago_usd_ves: 924.35,
        total_pagado_bs: 55766.04,
      }],
      tasaCongelada: { valor: 924.35, fuente: 'BCV', fecha: '2026-11-25' },
      config: {},
    })

    expect(ctorCalls[0]).toEqual({ unit: 'mm', format: 'letter', orientation: 'landscape' })
    expect(textos).toContain('SUELDO SEM.')
    expect(textos).toContain('BONO SEM.')
    expect(textos).toContain('DESCUENTOS')
    expect(textos.some(t => t.includes('Tasa cierre:'))).toBe(true)
    expect(textos.some(t => t.includes('$30,33'))).toBe(true)
    expect(textos.some(t => t.includes('$35,00'))).toBe(true)
    expect(textos.some(t => t.includes('$10,00'))).toBe(true)
    expect(textos.some(t => t.includes('55.766,04'))).toBe(true)
    expect(docStub.save).toHaveBeenCalledWith('nomina-semana-48.pdf')
  })

  it('no repite el rango de fechas en el subtítulo cuando periodo.nombre ya lo incluye', async () => {
    const { generarNominaResumenPDFImpl } = await import('../nominaResumenPDF.impl.js')
    await generarNominaResumenPDFImpl({
      periodo: { nombre: 'Semana 49-2026 (26-nov. – 02-dic.)', desde: '2026-11-26', hasta: '2026-12-02', estado: 'abierto' },
      lineas: [],
      config: {},
    })

    expect(textos).toContain('Semana 49-2026 (26-nov. – 02-dic.)')
    expect(textos.some(t => t.includes('Semana 49-2026 (26-nov. – 02-dic.) ·'))).toBe(false)
    expect(textos).not.toContain('Elaborado por')
    expect(textos).not.toContain('Autorizado por')
  })

  it('muestra desglose compacto de horas extras nocturnas y nota al pie sin bloque de firmas', async () => {
    const { generarNominaResumenPDFImpl } = await import('../nominaResumenPDF.impl.js')
    await generarNominaResumenPDFImpl({
      periodo: { nombre: 'Semana 50', desde: '2026-12-03', hasta: '2026-12-09', estado: 'abierto' },
      lineas: [{
        id: 'l2',
        empleado: { nombre: 'juan moreno' },
        salario_dia_usd_snap: 8,
        dias_trabajados: 5,
        dias_descanso: 2,
        horas_extra: 5,
        horas_extra_nocturnas: 2,
        monto_extra_usd: 17.5,
        monto_extra_nocturna_usd: 10,
        hora_extra_nocturna_desde_snap: '20:00',
        bonos_usd: 0,
        comisiones_pos_usd: 0,
        deducciones_usd: 0,
        total_bruto_usd: 73.5,
        total_neto_usd: 73.5,
        pagado: false,
      }],
      config: {},
    })

    expect(textos).toContain('3+2h noc')
    expect(textos.some(t => t.includes('noc = horas extra desde las') && t.includes('$5,00/h'))).toBe(true)
    expect(textos).not.toContain('VAC.')
    expect(textos).not.toContain('Elaborado por')
    expect(textos).not.toContain('Autorizado por')
  })

  it('muestra columna VAC. cuando algún trabajador tiene días de vacaciones', async () => {
    const { generarNominaResumenPDFImpl } = await import('../nominaResumenPDF.impl.js')
    await generarNominaResumenPDFImpl({
      periodo: { nombre: 'Semana 49', desde: '2026-11-26', hasta: '2026-12-02', estado: 'abierto' },
      lineas: [{
        id: 'l3',
        empleado: { nombre: 'frailin lozano' },
        salario_dia_usd_snap: 9.3333,
        dias_trabajados: 0,
        dias_descanso: 0,
        dias_vacaciones: 7,
        horas_extra: 0,
        monto_extra_usd: 0,
        bonos_usd: 0,
        comisiones_pos_usd: 0,
        deducciones_usd: 0,
        total_bruto_usd: 0,
        total_neto_usd: 0,
        pagado: false,
      }],
      config: {},
    })

    expect(textos).toContain('VAC.')
    expect(textos).toContain('7 d')
  })
})
