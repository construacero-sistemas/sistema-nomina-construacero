// src/components/nomina/SemanaEnCursoPanel.jsx
// Workspace directo de la semana en curso: reemplaza la tarjeta intermedia + modal
// por una vista limpia a todo lo ancho con cabecera operativa, tira de 4 métricas
// reales y la Hoja Semanal embebida lista para consultar, ajustar, exportar y cerrar.
import { useMemo, useState } from 'react'
import {
  AlertTriangle,
  Calculator,
  CheckCircle2,
  Download,
  FileText,
  Lock,
  MoreVertical,
  RefreshCw,
  ShoppingBag,
  Trash2,
} from 'lucide-react'
import {
  useCalcularPeriodo,
  useNominaLineas,
  useTasasPeriodo,
} from '../../hooks/useNomina'
import useHojaSemanal from '../../hooks/useHojaSemanal.js'
import useAutoCalculoPeriodo from '../../hooks/useAutoCalculoPeriodo.js'
import { formatBs } from '../../hooks/useMonedaNomina.js'
import { useConfigNegocio } from '../../../compat/hooks/useConfigNegocio.js'
import { Modal } from '../../../compat/components/ui/Modal.jsx'
import Skeleton from '../../../compat/components/ui/Skeleton.jsx'
import { logClientError } from '../../../compat/utils/errorLogger.js'
import { fechaOperativaHoy } from '../../utils/fechaOperativa.js'
import { VENDEDORES_EN_NOMINA } from '../../config/comisionesVendedores.js'
import HojaSemanal from './HojaSemanal.jsx'
import LiquidacionModal from './LiquidacionModal'
import ImportarComisionesPosModal from './ImportarComisionesPosModal.jsx'
import { hojaACsv } from './hojaSemanalCsv.js'
import { fmt } from './periodoDetalleUtils.js'

const TACTIL = { touchAction: 'manipulation' }

function fmtFechaCorta(f) {
  if (!f) return ''
  return new Date(`${f}T12:00:00`).toLocaleDateString('es-VE', { day: '2-digit', month: 'short' })
}

function nombreYaTraeRango(nombre) {
  return /\([^)]*[–—-][^)]*\)/.test(String(nombre || '')) || /\b\d{1,2}\s*[–—]\s*\d{1,2}\b/.test(String(nombre || ''))
}

function descargarCsv(nombre, contenido) {
  const blob = new Blob([contenido], { type: 'text/csv;charset=utf-8;' })
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download = `hoja-semanal-${String(nombre || 'periodo').replace(/[^\w-]+/g, '-').toLowerCase()}.csv`
  link.click()
  URL.revokeObjectURL(url)
}

