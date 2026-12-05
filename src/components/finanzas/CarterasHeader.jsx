import { ArrowRightLeft, Building2, DollarSign, Inbox, Wallet } from 'lucide-react'
const money = n => n == null || !Number.isFinite(Number(n)) ? 'Sin confirmar' : Number(n).toLocaleString('es-VE', { minimumFractionDigits: 2, maximumFractionDigits: 2 })

export default function CarterasHeader({ saldos, filtroCartera, sinCuenta, onPreviewConciliacion, onSelectCartera, onOpenTransferencia,
  loading = false, error = '', conciliacionPendiente = false, onRetry }) {
  return <section aria-label="Dinero en tus cuentas" className="space-y-3">
    <div className="flex flex-wrap justify-between items-center gap-3">
      <h2 className="text-base font-black text-slate-800 inline-flex items-center gap-2"><Wallet size={20} aria-hidden="true" />Dinero en tus cuentas</h2>
      <button type="button" onClick={onOpenTransferencia} disabled={!saldos || loading || !!error}
        className="min-h-11 px-3 py-2 inline-flex items-center gap-2 rounded-xl border border-slate-300 bg-white font-bold text-sm disabled:opacity-60 cursor-pointer"><ArrowRightLeft size={18} />Mover dinero</button>
    </div>

    {(loading || error || !saldos) && <div role={error ? 'alert' : 'status'} className="p-4 rounded-2xl border border-amber-300 bg-amber-50 text-amber-900 text-sm">
      <p>{loading ? 'Consultando saldos de tus cuentas...' : error || 'Todavía no se pudieron cargar los saldos.'}</p>
      {onRetry && !loading && <button type="button" onClick={onRetry} className="min-h-11 mt-2 px-3 py-2 border border-amber-400 rounded-xl font-bold cursor-pointer">Actualizar saldos</button>}
    </div>}

    {saldos && !error && !loading && <>
      <p className="text-sm text-slate-700">Total en tus cuentas: <strong>{saldos.patrimonioTotalUsd == null ? 'Pendiente de tasas' : `$${money(saldos.patrimonioTotalUsd)} USD`}</strong></p>
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        {[{ id: 'USD', title: 'Dólares / USDT', icon: DollarSign, principal: saldos.usd?.totalUsd == null ? 'Pendiente' : `$${money(saldos.usd.totalUsd)} USD`, sub: 'Efectivo $, Zelle y Binance USDT.' },
          { id: 'VES', title: 'Bolívares (Bs)', icon: Building2, principal: `Bs. ${money(saldos.ves?.totalVes)}`, sub: saldos.ves?.totalEquivUsd == null ? 'Bancos y efectivo en bolívares.' : `Equivale aprox. a $${money(saldos.ves.totalEquivUsd)} USD.` }].map(item => <button key={item.id} type="button" onClick={() => onSelectCartera?.(filtroCartera === item.id ? '' : item.id)} aria-pressed={filtroCartera === item.id}
          className={`min-h-11 text-left rounded-2xl border p-4 min-w-0 cursor-pointer ${filtroCartera === item.id ? 'border-primary bg-blue-50' : 'border-slate-200 bg-white'}`}>
          <span className="flex items-center gap-2 text-sm font-bold text-slate-700"><item.icon size={20} aria-hidden="true" />{item.title}</span>
          <strong className="block text-xl text-slate-900 mt-2 break-words">{item.principal}</strong>
          <span className="block text-xs text-slate-600 mt-2">{item.sub}</span>
        </button>)}
      </div>
    </>}

    {(sinCuenta?.sinCuenta > 0 || conciliacionPendiente) && <div className="flex flex-wrap items-center justify-between gap-2 p-3 rounded-xl bg-amber-50 border border-amber-200 text-amber-900 text-sm">
      <span className="inline-flex items-center gap-2 font-medium">
        <Inbox size={16} />
        {sinCuenta?.sinCuenta > 0
          ? `Tienes ${sinCuenta.sinCuenta} movimiento(s) sin cuenta asignada.`
          : 'Hay movimientos sin cuenta asignada.'}
      </span>
      {onPreviewConciliacion && <button type="button" onClick={onPreviewConciliacion} className="min-h-10 px-3 py-1.5 rounded-lg bg-white border border-amber-300 text-amber-900 text-xs font-bold hover:bg-amber-100 cursor-pointer">Asignar cuenta</button>}
    </div>}
  </section>
}
