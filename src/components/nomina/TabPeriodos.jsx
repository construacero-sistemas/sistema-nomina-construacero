// src/components/nomina/TabPeriodos.jsx
// Vista directa de la semana en curso: muestra la Hoja Semanal embebida a todo lo
// ancho (sin tarjetas intermedias ni modal extra). Si excepcionalmente hay más de un
// período activo (modo manual o semana anterior sin cerrar), ofrece un selector rápido.
import { useState, useMemo, useEffect, useRef } from 'react'
import { Plus, ClipboardList, AlertCircle } from 'lucide-react'
import { useNominaPeriodos, useEliminarPeriodo, useConfigNomina, useAsegurarSemanaActual } from '../../hooks/useNomina'
import { semanaDeConfig, DIAS_SEMANA } from '../../../server/lib/nominaSemana.js'
import Skeleton from '../../../compat/components/ui/Skeleton.jsx'
import { fechaOperativaHoy } from '../../utils/fechaOperativa.js'
import EmptyState from '../../../compat/components/ui/EmptyState.jsx'
import PeriodoFormModal from './PeriodoFormModal'
import CerrarPeriodoModal from './CerrarPeriodoModal.jsx'
import SemanaEnCursoPanel from './SemanaEnCursoPanel.jsx'
import { Modal } from '../../../compat/components/ui/Modal.jsx'

export default function TabPeriodos({ puedeGestionarNomina = false }) {
  const { data: periodos = [], isLoading, isError, refetch } = useNominaPeriodos()
  const [modalNuevo, setModalNuevo] = useState(false)
  const [seleccionadoId, setSeleccionadoId] = useState(null)
  const [cerrando, setCerrando] = useState(null)
  const [periodoEliminar, setPeriodoEliminar] = useState(null)

  const configNomina = useConfigNomina()
  const cfg = configNomina.data?.config || configNomina.data || {}
  const { modo, inicio } = semanaDeConfig(cfg)
  const automatico = modo === 'automatico'
  const diaInicio = DIAS_SEMANA[inicio]
  const diaFin = DIAS_SEMANA[(inicio + 6) % 7]

  const asegurarSemana = useAsegurarSemanaActual()
  const asegurada = useRef(false)
  useEffect(() => {
    if (asegurada.current || !puedeGestionarNomina || !configNomina.isSuccess || !automatico) return
    asegurada.current = true
    asegurarSemana.mutate()
  }, [puedeGestionarNomina, configNomina.isSuccess, automatico, asegurarSemana])

  const activos = useMemo(() => periodos.filter(p => p.estado !== 'pagado'), [periodos])
  const hoy = fechaOperativaHoy()

  const periodoActivo = useMemo(() => {
    if (!activos.length) return null
    if (seleccionadoId) {
      const encontrado = activos.find(p => p.id === seleccionadoId)
      if (encontrado) return encontrado
    }
    return activos[0]
  }, [activos, seleccionadoId])

  return (
    <div className="space-y-4">
      {(activos.length > 1 || (puedeGestionarNomina && !automatico)) && (
        <div className="flex flex-wrap items-center justify-between gap-2.5">
          {activos.length > 1 ? (
            <div role="tablist" aria-label="Períodos activos" className="flex flex-wrap items-center gap-1.5">
              {activos.map(p => {
                const seleccionado = periodoActivo?.id === p.id
                const vencido = String(p.hasta) <= hoy
                return (
                  <button
                    key={p.id}
                    type="button"
                    role="tab"
                    aria-selected={seleccionado}
                    onClick={() => setSeleccionadoId(p.id)}
                    style={{ touchAction: 'manipulation' }}
                    className={`inline-flex min-h-11 items-center gap-2 rounded-xl border px-3.5 text-xs font-bold transition-all ${
                      seleccionado
                        ? 'border-slate-900 bg-slate-900 text-white shadow-xs'
                        : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                    }`}
                  >
                    <span
                      className={`size-2 rounded-full ${vencido ? 'bg-amber-400' : 'bg-emerald-400'}`}
                      aria-hidden="true"
                    />
                    <span>{p.nombre}</span>
                  </button>
                )
              })}
            </div>
          ) : (
            <p className="text-xs font-medium text-slate-500">
              Modo manual: crea cada período con sus fechas.
            </p>
          )}

          {puedeGestionarNomina && !automatico && (
            <button
              type="button"
              onClick={() => setModalNuevo(true)}
              style={{ touchAction: 'manipulation' }}
              className="ml-auto inline-flex min-h-11 items-center gap-2 rounded-xl bg-primary px-4 text-xs font-bold text-white shadow-md shadow-primary/20 transition-all hover:brightness-110 active:scale-95"
            >
              <Plus size={15} aria-hidden="true" />
              <span>Crear Nuevo Período</span>
            </button>
          )}
        </div>
      )}

      {isLoading ? (
        <div className="space-y-3">
          <Skeleton className="h-36 rounded-2xl" />
          <Skeleton className="h-64 rounded-2xl" />
        </div>
      ) : isError ? (
        <div className="rounded-2xl border border-red-200 bg-red-50 p-4 text-xs font-medium text-red-700">
          No se pudieron cargar los períodos.{' '}
          <button type="button" onClick={() => refetch()} className="font-bold underline">Reintentar</button>
        </div>
      ) : !periodoActivo ? (
        <EmptyState
          icon={ClipboardList}
          title="No hay períodos de nómina activos"
          description={automatico
            ? (asegurarSemana.isPending
              ? 'Abriendo la semana en curso…'
              : 'La semana en curso se abre sola al entrar. Si ya la pagaste, la próxima se abrirá cuando empiece.')
            : 'Crea un período (ej. semanal o quincenal) para procesar la asistencia y liquidar salarios.'}
          actionLabel={puedeGestionarNomina && !automatico ? 'Crear período ahora' : undefined}
          onAction={puedeGestionarNomina && !automatico ? () => setModalNuevo(true) : undefined}
        />
      ) : (
        <SemanaEnCursoPanel
          key={periodoActivo.id}
          periodo={periodoActivo}
          puedeGestionarNomina={puedeGestionarNomina}
          automatico={automatico}
          diaInicio={diaInicio}
          diaFin={diaFin}
          onCerrar={() => setCerrando(periodoActivo)}
          onEliminar={() => setPeriodoEliminar(periodoActivo)}
        />
      )}

      {modalNuevo && <PeriodoFormModal onClose={() => setModalNuevo(false)} />}
      {cerrando && <CerrarPeriodoModal periodo={cerrando} onClose={() => setCerrando(null)} />}
      {periodoEliminar && <ConfirmarEliminarPeriodo periodo={periodoEliminar} onCancel={() => setPeriodoEliminar(null)} />}
    </div>
  )
}

