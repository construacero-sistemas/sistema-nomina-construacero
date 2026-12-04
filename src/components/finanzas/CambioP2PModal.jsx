import { useMemo, useState } from 'react'
import { ArrowRightLeft, Coins } from 'lucide-react'
import { Modal } from '../../../compat/components/ui/Modal.jsx'
import CustomSelect from '../../../compat/components/ui/CustomSelect.jsx'
import DatePicker from '../../../compat/components/ui/DatePicker.jsx'
import useFinancialOperation from '../../hooks/useFinancialOperation.js'
import { useCrearMovimiento } from '../../hooks/useFinanzas.js'
import useTasaCambioNomina from '../../hooks/useTasaCambioNomina.js'
import { metodoPagoParaCuenta } from './cuentasCompatibles.js'
import { normalizarMontoInput } from './formatos.js'
import { isoToday } from './fechasRapidas.js'

const BINANCE_P2P_FEE_USDT = 0.05
const input = 'w-full min-h-11 rounded-xl border border-slate-300 bg-white px-3 py-2 text-base text-slate-800 focus:outline-none focus:ring-2 focus:ring-primary/20 focus:border-primary disabled:opacity-50'
const format = (value, maxDecimals = 2) => Number(value).toLocaleString('es-VE', { maximumFractionDigits: maxDecimals })

function roundStr(value, decimals = 2) {
  if (!Number.isFinite(value) || value <= 0) return ''
  return String(Number(value.toFixed(decimals)))
}

