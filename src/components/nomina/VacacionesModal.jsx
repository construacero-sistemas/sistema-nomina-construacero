// src/components/nomina/VacacionesModal.jsx
// Modal dedicado para consultar, registrar y anular vacaciones sin pasar por Configurar.
import { useMemo, useState } from 'react'
import { Modal } from '../../../compat/components/ui/Modal.jsx'
import CustomSelect from '../../../compat/components/ui/CustomSelect.jsx'
import { capitalizarPalabras } from '../../utils/cuentasCustodiaUtils.js'
import VacacionesSection from './VacacionesSection.jsx'

export default function VacacionesModal({
  isOpen = true,
  empleadoInicial = null,
  empleados = [],
  fechaInicial = '',
  onClose,
}) {
  const [empleadoSeleccionado, setEmpleadoSeleccionado] = useState('')

  const empleadoId = empleadoInicial?.empleado_id || empleadoSeleccionado
  const nombreInicial = capitalizarPalabras(empleadoInicial?.empleado?.nombre || empleadoInicial?.nombre || '')

  const opcionesEmpleados = useMemo(() => {
    return (empleados || [])
      .filter(e => e && e.activo !== false && e.empleado_id)
      .map(e => ({
        value: e.empleado_id,
        label: capitalizarPalabras(e.empleado?.nombre || e.nombre) || 'Sin nombre',
      }))
      .sort((a, b) => a.label.localeCompare(b.label, 'es', { sensitivity: 'base' }))
  }, [empleados])

  if (!isOpen) return null

  return (
    <Modal
      isOpen
      onClose={onClose}
      title={empleadoInicial ? `Vacaciones: ${nombreInicial || 'empleado'}` : 'Vacaciones'}
      className="max-w-lg"
    >
      <div className="space-y-4">
        {!empleadoInicial && (
          <div className="space-y-1">
            <label className="text-xs font-bold text-slate-600">Trabajador</label>
            <CustomSelect
              value={empleadoSeleccionado}
              onChange={setEmpleadoSeleccionado}
              options={opcionesEmpleados}
              placeholder="Selecciona un trabajador"
            />
          </div>
        )}

        {empleadoId ? (
          <VacacionesSection key={empleadoId} empleadoId={empleadoId} fechaInicial={fechaInicial} sinMarco />
        ) : (
          <p className="rounded-xl border border-dashed border-slate-200 bg-slate-50 px-3.5 py-4 text-center text-xs text-slate-500">
            Elige un trabajador para ver, registrar o anular sus vacaciones.
          </p>
        )}

        <div className="flex justify-end border-t border-slate-100 pt-3">
          <button
            type="button"
            onClick={onClose}
            style={{ touchAction: 'manipulation' }}
            className="min-h-11 rounded-xl border border-slate-200 bg-white px-4 text-xs font-bold text-slate-700 hover:bg-slate-50"
          >
            Cerrar
          </button>
        </div>
      </div>
    </Modal>
  )
}