export default function SemanaEnCursoPanel({
  periodo,
  puedeGestionarNomina = false,
  automatico = true,
  diaInicio = 'jueves',
  diaFin = 'miércoles',
  onCerrar,
  onEliminar,
}) {
  const { data: lineas = [], isLoading, isError, refetch } = useNominaLineas(periodo.id)
  const { data: hojaData } = useHojaSemanal(periodo.id)
  const { data: configNegocio } = useConfigNegocio()
  const calcular = useCalcularPeriodo()

  const [menuAbierto, setMenuAbierto] = useState(false)
  const [liquidando, setLiquidando] = useState(null)
  const [exportando, setExportando] = useState(false)
  const [importandoComisiones, setImportandoComisiones] = useState(false)
  const [jornadasAbiertas, setJornadasAbiertas] = useState(null)

  const abierto = periodo.estado === 'abierto'
  const autoCalculo = useAutoCalculoPeriodo(periodo, puedeGestionarNomina)

  const { data: tasasCierre = [] } = useTasasPeriodo(abierto ? null : periodo.id)
  const tasaCongelada = useMemo(() => {
    if (abierto || !tasasCierre.length) return null
    return tasasCierre.find(t => t.moneda_origen === 'USD') || tasasCierre[0] || null
  }, [abierto, tasasCierre])

  const tasaPeriodo = tasaCongelada ? (Number(tasaCongelada.valor) || 0) : 0
  const bsDeFilaHoja = fila => {
    if (fila.pagado && Number(fila.tasaPago) > 0 && fila.totalPagadoBs != null) return Number(fila.totalPagadoBs)
    const linea = lineas.find(l => l.id === fila.lineaId)
    const neto = Number(linea ? linea.total_neto_usd : fila.neto) || 0
    return tasaPeriodo > 0 ? neto * tasaPeriodo : 0
  }

  const hoy = fechaOperativaHoy()
  const ultimoDia = periodo.estado !== 'pagado' && String(periodo.hasta) === hoy
  const terminada = periodo.estado !== 'pagado' && String(periodo.hasta) < hoy
  const listoParaCerrar = ultimoDia || terminada
  const puedeCerrar = puedeGestionarNomina && (abierto || periodo.estado === 'cerrado')

  const totales = useMemo(() => {
    const usaLineas = lineas.length > 0
    const empleados = usaLineas ? lineas.length : Number(periodo.total_empleados || 0)
    const conVacaciones = usaLineas ? lineas.filter(l => Number(l.dias_vacaciones || 0) > 0).length : 0
    const bruto = usaLineas
      ? lineas.reduce((s, l) => s + Number(l.total_bruto_usd || 0), 0)
      : Number(periodo.total_bruto_usd || 0)
    const deducciones = usaLineas
      ? lineas.reduce((s, l) => s + Number(l.deducciones_usd || 0), 0)
      : Number(periodo.total_deducciones_usd || 0)
    const neto = usaLineas
      ? lineas.reduce((s, l) => s + Number(l.total_neto_usd || 0), 0)
      : Number(periodo.total_neto_usd || 0)
    return { empleados, conVacaciones, bruto, deducciones, neto }
  }, [lineas, periodo])

  const estadoBadge = terminada
    ? { label: 'Semana terminada · Lista para cerrar', cls: 'border-amber-300 bg-amber-50 text-amber-900', dot: 'bg-amber-500' }
    : ultimoDia
      ? { label: 'Último día · Lista para cerrar', cls: 'border-amber-300 bg-amber-50 text-amber-900', dot: 'bg-amber-500' }
      : abierto
        ? { label: 'En curso', cls: 'border-emerald-200 bg-emerald-50 text-emerald-800', dot: 'bg-emerald-500' }
        : { label: 'Cerrado · Sin marcar pagado', cls: 'border-amber-200 bg-amber-50 text-amber-800', dot: 'bg-amber-500' }

  function recalcularAhora() {
    setMenuAbierto(false)
    calcular.mutate(periodo.id, {
      onError: error => {
        const detalle = error?.payload?.jornadas_abiertas
        if (!Array.isArray(detalle)) return
        setJornadasAbiertas({ total: Number(error.payload.total_jornadas_abiertas) || detalle.length, detalle })
      },
    })
  }

  async function exportarPlanillaPdf() {
    setExportando(true)
    try {
      const { generarNominaResumenPDF } = await import('../../services/pdf/nominaResumenPDF')
      await generarNominaResumenPDF({
        periodo,
        lineas,
        hoja: hojaData || null,
        tasaCongelada: tasaCongelada || null,
        config: configNegocio ?? {},
        action: 'download',
      })
    } catch (e) {
      logClientError({ mensaje: `Error exportando planilla: ${e?.message || e}`, stack: e?.stack, categoria: 'NOMINA_PDF' })
    } finally {
      setExportando(false)
    }
  }

  function exportarExcelCsv() {
    if (!hojaData?.filas?.length) return
    const csv = hojaACsv({ periodo, filas: hojaData.filas, totales: hojaData.totales, bsDe: bsDeFilaHoja })
    descargarCsv(periodo.nombre, csv)
  }

  const sincronizando = autoCalculo.estado === 'comprobando' || calcular.isPending

  return (
    <div className="space-y-4">
      <section
        aria-label={`Resumen de ${periodo.nombre}`}
        className="overflow-visible rounded-2xl border border-slate-200/90 bg-white shadow-sm"
      >
        <div className="flex flex-col gap-3 border-b border-slate-100 p-4 lg:flex-row lg:items-center lg:justify-between">
          <div className="min-w-0 space-y-1">
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="break-words text-base font-black tracking-tight text-slate-900 sm:text-lg">
                {periodo.nombre}
              </h2>
              <span className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-[11px] font-bold ${estadoBadge.cls}`}>
                <span className={`size-1.5 rounded-full ${estadoBadge.dot}`} aria-hidden="true" />
                {estadoBadge.label}
              </span>
            </div>

            <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-500">
              {!nombreYaTraeRango(periodo.nombre) && (
                <span className="font-semibold text-slate-600">
                  {fmtFechaCorta(periodo.desde)} – {fmtFechaCorta(periodo.hasta)}
                </span>
              )}
              <span>
                {automatico
                  ? <>Automática (<strong className="font-semibold text-slate-700">{diaInicio}</strong> a <strong className="font-semibold text-slate-700">{diaFin}</strong>)</>
                  : 'Modo manual'}
              </span>
              {abierto && (
                <span role="status" className="inline-flex items-center gap-1 font-semibold text-slate-600">
                  {sincronizando ? (
                    <>
                      <RefreshCw size={12} className="animate-spin text-sky-600" aria-hidden="true" />
                      Actualizando…
                    </>
                  ) : autoCalculo.estado === 'al-dia' || autoCalculo.estado === 'actualizado' ? (
                    <>
                      <CheckCircle2 size={12} className="text-emerald-600" aria-hidden="true" />
                      Al día con asistencia
                    </>
                  ) : null}
                </span>
              )}
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={exportarPlanillaPdf}
              disabled={exportando || lineas.length === 0}
              style={TACTIL}
              className="inline-flex min-h-11 items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 text-xs font-bold text-slate-700 transition-colors hover:bg-slate-50 disabled:opacity-50"
            >
              <FileText size={14} className="text-rose-600" aria-hidden="true" />
              <span>{exportando ? 'Generando…' : 'PDF'}</span>
            </button>

            <button
              type="button"
              onClick={exportarExcelCsv}
              disabled={!hojaData?.filas?.length}
              style={TACTIL}
              className="inline-flex min-h-11 items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 text-xs font-bold text-slate-700 transition-colors hover:bg-slate-50 disabled:opacity-50"
            >
              <Download size={14} className="text-emerald-700" aria-hidden="true" />
              <span>Excel</span>
            </button>

            {puedeGestionarNomina && (
              <div className="relative">
                <button
                  type="button"
                  aria-label={`Más acciones para ${periodo.nombre}`}
                  aria-haspopup="menu"
                  aria-expanded={menuAbierto}
                  onClick={() => setMenuAbierto(v => !v)}
                  style={TACTIL}
                  className="inline-flex min-h-11 min-w-11 items-center justify-center rounded-xl border border-slate-200 bg-white text-slate-600 transition-colors hover:bg-slate-50 hover:text-slate-900"
                  title="Más acciones"
                >
                  <MoreVertical size={17} aria-hidden="true" />
                </button>
                {menuAbierto && (
                  <>
                    <button
                      type="button"
                      aria-label="Cerrar menú de acciones"
                      className="fixed inset-0 z-10 cursor-default"
                      onClick={() => setMenuAbierto(false)}
                    />
                    <div
                      role="menu"
                      aria-label={`Acciones de ${periodo.nombre}`}
                      className="absolute right-0 top-full z-20 mt-1.5 w-52 rounded-xl border border-slate-200 bg-white p-1.5 shadow-xl"
                    >
                      {abierto && (
                        <button
                          type="button"
                          role="menuitem"
                          disabled={calcular.isPending}
                          onClick={recalcularAhora}
                          className="flex min-h-11 w-full items-center gap-2 rounded-lg px-3 py-2 text-left text-xs font-bold text-slate-700 hover:bg-slate-50 disabled:opacity-50"
                        >
                          <Calculator size={15} className="text-slate-500" aria-hidden="true" />
                          Recalcular ahora
                        </button>
                      )}
                      {VENDEDORES_EN_NOMINA && abierto && lineas.length > 0 && (
                        <button
                          type="button"
                          role="menuitem"
                          onClick={() => { setMenuAbierto(false); setImportandoComisiones(true) }}
                          className="flex min-h-11 w-full items-center gap-2 rounded-lg px-3 py-2 text-left text-xs font-bold text-amber-900 hover:bg-amber-50"
                        >
                          <ShoppingBag size={15} className="text-amber-700" aria-hidden="true" />
                          Importar Comisiones POS
                        </button>
                      )}
                      <button
                        type="button"
                        role="menuitem"
                        onClick={() => { setMenuAbierto(false); onEliminar() }}
                        className="flex min-h-11 w-full items-center gap-2 rounded-lg px-3 py-2 text-left text-xs font-bold text-rose-700 hover:bg-rose-50"
                      >
                        <Trash2 size={15} aria-hidden="true" />
                        Eliminar período
                      </button>
                    </div>
                  </>
                )}
              </div>
            )}

            {puedeCerrar && (
              <button
                type="button"
                onClick={onCerrar}
                disabled={calcular.isPending}
                style={TACTIL}
                className={`inline-flex min-h-11 items-center gap-1.5 rounded-xl px-4 text-xs font-black text-white shadow-xs transition-all active:scale-95 disabled:opacity-50 ${
                  listoParaCerrar
                    ? 'bg-emerald-700 hover:bg-emerald-800'
                    : 'bg-slate-900 hover:bg-slate-800'
                }`}
              >
                <Lock size={14} aria-hidden="true" />
                <span>Revisar y cerrar</span>
              </button>
            )}
          </div>
        </div>

        <div className="grid grid-cols-2 divide-y divide-slate-100 bg-slate-50/50 sm:grid-cols-4 sm:divide-x sm:divide-y-0">
          <div className="px-4 py-3">
            <span className="block text-[10px] font-bold uppercase tracking-wider text-slate-400">Personal</span>
            <div className="mt-0.5 flex flex-wrap items-baseline gap-1.5">
              <strong className="text-lg font-black tabular-nums text-slate-900">{totales.empleados}</strong>
              {totales.conVacaciones > 0 && (
                <span className="rounded-full bg-sky-100 px-2 py-0.5 text-[10px] font-bold text-sky-800">
                  {totales.conVacaciones} vac.
                </span>
              )}
            </div>
          </div>

          <div className="px-4 py-3">
            <span className="block text-[10px] font-bold uppercase tracking-wider text-slate-400">Total a cobrar</span>
            <strong className="mt-0.5 block text-lg font-black tabular-nums text-slate-900">
              ${fmt(totales.bruto)}
            </strong>
          </div>

          <div className="px-4 py-3">
            <span className="block text-[10px] font-bold uppercase tracking-wider text-slate-400">Descuentos</span>
            <strong className={`mt-0.5 block text-lg font-black tabular-nums ${totales.deducciones > 0 ? 'text-rose-600' : 'text-slate-400'}`}>
              {totales.deducciones > 0 ? `-$${fmt(totales.deducciones)}` : '$0,00'}
            </strong>
          </div>

          <div className="bg-emerald-50/50 px-4 py-3">
            <div className="flex items-center justify-between gap-1">
              <span className="block text-[10px] font-bold uppercase tracking-wider text-emerald-700">Neto a pagar</span>
              <span className="text-[10px] font-bold text-emerald-600">USD</span>
            </div>
            <strong className="mt-0.5 block text-lg font-black tabular-nums text-emerald-800">
              ${fmt(totales.neto)}
            </strong>
            {tasaCongelada && (
              <span className="block font-mono text-[11px] font-bold text-emerald-700">
                {formatBs(totales.neto * Number(tasaCongelada.valor || 0))}
              </span>
            )}
          </div>
        </div>
      </section>

      {autoCalculo.estado === 'jornadas-abiertas' && (
        <div role="alert" className="flex items-start gap-2.5 rounded-2xl border border-amber-300 bg-amber-50 p-3.5 text-xs font-semibold text-amber-950">
          <AlertTriangle size={16} className="mt-0.5 shrink-0 text-amber-700" aria-hidden="true" />
          <span>
            Hay {autoCalculo.jornadas} registro(s) con entrada y sin salida: la hoja semanal no se actualizó automáticamente. Corrige el marcaje o usa «Recalcular ahora» en el menú ⋮.
          </span>
        </div>
      )}

      {autoCalculo.estado === 'error' && (
        <div role="alert" className="flex items-start gap-2.5 rounded-2xl border border-rose-200 bg-rose-50 p-3.5 text-xs font-semibold text-rose-800">
          <AlertTriangle size={16} className="mt-0.5 shrink-0" aria-hidden="true" />
          <span>No se pudo sincronizar automáticamente la hoja semanal. Usa «Recalcular ahora» en el menú ⋮.</span>
        </div>
      )}

      {isError ? (
        <div role="alert" className="space-y-2 rounded-2xl border border-rose-200 bg-rose-50 p-4 text-xs text-rose-800">
          <p className="font-semibold">No se pudieron consultar los recibos de este período.</p>
          <button type="button" onClick={() => refetch()} className="min-h-11 rounded-xl border border-rose-300 bg-white px-4 font-bold">
            Volver a intentar
          </button>
        </div>
      ) : isLoading ? (
        <Skeleton className="h-72 rounded-2xl" />
      ) : (
        <div className="rounded-2xl border border-slate-200/90 bg-white p-3 shadow-sm sm:p-4">
          <HojaSemanal
            periodo={periodo}
            lineas={lineas}
            abierto={abierto}
            puedeGestionarNomina={puedeGestionarNomina}
            bsDe={bsDeFilaHoja}
            tasa={tasaPeriodo}
            tasaOrigen="cierre"
            onAgregarDescuento={setLiquidando}
          />
        </div>
      )}

      {liquidando && (
        <LiquidacionModal
          linea={liquidando}
          onClose={() => setLiquidando(null)}
        />
      )}

      {VENDEDORES_EN_NOMINA && importandoComisiones && (
        <ImportarComisionesPosModal
          periodo={periodo}
          onClose={() => setImportandoComisiones(false)}
        />
      )}

      {jornadasAbiertas && (
        <Modal
          isOpen
          title="Hay jornadas sin salida registrada"
          onClose={() => setJornadasAbiertas(null)}
          busy={calcular.isPending}
          className="max-w-lg"
        >
          <div className="space-y-4">
            <p className="text-sm text-slate-700">
              Hay <strong>{jornadasAbiertas.total}</strong> jornada(s) con entrada y sin salida. Si continúas sin corregirlas, esos días no se pagan.
            </p>
            <ul className="max-h-56 divide-y divide-slate-100 overflow-y-auto rounded-xl border border-amber-200 bg-amber-50/60 text-xs">
              {jornadasAbiertas.detalle.map((j, i) => (
                <li key={`${j.empleado_id}-${j.fecha}-${i}`} className="flex items-center justify-between gap-2 px-3 py-2 text-amber-950">
                  <span className="truncate font-bold">{j.empleado_nombre || 'Empleado'}</span>
                  <span className="shrink-0 font-mono text-[11px]">{j.fecha} · entrada {j.hora_entrada ? String(j.hora_entrada).slice(0, 5) : '—'}</span>
                </li>
              ))}
            </ul>
            <div className="flex flex-wrap justify-end gap-2">
              <button type="button" onClick={() => setJornadasAbiertas(null)} disabled={calcular.isPending} className="min-h-11 rounded-xl border border-slate-300 px-4 py-2 text-sm font-bold text-slate-700">
                Cancelar
              </button>
              <button
                type="button"
                disabled={calcular.isPending}
                onClick={() => calcular.mutate({ periodoId: periodo.id, confirmarJornadasAbiertas: true }, { onSuccess: () => setJornadasAbiertas(null) })}
                className="min-h-11 rounded-xl bg-amber-600 px-4 py-2 text-sm font-bold text-white hover:bg-amber-700 disabled:opacity-50"
              >
                {calcular.isPending ? 'Calculando…' : 'Calcular de todas formas'}
              </button>
            </div>
          </div>
        </Modal>
      )}
    </div>
  )
}
