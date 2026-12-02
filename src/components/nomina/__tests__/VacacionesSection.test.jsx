// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import '@testing-library/jest-dom/vitest'

const mocks = vi.hoisted(() => ({
  perfil: { rol: 'nomina', nombre: 'Operadora' },
  vacaciones: [],
  crear: vi.fn(),
  anular: vi.fn(),
}))

vi.mock('../../../../compat/store/useAuthStore.js', () => ({
  default: selector => selector({ perfil: mocks.perfil }),
}))

vi.mock('../../../../compat/components/ui/DatePicker.jsx', () => ({
  default: ({ id, value, onChange, 'aria-label': ariaLabel, disabled }) => (
    <input
      id={id}
      type="date"
      aria-label={ariaLabel}
      value={value}
      disabled={disabled}
      onChange={e => onChange?.(e.target.value)}
    />
  ),
}))

vi.mock('../../../hooks/useNomina', () => ({
  useVacaciones: () => ({ data: mocks.vacaciones, isLoading: false }),
  useCrearVacaciones: () => ({ mutateAsync: mocks.crear, isPending: false }),
  useAnularVacaciones: () => ({ mutateAsync: mocks.anular, isPending: false }),
}))

import VacacionesSection from '../VacacionesSection.jsx'
import VacacionesModal from '../VacacionesModal.jsx'

beforeEach(() => {
  mocks.perfil = { rol: 'nomina', nombre: 'Operadora' }
  mocks.vacaciones = [
    { id: 'vac-1', empleado_id: 'emp-1', desde: '2026-12-07', hasta: '2026-12-13', nota: 'Diciembre' },
  ]
  mocks.crear = vi.fn().mockResolvedValue({ ok: true })
  mocks.anular = vi.fn().mockResolvedValue({ ok: true })
})

afterEach(() => {
  cleanup()
  vi.clearAllMocks()
})

describe('VacacionesSection', () => {
  it('renderiza la lista con formato dd/mm/aaaa → dd/mm/aaaa · N días y el texto de ayuda', () => {
    render(<VacacionesSection empleadoId="emp-1" />)
    expect(screen.getByText('07/12/2026 → 13/12/2026 · 7 días')).toBeInTheDocument()
    expect(screen.getByText('Diciembre')).toBeInTheDocument()
    expect(screen.getByText(/salen en \$0 en la nómina.*por fuera del sistema/i)).toBeInTheDocument()
  })

  it('crear llama la mutación con empleadoId, desde, hasta y nota', async () => {
    render(<VacacionesSection empleadoId="emp-1" />)
    fireEvent.change(screen.getByLabelText('Vacaciones desde'), { target: { value: '2026-12-21' } })
    fireEvent.change(screen.getByLabelText('Vacaciones hasta'), { target: { value: '2026-12-27' } })
    fireEvent.change(screen.getByPlaceholderText(/Nota opcional/i), { target: { value: 'Fin de año' } })
    fireEvent.click(screen.getByRole('button', { name: /Registrar vacaciones/i }))

    await waitFor(() => {
      expect(mocks.crear).toHaveBeenCalledWith({
        empleadoId: 'emp-1',
        desde: '2026-12-21',
        hasta: '2026-12-27',
        nota: 'Fin de año',
      })
    })
  })

  it('anular pide confirmación y llama la mutación con el id', async () => {
    render(<VacacionesSection empleadoId="emp-1" />)
    fireEvent.click(screen.getByRole('button', { name: /Anular/i }))
    fireEvent.click(screen.getByRole('button', { name: /Confirmar/i }))

    await waitFor(() => {
      expect(mocks.anular).toHaveBeenCalledWith({ id: 'vac-1' })
    })
  })
})

describe('VacacionesModal', () => {
  it('abre directo cuando recibe empleadoInicial y pre-carga fechaInicial', () => {
    render(
      <VacacionesModal
        empleadoInicial={{ empleado_id: 'emp-1', empleado: { nombre: 'frailin lozano' } }}
        fechaInicial="2026-12-03"
        onClose={vi.fn()}
      />,
    )
    expect(screen.getByRole('heading', { name: /Vacaciones: Frailin Lozano/i })).toBeInTheDocument()
    expect(screen.getByLabelText('Vacaciones desde')).toHaveValue('2026-12-03')
  })

  it('muestra selector de trabajador cuando se abre sin empleadoInicial', () => {
    render(
      <VacacionesModal
        empleados={[{ empleado_id: 'emp-1', activo: true, empleado: { nombre: 'frailin lozano' } }]}
        onClose={vi.fn()}
      />,
    )
    expect(screen.getByText('Selecciona un trabajador')).toBeInTheDocument()
    expect(screen.getByText(/Elige un trabajador para ver, registrar o anular/i)).toBeInTheDocument()
  })
})
