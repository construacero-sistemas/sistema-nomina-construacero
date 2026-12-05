import { useMemo, useState } from 'react'
import { ArrowRightLeft, ArrowUpDown } from 'lucide-react'
import { Modal } from '../../../compat/components/ui/Modal.jsx'
import CustomSelect from '../../../compat/components/ui/CustomSelect.jsx'
import DatePicker from '../../../compat/components/ui/DatePicker.jsx'
import useFinancialOperation from '../../hooks/useFinancialOperation.js'
import { useCrearMovimiento } from '../../hooks/useFinanzas.js'
import useTasaCambioNomina from '../../hooks/useTasaCambioNomina.js'
import { metodoPagoParaCuenta } from './cuentasCompatibles.js'
import { normalizarMontoInput } from './formatos.js'
import { isoToday } from './fechasRapidas.js'

const input = 'w-full min-h-11 rounded-xl border border-slate-300 bg-white px-3 py-2 text-base text-slate-800 focus:outline-none focus:ring-2 focus:ring-primary/20 focus:border-primary disabled:opacity-50'
const familiaMoneda = moneda => (moneda === 'VES' ? 'VES' : 'USD')
const etiquetaMoneda = moneda => (moneda === 'VES' ? 'Bs' : moneda === 'USDT' ? 'USDT' : '$')
const formatNum = value => Number(value).toLocaleString('es-VE', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
const formatMonto = (value, moneda) => {
  if (moneda === 'VES') return `Bs. ${formatNum(value)}`
  if (moneda === 'USDT') return `${formatNum(value)} USDT`
  return `$${formatNum(value)}`
}

export default function TransferenciaCarterasModal({ open, onClose, cuentas = [], cuentaInicial = null, validarFondosEnServidor = false }) {
  const operation = useFinancialOperation('traspaso', '/api/finanzas/transferencias/crear')
  const crearMovimiento = useCrearMovimiento()
  const rates = useTasaCambioNomina()

  const activas = useMemo(() => cuentas.filter(c => c.activo !== false), [cuentas])
  const [origenId, setOrigenId] = useState(cuentaInicial?.id || '')
  const [destinoId, setDestinoId] = useState('')
  const [monto, setMonto] = useState('')
  const [comisionBancoBs, setComisionBancoBs] = useState('')
  const [fecha, setFecha] = useState(isoToday)
  const [nota, setNota] = useState('')
  const [error, setError] = useState('')

  const origen = activas.find(c => c.id === origenId)
    || (validarFondosEnServidor ? activas[0] : activas.find(c => c.saldoConfirmado && c.saldo > 0))
    || activas[0]

  const destinosCompatibles = useMemo(() => {
    if (!origen) return []
    const fam = familiaMoneda(origen.moneda)
    return activas.filter(c => c.id !== origen.id && familiaMoneda(c.moneda) === fam)
  }, [activas, origen])

  const destino = destinosCompatibles.find(c => c.id === destinoId) || null
  const esVes = origen?.moneda === 'VES'
  const confirmado = validarFondosEnServidor || (origen?.saldoConfirmado === true && origen?.disponible === true)
  const sinSaldo = !validarFondosEnServidor && !activas.some(c => c.saldoConfirmado && c.disponible && c.saldo > 0)
  const saldoOrigen = Number(origen?.saldo)
  const montoNum = Number(monto) || 0
  const comisionNum = esVes ? (Number(comisionBancoBs) || 0) : 0
  const totalDebito = montoNum + comisionNum
  const excede = !validarFondosEnServidor && confirmado && Number.isFinite(saldoOrigen) && totalDebito > saldoOrigen

  const busy = operation.isPending || crearMovimiento.isPending
  const usdValuation = rates.usd > 0 ? rates.usd : 1
  const usaUsdt = origen?.moneda === 'USDT' || destino?.moneda === 'USDT'
  const disabled = busy || !origen || !destino || !confirmado || sinSaldo || (!validarFondosEnServidor && excede)
    || !(montoNum > 0) || !(usdValuation > 0)

  function handleInvertir() {
    if (!origen || !destino || busy) return
    setOrigenId(destino.id)
    setDestinoId(origen.id)
    setComisionBancoBs('')
    setError('')
  }

  async function submit(e) {
    e.preventDefault()
    if (disabled) return
    setError('')
    try {
      const res = await operation.mutateAsync({
        origenCuentaId: origen.id,
        destinoCuentaId: destino.id,
        montoOrigen: String(montoNum),
        tasaCambio: '1',
        tasaUsdVes: String(usdValuation),
        ...(usaUsdt && rates.usdt > 0 ? { tasaUsdtVes: String(rates.usdt) } : {}),
        fecha,
        referencia: null,
        observaciones: nota.trim() || `Traspaso de ${origen.nombre} a ${destino.nombre}`,
      })

      if (esVes && comisionNum > 0) {
        const opKey = res?.operationId || operation.operationId || crypto.randomUUID()
        await crearMovimiento.mutateAsync({
          tipo: 'egreso',
          moneda: 'VES',
          monto: comisionNum,
          tasaVes: 1,
          tasaUsdVes: Number(usdValuation.toFixed(6)),
          fuenteTasa: 'FIJA',
          fecha,
          categoria: 'Financieros',
          subcategoria: 'Comisiones Bancarias',
          concepto: `Comisión bancaria por traspaso (${origen.nombre} → ${destino.nombre})`,
          metodoPago: metodoPagoParaCuenta(origen),
          cuentaOrigen: origen.nombre,
          cuentaCustodiaId: origen.id,
          idempotencyKey: `${opKey}-comision-traspaso`,
        })
      }
      onClose()
    } catch (err) {
      setError(err.message || 'No se pudo confirmar el traspaso.')
    }
  }

  const footer = (
    <>
      <button type="button" onClick={onClose} disabled={busy} className="min-h-11 px-4 py-2 rounded-xl border border-slate-300 font-bold cursor-pointer">
        Volver
      </button>
      <button
        type="submit"
        form="transferencia-form"
        disabled={disabled}
        className="min-h-11 px-4 py-2 flex-1 sm:flex-none rounded-xl bg-primary text-white font-bold disabled:opacity-50 inline-flex gap-2 items-center justify-center cursor-pointer"
      >
        <ArrowRightLeft size={18} />
        {busy ? 'Confirmando...' : 'Confirmar traspaso'}
      </button>
    </>
  )

  return (
    <Modal isOpen={open} onClose={onClose} title="Mover dinero" className="sm:max-w-lg" busy={busy} footer={footer}>
      <form id="transferencia-form" onSubmit={submit} className="space-y-3.5" aria-busy={busy}>
        {(error || operation.error) && (
          <p role="alert" className="p-3 rounded-xl border border-rose-200 bg-rose-50 text-rose-800 text-sm">
            {error || operation.error?.message}
          </p>
        )}

        {sinSaldo && (
          <p role="status" className="p-3 rounded-xl border border-amber-300 bg-amber-50 text-amber-900 text-sm">
            No tienes saldo disponible en ninguna cuenta para mover dinero.
          </p>
        )}

        {/* Desde */}
        <div>
          <label id="transfer-source-label" className="block text-sm font-bold mb-1">Desde</label>
          <CustomSelect
            aria-labelledby="transfer-source-label"
            placeholder="Cuenta de origen"
            value={origen?.id || ''}
            onChange={v => { setOrigenId(v); setDestinoId(''); setMonto(''); setComisionBancoBs('') }}
            disabled={busy}
            options={activas.map(c => ({
              value: c.id,
              label: c.nombre,
              sub: validarFondosEnServidor ? etiquetaMoneda(c.moneda) : c.saldoConfirmado ? formatMonto(c.saldo, c.moneda) : 'Saldo pendiente',
            }))}
          />
          {origen && (
            <div className="mt-1 flex items-center justify-between gap-2 text-xs text-slate-600">
              <span>
                Disponible: <strong>{validarFondosEnServidor ? 'Validado en servidor' : confirmado ? formatMonto(origen.saldo, origen.moneda) : 'Sin confirmar'}</strong>
              </span>
              {!validarFondosEnServidor && confirmado && origen.saldo > 0 && (
                <button
                  type="button"
                  onClick={() => setMonto(String(Number(origen.saldo.toFixed(2))))}
                  disabled={busy}
                  className="font-bold text-primary hover:underline cursor-pointer"
                >
                  Usar todo
                </button>
              )}
            </div>
          )}
        </div>

        {/* Botón compacto invertir */}
        {origen && destino && (
          <div className="flex justify-center -my-1">
            <button
              type="button"
              onClick={handleInvertir}
              disabled={busy}
              className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full border border-slate-200 bg-slate-50 text-xs font-bold text-slate-600 hover:bg-slate-100 cursor-pointer"
            >
              <ArrowUpDown size={13} /> Invertir cuentas
            </button>
          </div>
        )}

        {/* Hacia (solo misma familia de moneda) */}
        <div>
          <label id="transfer-target-label" className="block text-sm font-bold mb-1">Hacia</label>
          <CustomSelect
            aria-labelledby="transfer-target-label"
            placeholder={destinosCompatibles.length > 0 ? 'Cuenta de destino' : 'No hay otra cuenta en esta moneda'}
            value={destino?.id || ''}
            onChange={setDestinoId}
            disabled={busy || destinosCompatibles.length === 0}
            options={destinosCompatibles.map(c => ({
              value: c.id,
              label: c.nombre,
              sub: validarFondosEnServidor ? etiquetaMoneda(c.moneda) : c.saldoConfirmado ? formatMonto(c.saldo, c.moneda) : etiquetaMoneda(c.moneda),
            }))}
          />
          <p className="mt-1 text-[11px] text-slate-500">
            Solo cuentas en {esVes ? 'Bolívares (Bs)' : 'Dólares / USDT'}. Para cambiar Bs ↔ USDT usa <strong>Cambio P2P</strong>.
          </p>
        </div>

        {/* Monto */}
        <label className="block text-sm font-bold">
          Monto a mover ({origen ? etiquetaMoneda(origen.moneda) : ''})
          <input
            className={input}
            type="text"
            inputMode="decimal"
            value={monto}
            disabled={busy}
            placeholder="0.00"
            onChange={e => {
              const value = normalizarMontoInput(e.target.value)
              if (value !== null) setMonto(value)
            }}
          />
        </label>

        {/* Comisión bancaria opcional (solo Bs -> Bs) */}
        {esVes && (
          <label className="block text-sm font-bold">
            Comisión bancaria en Bs (opcional)
            <input
              className={input}
              type="text"
              inputMode="decimal"
              value={comisionBancoBs}
              disabled={busy}
              placeholder="0.00"
              onChange={e => {
                const value = normalizarMontoInput(e.target.value)
                if (value !== null) setComisionBancoBs(value)
              }}
            />
          </label>
        )}

        {!validarFondosEnServidor && excede && (
          <p role="alert" className="text-sm text-rose-800">
            El monto supera el saldo disponible. Máximo: {formatMonto(origen.saldo, origen.moneda)}.
          </p>
        )}

        {/* Vista previa: Cómo quedan tus cuentas */}
        {origen && destino && montoNum > 0 && !excede && (
          <div className="p-3 bg-emerald-50 border border-emerald-200 rounded-xl text-xs text-emerald-950 space-y-1">
            <p className="font-black text-emerald-900">Cómo quedan tus cuentas</p>
            {!validarFondosEnServidor && origen.saldoConfirmado && destino.saldoConfirmado ? (
              <>
                <p className="flex justify-between gap-2">
                  <span className="truncate">{origen.nombre}</span>
                  <span className="font-mono font-bold shrink-0">
                    {formatMonto(origen.saldo, origen.moneda)} → {formatMonto(origen.saldo - totalDebito, origen.moneda)}
                  </span>
                </p>
                <p className="flex justify-between gap-2">
                  <span className="truncate">{destino.nombre}</span>
                  <span className="font-mono font-bold shrink-0">
                    {formatMonto(destino.saldo, destino.moneda)} → {formatMonto(destino.saldo + montoNum, destino.moneda)}
                  </span>
                </p>
              </>
            ) : (
              <p>
                Sale <strong>{formatMonto(totalDebito, origen.moneda)}</strong> de {origen.nombre} y entra <strong>{formatMonto(montoNum, destino.moneda)}</strong> en {destino.nombre}.
              </p>
            )}
          </div>
        )}

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div>
            <label id="transfer-date-label" className="block text-sm font-bold mb-1">Fecha</label>
            <DatePicker aria-labelledby="transfer-date-label" value={fecha} onChange={setFecha} disabled={busy} clearable={false} />
          </div>
          <label className="block text-sm font-bold">
            Nota (opcional)
            <input
              className={input}
              value={nota}
              maxLength={300}
              placeholder="Ej: Retiro para caja"
              onChange={e => setNota(e.target.value)}
              disabled={busy}
            />
          </label>
        </div>

        <p className="text-xs text-slate-500">
          Solo mueve dinero entre tus cuentas; no cuenta como ingreso ni gasto.
        </p>
      </form>
    </Modal>
  )
}