export default function CambioP2PModal({ open, onClose, cuentas = [], validarFondosEnServidor = false }) {
  const operation = useFinancialOperation('traspaso', '/api/finanzas/transferencias/crear')
  const crearMovimiento = useCrearMovimiento()
  const rates = useTasaCambioNomina()

  const activas = useMemo(() => cuentas.filter(c => c.activo !== false), [cuentas])
  const cuentasVes = useMemo(() => activas.filter(c => c.moneda === 'VES'), [activas])
  const cuentasUsdt = useMemo(() => activas.filter(c => c.moneda === 'USDT'), [activas])

  const [direccion, setDireccion] = useState('comprar') // 'comprar' (VES -> USDT) | 'vender' (USDT -> VES)
  const [cuentaVesId, setCuentaVesId] = useState(() => (cuentasVes.length === 1 ? cuentasVes[0].id : ''))
  const [cuentaUsdtId, setCuentaUsdtId] = useState(() => (cuentasUsdt.length === 1 ? cuentasUsdt[0].id : ''))
  const [montoEnviado, setMontoEnviado] = useState('')
  const [tasaP2p, setTasaP2p] = useState(() => (rates.usdt > 0 ? roundStr(rates.usdt, 2) : ''))
  const [montoRecibido, setMontoRecibido] = useState('')
  const [aplicarFeeBinance, setAplicarFeeBinance] = useState(false)
  const [comisionBancoBs, setComisionBancoBs] = useState('')
  const [fecha, setFecha] = useState(isoToday)
  const [error, setError] = useState('')

  const esCompra = direccion === 'comprar'
  const origen = esCompra
    ? cuentasVes.find(c => c.id === cuentaVesId) || (cuentasVes.length === 1 ? cuentasVes[0] : null)
    : cuentasUsdt.find(c => c.id === cuentaUsdtId) || (cuentasUsdt.length === 1 ? cuentasUsdt[0] : null)
  const destino = esCompra
    ? cuentasUsdt.find(c => c.id === cuentaUsdtId) || (cuentasUsdt.length === 1 ? cuentasUsdt[0] : null)
    : cuentasVes.find(c => c.id === cuentaVesId) || (cuentasVes.length === 1 ? cuentasVes[0] : null)

  const sinCuentas = cuentasVes.length === 0 || cuentasUsdt.length === 0
  const confirmado = validarFondosEnServidor || (origen?.saldoConfirmado === true && origen?.disponible === true)
  const saldoOrigen = Number(origen?.saldo)
  const montoEnviadoNum = Number(montoEnviado) || 0
  const montoRecibidoNum = Number(montoRecibido) || 0
  const comisionBancoNum = esCompra ? (Number(comisionBancoBs) || 0) : 0
  const totalDebitoOrigen = montoEnviadoNum + comisionBancoNum
  const excede = !validarFondosEnServidor && confirmado && Number.isFinite(saldoOrigen) && totalDebitoOrigen > saldoOrigen

  const tasaEfectiva = useMemo(() => {
    if (!(montoEnviadoNum > 0) || !(montoRecibidoNum > 0)) return 0
    return esCompra ? montoEnviadoNum / montoRecibidoNum : montoRecibidoNum / montoEnviadoNum
  }, [esCompra, montoEnviadoNum, montoRecibidoNum])

  const recalcularRecibido = (enviadoStr, tasaStr, feeActivo, dir = direccion) => {
    const env = Number(enviadoStr)
    const tasa = Number(tasaStr)
    if (!(env > 0) || !(tasa > 0)) {
      setMontoRecibido('')
      return
    }
    if (dir === 'comprar') {
      const bruto = env / tasa
      const neto = feeActivo ? Math.max(0, bruto - BINANCE_P2P_FEE_USDT) : bruto
      setMontoRecibido(roundStr(neto, 2))
    } else {
      const netoUsdt = feeActivo ? Math.max(0, env - BINANCE_P2P_FEE_USDT) : env
      setMontoRecibido(roundStr(netoUsdt * tasa, 2))
    }
  }

  function handleCambiarDireccion(nuevaDir) {
    if (nuevaDir === direccion) return
    setDireccion(nuevaDir)
    setMontoEnviado('')
    setMontoRecibido('')
    setComisionBancoBs('')
    setError('')
  }

  function handleChangeEnviado(raw) {
    const val = normalizarMontoInput(raw)
    if (val === null) return
    setMontoEnviado(val)
    recalcularRecibido(val, tasaP2p, aplicarFeeBinance)
  }

  function handleChangeTasa(raw) {
    const val = normalizarMontoInput(raw)
    if (val === null) return
    setTasaP2p(val)
    recalcularRecibido(montoEnviado, val, aplicarFeeBinance)
  }

  function handleChangeRecibido(raw) {
    const val = normalizarMontoInput(raw)
    if (val === null) return
    setMontoRecibido(val)
    const env = Number(montoEnviado)
    const rec = Number(val)
    if (env > 0 && rec > 0) {
      const efectiva = esCompra ? env / rec : rec / env
      setTasaP2p(roundStr(efectiva, 2))
    }
  }

  function handleToggleFee() {
    const next = !aplicarFeeBinance
    setAplicarFeeBinance(next)
    recalcularRecibido(montoEnviado, tasaP2p, next)
  }

  const busy = operation.isPending || crearMovimiento.isPending
  const tasaCambio = montoEnviadoNum > 0 && montoRecibidoNum > 0
    ? Number((montoRecibidoNum / montoEnviadoNum).toFixed(8))
    : 0
  const usdValuation = rates.usd > 0 ? rates.usd : tasaEfectiva
  const disabled = busy || sinCuentas || !origen || !destino || !confirmado || (!validarFondosEnServidor && excede)
    || !(montoEnviadoNum > 0) || !(montoRecibidoNum > 0) || !(tasaCambio > 0) || !(tasaEfectiva > 0) || !(usdValuation > 0)

  async function submit(e) {
    e.preventDefault()
    if (disabled) return
    setError('')
    try {
      const res = await operation.mutateAsync({
        origenCuentaId: origen.id,
        destinoCuentaId: destino.id,
        montoOrigen: String(montoEnviadoNum),
        tasaCambio: String(tasaCambio),
        tasaUsdVes: String(Number(usdValuation.toFixed(8))),
        tasaUsdtVes: String(Number(tasaEfectiva.toFixed(8))),
        fecha,
        referencia: null,
        observaciones: `Cambio P2P: ${esCompra ? 'Comprar' : 'Vender'} USDT a ${Number(tasaEfectiva.toFixed(2))} Bs/USDT`,
      })

      if (esCompra && comisionBancoNum > 0) {
        const opKey = res?.operationId || operation.operationId || crypto.randomUUID()
        await crearMovimiento.mutateAsync({
          tipo: 'egreso',
          moneda: 'VES',
          monto: comisionBancoNum,
          tasaVes: 1,
          tasaUsdVes: Number(usdValuation.toFixed(6)),
          fuenteTasa: 'FIJA',
          fecha,
          categoria: 'Financieros',
          subcategoria: 'Comisiones Bancarias',
          concepto: 'Comisión bancaria por cambio P2P',
          metodoPago: metodoPagoParaCuenta(origen),
          cuentaOrigen: origen.nombre,
          cuentaCustodiaId: origen.id,
          idempotencyKey: `${opKey}-comision-p2p`,
        })
      }
      onClose()
    } catch (err) {
      setError(err.message || 'No se pudo confirmar el cambio P2P.')
    }
  }

  const footer = (
    <>
      <button type="button" onClick={onClose} disabled={busy} className="min-h-11 px-4 py-2 rounded-xl border border-slate-300 font-bold cursor-pointer">
        Volver
      </button>
      <button
        type="submit"
        form="cambio-p2p-form"
        disabled={disabled}
        className="min-h-11 px-4 py-2 flex-1 sm:flex-none rounded-xl bg-primary text-white font-bold disabled:opacity-50 inline-flex gap-2 items-center justify-center cursor-pointer"
      >
        <ArrowRightLeft size={18} />
        {busy ? 'Confirmando...' : 'Confirmar cambio P2P'}
      </button>
    </>
  )

  const opcionesVes = cuentasVes.map(c => ({
    value: c.id,
    label: c.nombre,
    sub: validarFondosEnServidor ? 'VES' : c.saldoConfirmado ? `${format(c.saldo)} Bs` : 'Saldo pendiente',
  }))
  const opcionesUsdt = cuentasUsdt.map(c => ({
    value: c.id,
    label: c.nombre,
    sub: validarFondosEnServidor ? 'USDT' : c.saldoConfirmado ? `${format(c.saldo)} USDT` : 'Saldo pendiente',
  }))

  return (
    <Modal isOpen={open} onClose={onClose} title="Cambio P2P (Bs ↔ USDT)" className="sm:max-w-lg" busy={busy} footer={footer}>
      <form id="cambio-p2p-form" onSubmit={submit} className="space-y-4" aria-busy={busy}>
        {(error || operation.error) && (
          <p role="alert" className="p-3 rounded-xl border border-rose-200 bg-rose-50 text-rose-800 text-sm">
            {error || operation.error?.message}
          </p>
        )}

        {sinCuentas && (
          <p role="status" className="p-3 rounded-xl border border-amber-300 bg-amber-50 text-amber-900 text-sm">
            Necesitas al menos una cuenta en Bolívares (VES) y una cuenta en USDT (ej. Binance) activas para registrar un cambio P2P.
          </p>
        )}

        {/* Selector de dirección en 1 toque */}
        <div className="grid grid-cols-2 gap-1.5 p-1 rounded-2xl bg-slate-100 border border-slate-200" role="group" aria-label="Tipo de cambio P2P">
          <button
            type="button"
            disabled={busy}
            aria-pressed={esCompra}
            onClick={() => handleCambiarDireccion('comprar')}
            className={`min-h-11 rounded-xl px-3 py-2 text-xs sm:text-sm font-black transition-all cursor-pointer ${
              esCompra ? 'bg-primary text-white shadow-xs' : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            Comprar USDT (Bs → USDT)
          </button>
          <button
            type="button"
            disabled={busy}
            aria-pressed={!esCompra}
            onClick={() => handleCambiarDireccion('vender')}
            className={`min-h-11 rounded-xl px-3 py-2 text-xs sm:text-sm font-black transition-all cursor-pointer ${
              !esCompra ? 'bg-primary text-white shadow-xs' : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            Vender USDT (USDT → Bs)
          </button>
        </div>

        {/* Cuentas */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div>
            <label id="p2p-origen-label" className="block text-sm font-bold mb-1">
              {esCompra ? 'Desde (Banco Bs)' : 'Desde (Binance USDT)'}
            </label>
            <CustomSelect
              aria-labelledby="p2p-origen-label"
              placeholder={esCompra ? 'Cuenta en Bs' : 'Cuenta en USDT'}
              value={origen?.id || ''}
              onChange={v => (esCompra ? setCuentaVesId(v) : setCuentaUsdtId(v))}
              disabled={busy}
              options={esCompra ? opcionesVes : opcionesUsdt}
            />
            {origen && (
              <p className="mt-1 text-xs text-slate-500">
                Disponible: {validarFondosEnServidor ? 'Validado en servidor' : confirmado ? `${format(origen.saldo)} ${origen.moneda}` : 'Sin confirmar'}
              </p>
            )}
          </div>
          <div>
            <label id="p2p-destino-label" className="block text-sm font-bold mb-1">
              {esCompra ? 'Hacia (Binance USDT)' : 'Hacia (Banco Bs)'}
            </label>
            <CustomSelect
              aria-labelledby="p2p-destino-label"
              placeholder={esCompra ? 'Cuenta en USDT' : 'Cuenta en Bs'}
              value={destino?.id || ''}
              onChange={v => (esCompra ? setCuentaUsdtId(v) : setCuentaVesId(v))}
              disabled={busy}
              options={esCompra ? opcionesUsdt : opcionesVes}
            />
          </div>
        </div>

        {/* Montos y Tasa natural Bs/USDT */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <label className="block text-sm font-bold">
            Monto enviado ({esCompra ? 'Bs' : 'USDT'})
            <input
              className={input}
              type="text"
              inputMode="decimal"
              value={montoEnviado}
              disabled={busy}
              placeholder="0.00"
              onChange={e => handleChangeEnviado(e.target.value)}
            />
          </label>
          <label className="block text-sm font-bold">
            Tasa P2P (Bs por 1 USDT)
            <input
              className={input}
              type="text"
              inputMode="decimal"
              value={tasaP2p}
              disabled={busy}
              placeholder={rates.usdt > 0 ? roundStr(rates.usdt, 2) : 'Ej. 1092.99'}
              onChange={e => handleChangeTasa(e.target.value)}
            />
          </label>
        </div>

        <label className="block text-sm font-bold">
          Monto recibido real ({esCompra ? 'USDT' : 'Bs'})
          <input
            className={input}
            type="text"
            inputMode="decimal"
            value={montoRecibido}
            disabled={busy}
            placeholder="0.00"
            onChange={e => handleChangeRecibido(e.target.value)}
          />
          <span className="block mt-1 text-xs font-normal text-slate-500">
            Si editas lo que realmente recibiste, la tasa efectiva se ajusta sola.
          </span>
        </label>

        {/* Toggle rápido comisión Binance 0.05 USDT */}
        <div className="flex flex-wrap items-center justify-between gap-2 p-3 rounded-xl bg-slate-50 border border-slate-200">
          <div className="flex items-center gap-2 text-xs font-bold text-slate-700">
            <Coins size={15} className="text-amber-600 shrink-0" />
            <span>Descontar tarifa fija Binance P2P ({BINANCE_P2P_FEE_USDT} USDT)</span>
          </div>
          <button
            type="button"
            role="switch"
            aria-checked={aplicarFeeBinance}
            disabled={busy}
            onClick={handleToggleFee}
            className={`px-3 py-1.5 rounded-lg text-xs font-black transition-colors cursor-pointer ${
              aplicarFeeBinance ? 'bg-amber-500 text-white' : 'bg-white border border-slate-300 text-slate-600'
            }`}
          >
            {aplicarFeeBinance ? 'Aplicada (-0,05)' : 'No aplicar'}
          </button>
        </div>

        {/* Comisión bancaria opcional (solo al comprar USDT con Bs) */}
        {esCompra && (
          <label className="block text-sm font-bold">
            Comisión bancaria en Bs (opcional)
            <input
              className={input}
              type="text"
              inputMode="decimal"
              value={comisionBancoBs}
              disabled={busy}
              placeholder="Ej. 276 (Pago Móvil 0,3%)"
              onChange={e => {
                const val = normalizarMontoInput(e.target.value)
                if (val !== null) setComisionBancoBs(val)
              }}
            />
            <span className="block mt-1 text-xs font-normal text-slate-500">
              Si tu banco cobró comisión aparte, se registra automáticamente en Financieros · Comisiones Bancarias.
            </span>
          </label>
        )}

        {!validarFondosEnServidor && excede && (
          <p role="alert" className="text-sm text-rose-800">
            El total a debitar ({format(totalDebitoOrigen)} {origen?.moneda}) supera el saldo disponible ({format(origen?.saldo)} {origen?.moneda}).
          </p>
        )}

        {/* Resumen en vivo */}
        {destino && montoEnviadoNum > 0 && montoRecibidoNum > 0 && (
          <div className="p-3 bg-emerald-50 border border-emerald-200 rounded-xl text-sm text-emerald-900 space-y-1">
            <p>
              Recibes en <strong>{destino.nombre}</strong>: <strong>{format(montoRecibidoNum)} {destino.moneda}</strong>
            </p>
            <p className="text-xs text-emerald-800">
              Tasa efectiva real: <strong>{format(tasaEfectiva)} Bs / USDT</strong>
              {comisionBancoNum > 0 ? ` · + ${format(comisionBancoNum)} Bs comisión bancaria` : ''}
            </p>
          </div>
        )}

        <div>
          <label id="p2p-date-label" className="block text-sm font-bold mb-1">Fecha del cambio</label>
          <DatePicker aria-labelledby="p2p-date-label" value={fecha} onChange={setFecha} disabled={busy} clearable={false} />
        </div>

        <p className="text-xs text-slate-600">
          El débito y el crédito se registran juntos como cambio entre carteras sin inflar tus ingresos ni gastos operativos.
        </p>
      </form>
    </Modal>
  )
}
