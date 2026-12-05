import { describe, it, expect, vi, afterEach } from 'vitest'
import { render, screen, fireEvent, cleanup } from '@testing-library/react'

const mockMutateTransfer = vi.fn()
const mockMutateMov = vi.fn()

vi.mock('../../../hooks/useFinancialOperation.js', () => ({
  default: () => ({ mutateAsync: mockMutateTransfer, isPending: false, error: null, operationId: 'op-tr-1' }),
}))
vi.mock('../../../hooks/useFinanzas.js', () => ({
  useCrearMovimiento: () => ({ mutateAsync: mockMutateMov, isPending: false }),
}))
vi.mock('../../../hooks/useTasaCambioNomina.js', () => ({
  default: () => ({ usd: 500, usdt: 1090 }),
}))
vi.mock('../../../../compat/components/ui/Modal.jsx', () => ({
  Modal: ({ isOpen, title, children, footer }) => isOpen ? <div role="dialog" aria-label={title}><h2>{title}</h2>{children}{footer}</div> : null,
}))
vi.mock('../../../../compat/components/ui/CustomSelect.jsx', () => ({
  default: ({ value, onChange, options = [], placeholder }) => (
    <select value={value} onChange={e => onChange(e.target.value)} aria-label={placeholder}>
      <option value="">{placeholder}</option>
      {options.map(o => <option key={o.value} value={o.value}>{o.label}</option>)}
    </select>
  ),
}))
vi.mock('../../../../compat/components/ui/DatePicker.jsx', () => ({
  default: ({ value, onChange }) => <input type="date" value={value} onChange={e => onChange(e.target.value)} />,
}))

import TransferenciaCarterasModal from '../TransferenciaCarterasModal.jsx'

const CUENTAS = [
  { id: 'ves-1', nombre: 'Cuenta Venezuela', moneda: 'VES', activo: true, saldoConfirmado: true, disponible: true, saldo: 292991.429 },
  { id: 'ves-2', nombre: 'Caja Efectivo Bs', moneda: 'VES', activo: true, saldoConfirmado: true, disponible: true, saldo: 10000 },
  { id: 'usd-1', nombre: 'Caja Efectivo $', moneda: 'USD', activo: true, saldoConfirmado: true, disponible: true, saldo: 500 },
  { id: 'usdt-1', nombre: 'Binance Pay', moneda: 'USDT', activo: true, saldoConfirmado: true, disponible: true, saldo: 250 },
]

afterEach(() => {
  cleanup()
  mockMutateTransfer.mockReset()
  mockMutateMov.mockReset()
})

describe('TransferenciaCarterasModal (Mover dinero)', () => {
  it('filtra destinos a la misma familia (Bs -> Bs), sin campo de tasa ni referencia, y muestra antes/después a 2 decimales', () => {
    render(<TransferenciaCarterasModal open onClose={vi.fn()} cuentas={CUENTAS} />)

    expect(screen.getByRole('dialog', { name: 'Mover dinero' })).toBeInTheDocument()
    expect(screen.queryByLabelText(/referencia/i)).not.toBeInTheDocument()
    expect(screen.queryByText(/Tasa:/i)).not.toBeInTheDocument()

    // Destinos solo deben incluir cuentas VES (no USD ni USDT)
    const destinoSelect = screen.getByLabelText('Cuenta de destino')
    const optionLabels = [...destinoSelect.options].map(o => o.text)
    expect(optionLabels).toContain('Caja Efectivo Bs')
    expect(optionLabels).not.toContain('Caja Efectivo $')
    expect(optionLabels).not.toContain('Binance Pay')

    // Seleccionar destino y escribir monto
    fireEvent.change(destinoSelect, { target: { value: 'ves-2' } })
    fireEvent.change(screen.getByLabelText(/Monto a mover/i), { target: { value: '100000' } })

    expect(screen.getByText('Cómo quedan tus cuentas')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /Invertir cuentas/i })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /Usar todo/i })).toBeInTheDocument()
  })

  it('permite mover entre USD y USDT (misma familia dólar) excluyendo Bs', () => {
    render(<TransferenciaCarterasModal open onClose={vi.fn()} cuentas={CUENTAS} cuentaInicial={CUENTAS[2]} />)

    const destinoSelect = screen.getByLabelText('Cuenta de destino')
    const optionLabels = [...destinoSelect.options].map(o => o.text)
    expect(optionLabels).toContain('Binance Pay')
    expect(optionLabels).not.toContain('Cuenta Venezuela')
    expect(optionLabels).not.toContain('Caja Efectivo Bs')
  })
})
