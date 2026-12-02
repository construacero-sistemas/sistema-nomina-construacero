// @vitest-environment jsdom
// src/components/nomina/__tests__/TabPeriodos.test.jsx
// Workspace directo de la semana en curso: hoja semanal embebida, 1 solo CTA de
// cierre, Recalcular/Eliminar en menú secundario y selector rápido si hay >1 activo.
import { describe, expect, it, vi, beforeEach } from 'vitest'
import { fireEvent, render, screen } from '@testing-library/react'
import TabPeriodos from '../TabPeriodos.jsx'

const periodos = [
  { id: 'p-pendiente', nombre: 'Semana 37', desde: '2026-09-07', hasta: '2026-09-12', tipo: 'semanal', estado: 'abierto', total_empleados: 0, total_bruto_usd: 0, total_deducciones_usd: 0, total_neto_usd: 0 },
  { id: 'p-abierto', nombre: 'Semana 36', desde: '2026-08-31', hasta: '2026-09-05', tipo: 'semanal', estado: 'abierto', total_empleados: 4, total_bruto_usd: 200, total_deducciones_usd: 25, total_neto_usd: 175 },
  { id: 'p-cerrado', nombre: 'Semana 35', desde: '2026-08-24', hasta: '2026-08-29', tipo: 'semanal', estado: 'cerrado', total_empleados: 4, total_bruto_usd: 160, total_deducciones_usd: 10, total_neto_usd: 150 },
]
const mockEliminar = vi.fn()
const mockAsegurar = vi.fn()
const mockCalcular = vi.fn()
let configActual = { nomina_periodo_modo: 'automatico', nomina_semana_inicio: 4 }

vi.mock('../../../hooks/useNomina', () => ({
  useNominaPeriodos: () => ({ data: periodos, isLoading: false, isError: false, refetch: vi.fn() }),
  useNominaLineas: () => ({ data: [], isLoading: false, isError: false, refetch: vi.fn() }),
  useTasasPeriodo: () => ({ data: [], isLoading: false }),
  useCalcularPeriodo: () => ({ mutate: mockCalcular, isPending: false }),
  useCerrarPeriodo: () => ({ mutate: vi.fn(), isPending: false }),
  useEliminarPeriodo: () => ({ mutate: mockEliminar, isPending: false }),
  useConfigNomina: () => ({ data: configActual, isSuccess: true, isLoading: false }),
  useAsegurarSemanaActual: () => ({ mutate: mockAsegurar, isPending: false }),
}))

vi.mock('../../../hooks/useHojaSemanal.js', () => ({
  default: () => ({ data: { filas: [], totales: {} }, isLoading: false, isError: false, refetch: vi.fn() }),
}))

vi.mock('../../../hooks/useAutoCalculoPeriodo.js', () => ({
  default: () => ({ estado: 'al-dia', jornadas: 0 }),
}))

vi.mock('../../../../compat/hooks/useConfigNegocio.js', () => ({
  useConfigNegocio: () => ({ data: {} }),
}))

vi.mock('../../../hooks/useMonedaNomina.js', () => ({
  default: () => ({ fmtBs: value => `Bs ${value}`, shortLabelTasa: 'BCV' }),
  formatBs: value => `Bs ${value}`,
  formatUsd: value => `$${value}`,
}))

vi.mock('../HojaSemanal.jsx', () => ({
  default: ({ periodo }) => <div data-testid="hoja-semanal">Hoja de {periodo.nombre}</div>,
}))
vi.mock('../PeriodoFormModal', () => ({ default: () => <div role="dialog" aria-label="Nuevo período" /> }))
vi.mock('../LiquidacionModal', () => ({ default: () => <div role="dialog" aria-label="Ajustar recibo" /> }))
vi.mock('../ImportarComisionesPosModal.jsx', () => ({ default: () => <div role="dialog" aria-label="Importar comisiones" /> }))
vi.mock('../CerrarPeriodoModal.jsx', () => ({
  default: ({ periodo, onClose }) => (
    <div role="dialog" aria-label={`Cerrar ${periodo.nombre}`}>
      <span>Tasa de pago</span>
      <button type="button" onClick={onClose}>Cancelar</button>
    </div>
  ),
}))
vi.mock('../../../../compat/components/ui/Modal.jsx', () => ({
  Modal: ({ isOpen, title, children }) => isOpen ? <div role="dialog" aria-label={title}>{children}</div> : null,
}))

