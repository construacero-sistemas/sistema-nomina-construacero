// src/components/nomina/VacacionesSection.jsx
// Sección de vacaciones dentro de la ficha del empleado: lista, alta y anulación.
import { useMemo, useState } from 'react'
import { CalendarOff, Plus, Trash2 } from 'lucide-react'
import DatePicker from '../../../compat/components/ui/DatePicker.jsx'
import useAuthStore from '../../../compat/store/useAuthStore.js'
import { tieneCapacidad } from '../../config/accesoModulos.js'
import { useAnularVacaciones, useCrearVacaciones, useVacaciones } from '../../hooks/useNomina'
import { validarRangoVacaciones } from '../../../server/lib/nominaVacaciones.js'
import { fechaOperativaHoy } from '../../utils/fechaOperativa.js'

function desplazarDias(iso, delta) {
  const d = new Date(`${iso}T12:00:00Z`)
  d.setUTCDate(d.getUTCDate() + delta)
  return d.toISOString().slice(0, 10)
}

function formatoFechaLatam(iso) {
  const s = String(iso || '').slice(0, 10)
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) return s
  return `${s.slice(8, 10)}/${s.slice(5, 7)}/${s.slice(0, 4)}`
}

function diasInclusivos(desde, hasta) {
  const r = validarRangoVacaciones({ desde, hasta })
  return r.ok ? r.dias : 0
}

