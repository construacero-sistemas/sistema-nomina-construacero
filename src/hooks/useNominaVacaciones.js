// src/hooks/useNominaVacaciones.js
// Queries y mutations de vacaciones por empleado.
import { useCallback } from 'react'
import { useMutation } from '@tanstack/react-query'
import { useAccountQuery as useQuery, useAccountQueryClient as useQueryClient } from '../../compat/lib/accountQueries.js'
import useAuthStore from '../../compat/store/useAuthStore.js'
import { showToast } from '../../compat/components/ui/toastBus.js'
import { tieneCapacidad } from '../config/accesoModulos.js'
import {
  KEY_ASISTENCIA,
  KEY_LINEAS,
  KEY_MARCAJE,
  KEY_PERIODOS,
  apiGet,
  apiPost,
} from './nominaApi.js'

export const KEY_VACACIONES = ['nomina', 'vacaciones']

function invalidarRelacionados(qc) {
  qc.invalidateQueries({ queryKey: KEY_VACACIONES })
  qc.invalidateQueries({ queryKey: KEY_PERIODOS })
  qc.invalidateQueries({ queryKey: KEY_LINEAS })
  qc.invalidateQueries({ queryKey: KEY_ASISTENCIA })
  qc.invalidateQueries({ queryKey: KEY_MARCAJE })
  qc.invalidateQueries({ queryKey: ['nomina', 'hoja'] })
}

export function useVacaciones({ desde, hasta, empleadoId } = {}) {
  const perfil = useAuthStore(useCallback(s => s.perfil, []))
  const puede = tieneCapacidad(perfil, 'verNomina')
  return useQuery({
    queryKey: [...KEY_VACACIONES, desde, hasta, empleadoId ?? null],
    queryFn: () => {
      const p = new URLSearchParams()
      if (desde) p.set('desde', desde)
      if (hasta) p.set('hasta', hasta)
      if (empleadoId) p.set('empleadoId', empleadoId)
      return apiGet(`/api/nomina/vacaciones?${p}`)
    },
    enabled: !!perfil && puede && !!desde && !!hasta,
    staleTime: 1000 * 60 * 5,
  })
}

export function useCrearVacaciones() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: campos => apiPost('/api/nomina/vacaciones/crear', campos),
    onSuccess: () => {
      showToast.success('Vacaciones registradas')
      invalidarRelacionados(qc)
    },
    onError: e => showToast.error(e.message || 'No se pudieron registrar las vacaciones'),
  })
}

export function useAnularVacaciones() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: ({ id }) => apiPost('/api/nomina/vacaciones/anular', { id }),
    onSuccess: () => {
      showToast.success('Vacaciones anuladas')
      invalidarRelacionados(qc)
    },
    onError: e => showToast.error(e.message || 'No se pudieron anular las vacaciones'),
  })
}