function renderTab(props = {}) {
  return render(<TabPeriodos {...props} />)
}

beforeEach(() => {
  vi.clearAllMocks()
  configActual = { nomina_periodo_modo: 'automatico', nomina_semana_inicio: 4 }
})

describe('TabPeriodos — workspace directo de la semana en curso', () => {
  it('muestra la hoja semanal embebida, 4 métricas y abre el cierre al pulsar Revisar y cerrar', () => {
    renderTab({ puedeGestionarNomina: true })

    expect(screen.getByTestId('hoja-semanal')).toHaveTextContent('Hoja de Semana 37')
    expect(screen.getByText('Personal')).toBeInTheDocument()
    expect(screen.getByText('Total a cobrar')).toBeInTheDocument()
    expect(screen.getByText('Descuentos')).toBeInTheDocument()
    expect(screen.getByText('Neto a pagar')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Revisar y cerrar' })).toBeInTheDocument()
    // Ya no hay botón protagonista de Recalcular ni botón de abrir modal intermedio
    expect(screen.queryByRole('button', { name: /^Recalcular$/i })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /Ver hoja semanal/i })).not.toBeInTheDocument()

    // Cambiar de período activo en el selector de pills
    fireEvent.click(screen.getByRole('tab', { name: 'Semana 36' }))
    expect(screen.getByTestId('hoja-semanal')).toHaveTextContent('Hoja de Semana 36')

    fireEvent.click(screen.getByRole('button', { name: 'Revisar y cerrar' }))
    expect(screen.getByRole('dialog', { name: 'Cerrar Semana 36' })).toBeInTheDocument()
  })

  it('oculta las acciones de escritura sin capacidad de gestionar nómina', () => {
    renderTab({ puedeGestionarNomina: false })
    expect(screen.getByTestId('hoja-semanal')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /Crear Nuevo Período/i })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /Revisar y cerrar/i })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /Más acciones para/i })).not.toBeInTheDocument()
  })

  it('coloca Recalcular ahora y Eliminar período en el menú secundario con confirmación', () => {
    renderTab({ puedeGestionarNomina: true })

    fireEvent.click(screen.getByRole('tab', { name: 'Semana 36' }))
    fireEvent.click(screen.getByRole('button', { name: 'Más acciones para Semana 36' }))
    fireEvent.click(screen.getByRole('menuitem', { name: 'Recalcular ahora' }))
    expect(mockCalcular).toHaveBeenCalledWith('p-abierto', expect.any(Object))

    fireEvent.click(screen.getByRole('button', { name: 'Más acciones para Semana 36' }))
    fireEvent.click(screen.getByRole('menuitem', { name: 'Eliminar período' }))

    expect(screen.getByRole('dialog', { name: 'Eliminar período de nómina' })).toBeInTheDocument()
    expect(screen.getByText(/Esta acción no se puede deshacer/)).toBeInTheDocument()
    expect(mockEliminar).not.toHaveBeenCalled()

    fireEvent.click(screen.getByRole('button', { name: 'Eliminar período' }))
    expect(mockEliminar).toHaveBeenCalledWith('p-abierto', expect.objectContaining({ onSuccess: expect.any(Function) }))
  })

  it('en modo automático abre sola la semana (jueves → miércoles) y oculta «Crear Nuevo Período»', () => {
    configActual = { nomina_periodo_modo: 'automatico', nomina_semana_inicio: 4 }
    renderTab({ puedeGestionarNomina: true })
    expect(mockAsegurar).toHaveBeenCalledTimes(1)
    expect(screen.queryByRole('button', { name: /Crear Nuevo Período/i })).not.toBeInTheDocument()
    expect(screen.getByText('jueves')).toBeInTheDocument()
    expect(screen.getByText('miércoles')).toBeInTheDocument()
  })

  it('en modo manual no crea nada solo y ofrece «Crear Nuevo Período»', () => {
    configActual = { nomina_periodo_modo: 'manual', nomina_semana_inicio: 4 }
    renderTab({ puedeGestionarNomina: true })
    expect(mockAsegurar).not.toHaveBeenCalled()
    expect(screen.getByRole('button', { name: /Crear Nuevo Período/i })).toBeInTheDocument()
  })
})
