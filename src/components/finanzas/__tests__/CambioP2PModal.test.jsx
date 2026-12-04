import { describe, it, expect, vi, afterEach } from 'vitest'
import { render, screen, fireEvent, cleanup } from '@testing-library/react'

const mockMutateTransfer = vi.fn()
const mockMutateMov = vi.fn()

vi.mock('../../../hooks/useFinancialOperation.js', () => ({
  default: () => ({ mutateAsync: mockMutateTransfer, isPending: false, error: null, operationId: 'op-p2p-1' }),
}))
vi.mock('../../../hooks/useFinanzas.js', () => ({
  useCrearMovimiento: () => ({ mutateAsync: mockMutateMov, isPending: false }),
}))
vi.mock('../../../hooks/useTasaCambioNomina.js', () => ({
  default: () => ({ usd: 500, usdt: 1092.99 }),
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

import CambioP2PModal from '../CambioP2PModal.jsx'

const CUENTAS = [
  { id: 'ves-1', nombre: 'Banesco', moneda: 'VES', activo: true, saldoConfirmado: true, disponible: true, saldo: 200000 },
  { id: 'usdt-1', nombre: 'Binance Pay', moneda: 'USDT', activo: true, saldoConfirmado: true, disponible: true, saldo: 500 },
]

afterEach(() => {
  cleanup()
  mockMutateTransfer.mockReset()
  mockMutateMov.mockReset()
})

describe('CambioP2PModal', () => {
  it('calcula compra Bs -> USDT con tasa natural y toggle 0,05 USDT, sin campos de orden/referencia/nota', () => {
    render(<CambioP2PModal open onClose={vi.fn()} cuentas={CUENTAS} />)

    // No debe existir campo de Nº de orden Binance, referencia ni comerciante/nota
    expect(screen.queryByText(/orden binance/i)).not.toBeInTheDocument()
    expect(screen.queryByText(/comerciante/i)).not.toBeInTheDocument()
    expect(screen.queryByLabelText(/referencia/i)).not.toBeInTheDocument()

    const enviadoInput = screen.getByLabelText(/Monto enviado \(Bs\)/i)
    fireEvent.change(enviadoInput, { target: { value: '92000' } })

    const recibidoInput = screen.getByLabelText(/Monto recibido real \(USDT\)/i)
    // 92000 / 1092.99 = 84.17
    expect(recibidoInput.value).toBe('84.17')

    // Activar tarifa fija 0.05 USDT Binance -> 84.12
    fireEvent.click(screen.getByRole('switch'))
    expect(recibidoInput.value).toBe('84.12')
  })

  it('permite cambiar a Vender USDT (USDT -> Bs) y calcula tasa natural', () => {
    render(<CambioP2PModal open onClose={vi.fn()} cuentas={CUENTAS} />)
    fireEvent.click(screen.getByRole('button', { name: /Vender USDT/i }))

    const tasaInput = screen.getByLabelText(/Tasa P2P \(Bs por 1 USDT\)/i)
    fireEvent.change(tasaInput, { target: { value: '1085.5' } })

    const enviadoInput = screen.getByLabelText(/Monto enviado \(USDT\)/i)
    fireEvent.change(enviadoInput, { target: { value: '18.48' } })

    // Con tarifa 0.05 USDT: (18.48 - 0.05) * 1085.5 = 20005.77
    fireEvent.click(screen.getByRole('switch'))
    const recibidoInput = screen.getByLabelText(/Monto recibido real \(Bs\)/i)
    expect(Number(recibidoInput.value)).toBeCloseTo(20005.77, 1)
  })
})