function ConfirmarEliminarPeriodo({ periodo, onCancel }) {
  const eliminar = useEliminarPeriodo()
  return (
    <Modal isOpen title="Eliminar período de nómina" onClose={onCancel} busy={eliminar.isPending}>
      <div className="space-y-4">
        <div className="flex items-start gap-3 rounded-xl border border-rose-200 bg-rose-50 p-3 text-rose-900">
          <AlertCircle size={18} className="mt-0.5 shrink-0" />
          <p className="text-sm">
            Se eliminará <strong>{periodo.nombre}</strong> junto con su planilla calculada. No se puede eliminar si ya tiene pagos registrados. Esta acción no se puede deshacer.
          </p>
        </div>
        <div className="flex flex-wrap justify-end gap-2">
          <button
            type="button"
            onClick={onCancel}
            disabled={eliminar.isPending}
            className="min-h-11 rounded-xl border border-slate-300 px-4 py-2 text-sm font-bold text-slate-700 hover:bg-slate-50 disabled:opacity-50"
          >
            Cancelar
          </button>
          <button
            type="button"
            onClick={() => eliminar.mutate(periodo.id, { onSuccess: onCancel })}
            disabled={eliminar.isPending}
            className="min-h-11 rounded-xl bg-rose-700 px-4 py-2 text-sm font-bold text-white hover:bg-rose-800 disabled:opacity-50"
          >
            {eliminar.isPending ? 'Eliminando…' : 'Eliminar período'}
          </button>
        </div>
      </div>
    </Modal>
  )
}