export default function VacacionesSection({ empleadoId, fechaInicial = '', sinMarco = false, puedeGestionar: puedeGestionarProp }) {
  const perfil = useAuthStore(s => s.perfil)
  const puedeGestionar = puedeGestionarProp ?? tieneCapacidad(perfil, 'administrarNomina')

  const hoy = fechaOperativaHoy()
  const rangoConsulta = useMemo(() => ({
    desde: desplazarDias(hoy, -365),
    hasta: desplazarDias(hoy, 365),
  }), [hoy])

  const { data: vacaciones = [], isLoading } = useVacaciones({
    desde: rangoConsulta.desde,
    hasta: rangoConsulta.hasta,
    empleadoId,
  })
  const crear = useCrearVacaciones()
  const anular = useAnularVacaciones()

  const [desde, setDesde] = useState(fechaInicial || '')
  const [hasta, setHasta] = useState('')
  const [nota, setNota] = useState('')
  const [errorLocal, setErrorLocal] = useState('')
  const [confirmandoId, setConfirmandoId] = useState(null)

  const cargando = crear.isPending || anular.isPending

  async function handleRegistrar() {
    setErrorLocal('')
    const validacion = validarRangoVacaciones({ desde, hasta })
    if (!validacion.ok) {
      setErrorLocal(validacion.error)
      return
    }
    try {
      await crear.mutateAsync({ empleadoId, desde: validacion.desde, hasta: validacion.hasta, nota: nota.trim() || undefined })
      setDesde('')
      setHasta('')
      setNota('')
    } catch (err) {
      setErrorLocal(err?.message || 'No se pudieron registrar las vacaciones')
    }
  }

  async function handleConfirmarAnular(id) {
    setErrorLocal('')
    try {
      await anular.mutateAsync({ id })
      setConfirmandoId(null)
    } catch (err) {
      setErrorLocal(err?.message || 'No se pudieron anular las vacaciones')
    }
  }

  return (
    <section
      aria-labelledby="vacaciones-section-title"
      className={sinMarco ? 'space-y-3' : 'mt-4 space-y-3 rounded-2xl border border-slate-200 bg-slate-50/70 p-3.5'}
    >
      <div className="flex items-center gap-2">
        <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-sky-100 text-sky-700">
          <CalendarOff size={15} aria-hidden="true" />
        </span>
        <div>
          <h4 id="vacaciones-section-title" className="text-xs font-black uppercase tracking-wider text-slate-800">
            Vacaciones
          </h4>
          <p className="text-[11px] leading-snug text-slate-500">
            Los días dentro del rango (incluidos sábados, domingos y feriados) salen en $0 en la nómina. Las vacaciones se pagan por fuera del sistema.
          </p>
        </div>
      </div>

      {errorLocal && (
        <div role="alert" className="rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-semibold text-rose-700">
          {errorLocal}
        </div>
      )}

      {isLoading ? (
        <p className="text-xs text-slate-400">Cargando vacaciones...</p>
      ) : vacaciones.length === 0 ? (
        <p className="rounded-xl border border-dashed border-slate-200 bg-white px-3 py-2.5 text-xs text-slate-500">
          Sin vacaciones registradas en los últimos 12 meses ni próximas.
        </p>
      ) : (
        <ul className="space-y-1.5" aria-label="Vacaciones registradas">
          {vacaciones.map(v => {
            const dias = diasInclusivos(v.desde, v.hasta)
            const confirmando = confirmandoId === v.id
            return (
              <li key={v.id} className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs">
                <div className="min-w-0">
                  <p className="font-bold text-slate-800">
                    {formatoFechaLatam(v.desde)} → {formatoFechaLatam(v.hasta)} · {dias} {dias === 1 ? 'día' : 'días'}
                  </p>
                  {v.nota && <p className="truncate text-[11px] text-slate-500">{v.nota}</p>}
                </div>
                {puedeGestionar && (
                  confirmando ? (
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => handleConfirmarAnular(v.id)}
                        disabled={cargando}
                        className="min-h-9 rounded-lg bg-rose-600 px-2.5 text-[11px] font-bold text-white hover:bg-rose-700 disabled:opacity-50"
                      >
                        Confirmar
                      </button>
                      <button
                        type="button"
                        onClick={() => setConfirmandoId(null)}
                        disabled={cargando}
                        className="min-h-9 rounded-lg border border-slate-200 bg-white px-2.5 text-[11px] font-bold text-slate-600 hover:bg-slate-50"
                      >
                        Cancelar
                      </button>
                    </div>
                  ) : (
                    <button
                      type="button"
                      onClick={() => setConfirmandoId(v.id)}
                      disabled={cargando}
                      className="inline-flex min-h-9 items-center gap-1 rounded-lg border border-rose-200 bg-rose-50 px-2.5 text-[11px] font-bold text-rose-700 hover:bg-rose-100 disabled:opacity-50"
                    >
                      <Trash2 size={12} aria-hidden="true" />
                      Anular
                    </button>
                  )
                )}
              </li>
            )
          })}
        </ul>
      )}

      {puedeGestionar && (
        <div className="space-y-2 border-t border-slate-200/80 pt-2.5">
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
            <div>
              <label htmlFor="vac-desde" className="mb-1 block text-[11px] font-bold text-slate-600">Desde</label>
              <DatePicker
                id="vac-desde"
                value={desde}
                onChange={val => {
                  setDesde(val || '')
                  if (val && hasta && val > hasta) setHasta(val)
                }}
                disabled={cargando}
                aria-label="Vacaciones desde"
              />
            </div>
            <div>
              <label htmlFor="vac-hasta" className="mb-1 block text-[11px] font-bold text-slate-600">Hasta</label>
              <DatePicker
                id="vac-hasta"
                value={hasta}
                min={desde || undefined}
                onChange={val => setHasta(val || '')}
                disabled={cargando}
                aria-label="Vacaciones hasta"
              />
            </div>
          </div>
          <div className="flex flex-col gap-2 sm:flex-row">
            <input
              type="text"
              value={nota}
              onChange={e => setNota(e.target.value)}
              placeholder="Nota opcional (ej: vacaciones anuales)"
              maxLength={300}
              disabled={cargando}
              className="min-h-11 flex-1 rounded-xl border border-slate-200 bg-white px-3 text-xs text-slate-800 focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary/20 disabled:opacity-50"
            />
            <button
              type="button"
              onClick={handleRegistrar}
              disabled={cargando || !desde || !hasta}
              className="inline-flex min-h-11 shrink-0 items-center justify-center gap-1.5 rounded-xl bg-sky-700 px-3.5 text-xs font-bold text-white hover:bg-sky-800 disabled:opacity-50"
              style={{ touchAction: 'manipulation' }}
            >
              <Plus size={14} aria-hidden="true" />
              Registrar vacaciones
            </button>
          </div>
        </div>
      )}
    </section>
  )
}
