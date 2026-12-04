// src/components/finanzas/MovimientoForm.jsx
// Formulario moderno, intuitivo y simplificado para registro de movimientos financieros
import { useMemo, useState } from 'react'
import {
  ArrowDownRight,
  ArrowUpRight,
  ChevronDown,
  DollarSign,
  FolderPlus,
  Loader2,
} from 'lucide-react'
import { useCrearCategoria, useCrearMovimiento, useCrearSubcategoria, useRestaurarCategoria } from '../../hooks/useFinanzas.js'
import MovimientoResumen from './MovimientoResumen.jsx'
import MovimientoPartes from './MovimientoPartes.jsx'
import MovimientoConversion from './MovimientoConversion.jsx'
import { CrearCategoriaPanel, Field } from './CategoriaAcciones.jsx'
import useAccionesCategoria from './useAccionesCategoria.jsx'
import CustomSelect from '../../../compat/components/ui/CustomSelect.jsx'
import DatePicker from '../../../compat/components/ui/DatePicker.jsx'
import { Modal } from '../../../compat/components/ui/Modal.jsx'
import useTasaCambioNomina from '../../hooks/useTasaCambioNomina.js'
import { FORMAS_PAGO_FINANZAS_OPCIONES } from '../../constants/formasPago.js'
import { formatNumber, normalizarMontoInput } from './formatos.js'
import { isoToday as today } from './fechasRapidas.js'
import { getCuentasCompatibles } from './cuentasCompatibles.js'
import { capitalizarPalabras, capitalizarTexto } from '../../utils/cuentasCustodiaUtils.js'

const inputClass = 'w-full h-11 rounded-xl border border-slate-200 bg-slate-50 px-3 text-sm text-slate-800 placeholder-slate-400 focus:outline-none focus:ring-2 focus:ring-primary/20 focus:border-primary disabled:opacity-50 transition-all'

// Flag temporal para ocultar el editor de "pago en varias partes" (por ahora).
// Mientras esté en false no se renderiza; al volver a true se rehabilita.
const MOSTRAR_PARTES = false

export default function MovimientoForm({ categorias = [], cuentas = [], onClose, inicial = {} }) {
  const crear = useCrearMovimiento()
  const crearCategoria = useCrearCategoria()
  const crearSubcategoria = useCrearSubcategoria()
  const restaurarCategoria = useRestaurarCategoria()
  const { usd, eur, usdt } = useTasaCambioNomina()

  const [tipo, setTipo] = useState(inicial.tipo || 'egreso')
  const [fecha, setFecha] = useState(today)
  const [metodoPago, setMetodoPago] = useState(inicial.metodoPago || 'Efectivo $')
  const [cuentaOrigen, setCuentaOrigen] = useState(() => {
    // Atajo «Añadir saldo»: la cuenta de la tarjeta viene fijada de origen.
    if (inicial.cuentaCustodiaId && cuentas.some(c => c.id === inicial.cuentaCustodiaId)) return inicial.cuentaCustodiaId
    const iniciales = getCuentasCompatibles(inicial.metodoPago || 'Efectivo $', cuentas)
    return iniciales.length === 1 ? iniciales[0].id : ''
  })
  const [categoria, setCategoria] = useState('')
  const [subcategoria, setSubcategoria] = useState('')
  const [creandoSubcategoria, setCreandoSubcategoria] = useState(false)
  const [nuevaSubcategoria, setNuevaSubcategoria] = useState('')
  const [subcategoriasExtra, setSubcategoriasExtra] = useState([])
  const [concepto, setConcepto] = useState(inicial.concepto || '')
  const [monto, setMonto] = useState('')
  const [partes, setPartes] = useState([])

  // Selector y ajuste de tasa integrado (oculto por defecto)
  const [mostrarOpcionesTasa, setMostrarOpcionesTasa] = useState(false)
  const [modoTasa, setModoTasa] = useState(inicial.metodoPago === 'USDT' ? 'usdt' : 'bcv')
  const [tasaManual, setTasaManual] = useState('')
  const [observacionTasa, setObservacionTasa] = useState('')

  const [referencia, setReferencia] = useState('')
  const [motivoCoincidencia, setMotivoCoincidencia] = useState('')
  const [solicitaMotivoCoincidencia, setSolicitaMotivoCoincidencia] = useState(false)

  // Creación de categorías personalizadas (inline, sin salir del formulario)
  const [creandoCategoria, setCreandoCategoria] = useState(false)
  const [nuevaCategoria, setNuevaCategoria] = useState('')
  // Categorías creadas en esta sesión para que el label se resuelva al instante.
  const [categoriasExtra, setCategoriasExtra] = useState([])
  // Renombrar / eliminar categorías desde el propio selector (con diálogos).
  const { rowActions: accionesCategoria, dialogos: dialogosCategoria } = useAccionesCategoria({
    categorias, categoriasExtra, categoria, setCategoria, setCategoriasExtra,
  })

  const [error, setError] = useState('')
  const [operationId] = useState(() => crypto.randomUUID())

  const crearCategoriaPending = crearCategoria.isPending

  const disabled = crear.isPending

  // Derivar la moneda y cartera directamente del método/cuenta seleccionado
  const opcionSeleccionada = useMemo(() => {
    return FORMAS_PAGO_FINANZAS_OPCIONES.find(op => op.value === metodoPago) || FORMAS_PAGO_FINANZAS_OPCIONES[0]
  }, [metodoPago])

  const moneda = opcionSeleccionada.moneda || 'USD'
  const esVes = moneda === 'VES'

  // Los canales digitales VES se agrupan bajo un método y se distinguen por cuenta.
  const opcionesMetodo = FORMAS_PAGO_FINANZAS_OPCIONES

  // Cuentas de custodia compatibles con el método seleccionado (USDT/Binance, Zelle, Efectivo, Bancos)
  const cuentasCompatibles = useMemo(() => {
    return getCuentasCompatibles(metodoPago, cuentas)
  }, [metodoPago, cuentas])

  // Opciones de cuenta/banco según el método (SOLO cuentas reales registradas)
  const opcionesCuenta = useMemo(() => {
    return cuentasCompatibles.map(c => ({
      value: c.id,
      label: c.nombre ? (c.banco && !c.nombre.toLowerCase().includes(c.banco.toLowerCase()) ? `${c.nombre} · ${c.banco}` : c.nombre) : (c.banco || 'Cuenta sin nombre'),
      sub: c.saldoConfirmado ? `Saldo: ${formatNumber(c.saldo)} ${c.moneda}` : 'Saldo pendiente de confirmar',
      saldo: c.saldo,
    }))
  }, [cuentasCompatibles])

  const esEfectivo = metodoPago === 'Efectivo $' || metodoPago === 'Efectivo Bs'

  // Nombre legible de la cuenta seleccionada (para el resumen y el payload)
  const cuentaOrigenNombre = opcionesCuenta.find(o => o.value === cuentaOrigen)?.label || ''

  function handleCambiarMetodo(nuevoMetodo) {
    setMetodoPago(nuevoMetodo)
    if (nuevoMetodo === 'USDT') {
      setModoTasa('usdt')
    } else if (modoTasa === 'usdt') {
      setModoTasa('bcv')
    }
    // Default inteligente: si el método no usa referencia, la limpiamos.
    const nuevaOpcion = FORMAS_PAGO_FINANZAS_OPCIONES.find(op => op.value === nuevoMetodo)
    if (nuevaOpcion && !nuevaOpcion.requiereReferencia) setReferencia('')

    // Auto-selección inteligente si solo hay una cuenta compatible registrada (ej. Binance Pay en USDT)
    const compatibles = getCuentasCompatibles(nuevoMetodo, cuentas)
    if (compatibles.length === 1) {
      setCuentaOrigen(compatibles[0].id)
    } else if (!compatibles.some(c => c.id === cuentaOrigen)) {
      setCuentaOrigen('')
    }
  }

  // Al cambiar Ingreso/Egreso, limpia una categoría que no sea compatible.
  function seleccionarTipo(nuevo) {
    setTipo(nuevo)
    const compatible = categorias.some(c => (c.tipo === 'ambos' || c.tipo === nuevo) && c.nombre === categoria)
    if (!compatible) {
      setCategoria('')
      setSubcategoria('')
    }
  }

  function handleCambiarCategoria(value) {
    if (value === '__crear__') {
      setCreandoCategoria(true)
      return
    }
    setCategoria(value)
    setSubcategoria('')
    setCreandoSubcategoria(false)
    setNuevaSubcategoria('')
  }

  const categoriaObj = useMemo(
    () => categorias.find(c => c.nombre === categoria) || null,
    [categorias, categoria],
  )

  const opcionesSubcategoria = useMemo(() => {
    if (!categoria) return []
    const base = (categoriaObj?.subcategorias || []).map(s => ({ value: s.nombre, label: s.nombre }))
    const extras = subcategoriasExtra
      .filter(s => s.categoria === categoria && !base.some(b => b.value.toLowerCase() === s.nombre.toLowerCase()))
      .map(s => ({ value: s.nombre, label: s.nombre }))
    return [...base, ...extras, { value: '__crear_sub__', label: '+ Crear nueva subcategoría' }]
  }, [categoria, categoriaObj, subcategoriasExtra])

  const tieneSubcategorias = useMemo(
    () => opcionesSubcategoria.some(o => o.value !== '__crear_sub__'),
    [opcionesSubcategoria],
  )

  function handleCambiarSubcategoria(value) {
    if (value === '__crear_sub__') {
      setCreandoSubcategoria(true)
      return
    }
    setSubcategoria(value)
  }

  async function guardarNuevaSubcategoria() {
    const nombre = nuevaSubcategoria.trim()
    if (nombre.length < 2) {
      setError('Escribe el nombre de la nueva subcategoría.')
      return
    }
    try {
      const res = await crearSubcategoria.mutateAsync({ categoriaNombre: categoria, nombre })
      const nombreFinal = res?.subcategoria?.nombre || capitalizarPalabras(nombre)
      setSubcategoria(nombreFinal)
      setSubcategoriasExtra(prev => prev.some(s => s.categoria === categoria && s.nombre === nombreFinal) ? prev : [...prev, { categoria, nombre: nombreFinal }])
      setCreandoSubcategoria(false)
      setNuevaSubcategoria('')
      setError('')
    } catch (subErr) {
      setError(subErr.message || 'No se pudo crear la subcategoría.')
    }
  }

  async function guardarNuevaCategoria() {
    const nombre = nuevaCategoria.trim()
    if (nombre.length < 2) {
      setError('Escribe el nombre de la nueva categoría.')
      return
    }
    try {
      const res = await crearCategoria.mutateAsync({ nombre, tipo })
      const nombreFinal = res?.categoria?.nombre || nombre
      setCategoria(nombreFinal)
      setCategoriasExtra(prev => prev.some(c => c.nombre === nombreFinal) ? prev : [...prev, { nombre: nombreFinal, tipo }])
      setCreandoCategoria(false)
      setNuevaCategoria('')
      setError('')
    } catch (catError) {
      setError(catError.message || 'No se pudo crear la categoría.')
    }
  }

  // Filtrar categorías compatibles según el tipo (ingreso/egreso)
  const categoriasCompatibles = useMemo(() => {
    return categorias.filter(item => item.tipo === 'ambos' || item.tipo === tipo)
  }, [categorias, tipo])

  // Opciones de la lista de categorías, incluyendo las creadas en esta sesión
  // y la entrada para crear una nueva.
  const opcionesCategoria = useMemo(() => {
    // Las predeterminadas (id null) no se pueden eliminar: sin botón de papelera.
    const base = categoriasCompatibles.map(item => ({ value: item.nombre, label: item.nombre, noAction: !item.id }))
    // Extras de la sesión aún no reflejadas en el servidor (evita claves duplicadas).
    const extras = categoriasExtra
      .filter(c => (c.tipo === 'ambos' || c.tipo === tipo) && !categoriasCompatibles.some(b => b.nombre === c.nombre))
      .map(item => ({ value: item.nombre, label: item.nombre }))
    return [...base, ...extras, { value: '__crear__', label: '+ Crear nueva categoría', noAction: true }]
  }, [categoriasCompatibles, categoriasExtra, tipo])

  // Tasa efectiva aplicada según el modo seleccionado
  const tasaEfectiva = useMemo(() => {
    if (modoTasa === 'manual') {
      const m = Number(tasaManual)
      return m > 0 ? m : 0
    }
    if (modoTasa === 'usdt') return usdt > 0 ? usdt : 0
    if (modoTasa === 'eur') return eur > 0 ? eur : 0
    return usd > 0 ? usd : 0
  }, [modoTasa, tasaManual, usd, usdt, eur])

  const montoNum = Number(monto) || 0
  // Ayuda visual: el servidor y la base imponen la regla de saldo.
  const carteraEgreso = tipo === 'egreso' && Array.isArray(cuentas) ? cuentas.find(c => c.id === cuentaOrigen) : null
  const saldoCartera = carteraEgreso?.saldoConfirmado && Number.isFinite(carteraEgreso.saldo) ? carteraEgreso.saldo : null
  const excedeSaldo = saldoCartera != null && montoNum > 0 && Math.round(montoNum * 1e6) > Math.round(saldoCartera * 1e6)

  // Cálculo de equivalencias en tiempo real
  const equivalenteVes = useMemo(() => {
    if (montoNum <= 0) return null
    if (esVes) return montoNum
    return montoNum * tasaEfectiva
  }, [montoNum, esVes, tasaEfectiva])

  const equivalenteUsd = useMemo(() => {
    if (montoNum <= 0 || tasaEfectiva <= 0) return null
    if (moneda === 'USD') return montoNum
    if (moneda === 'USDT') return usd > 0 ? montoNum * tasaEfectiva / usd : null
    return montoNum / tasaEfectiva
  }, [montoNum, moneda, tasaEfectiva, usd])

  function validate() {
    if (!fecha || !/^\d{4}-\d{2}-\d{2}$/.test(fecha)) return 'Selecciona una fecha válida.'
    if (fecha > today()) return 'La fecha no puede ser futura: el máximo es hoy.'
    if (!categoria) return 'Selecciona una categoría.'
    if (tieneSubcategorias && !subcategoria) return 'Selecciona una subcategoría.'
    // El motivo es la trazabilidad del movimiento: sin él no se puede saber
    // al final de mes de dónde vienen los ingresos y los egresos.
    if (concepto.trim().length < 3) return 'Escribe el motivo del movimiento (mínimo 3 caracteres).'
    if (!(montoNum > 0)) return 'El monto debe ser mayor que cero.'
    if (!(tasaEfectiva > 0)) return 'No se pudo determinar la tasa de cambio.'
    if (modoTasa === 'manual' && !(Number(tasaManual) > 0)) {
      return 'Ingresa un valor válido para la tasa manual.'
    }
    if (moneda === 'USDT' && !(usd > 0)) return 'Confirma también la tasa USD/VES para valorar el movimiento en USDT.'
    {
      if (opcionesCuenta.length === 0) return `No tienes cuentas registradas para ${metodoPago}. Regístrala en Cuentas y Custodia.`
      if (!cuentaOrigen.trim()) return tipo === 'ingreso' ? 'Selecciona la cuenta de destino.' : 'Selecciona la cuenta de origen.'
      // Invariante anti-huérfanos: todo movimiento nace enlazado a su cuenta de
      // custodia. Un envío sin id válido crearía una partida sin destino y
      // reactivaría el banner de conciliación pendiente para todo el libro.
      if (!cuentas.some(c => c.id === cuentaOrigen)) return 'La cuenta seleccionada ya no existe. Vuelve a elegirla.'
    }
    if (excedeSaldo) return `El egreso supera el saldo disponible (${formatNumber(saldoCartera)} ${carteraEgreso.moneda}).`
    if (motivoCoincidencia.length > 0 && motivoCoincidencia.trim().length < 8) return 'Explica la coincidencia con al menos 8 caracteres.'
    if (motivoCoincidencia.trim().length > 300) return 'La justificación no puede superar 300 caracteres.'
    if (partes.length > 0) {
      const sumaPartes = partes.reduce((acc, p) => acc + (Number(p.monto) || 0), 0)
      if (Math.abs(sumaPartes - montoNum) > 0.01) return 'La suma de las partes debe igualar el monto total.'
    }
    return ''
  }

  async function submit(event) {
    event.preventDefault()
    const validationError = validate()
    setError(validationError)
    if (validationError) return

    const refFinal = referencia.trim()
      ? `${metodoPago} · ${referencia.trim()}`
      : metodoPago

    const fuenteTasaFinal = modoTasa === 'manual'
      ? 'MANUAL'
      : (modoTasa === 'usdt' ? 'USDT' : 'BCV')

    const cuentaSeleccionada = Array.isArray(cuentas) ? cuentas.find(c => c.id === cuentaOrigen) : null
    const cuentaOrigenFinal = cuentaSeleccionada ? cuentaSeleccionada.nombre : (cuentaOrigenNombre || cuentaOrigen || null)

    try {
      await crear.mutateAsync({
        idempotencyKey: operationId,
        fecha,
        tipo,
        categoria: capitalizarTexto(categoria.trim()),
        subcategoria: subcategoria ? capitalizarPalabras(subcategoria.trim()) : null,
        concepto: capitalizarTexto(concepto.trim()),
        monto: montoNum,
        moneda,
        tasaVes: esVes ? 1 : tasaEfectiva,
        tasaUsdVes: moneda === 'USDT' ? usd : tasaEfectiva,
        fuenteTasa: esVes ? 'BCV' : fuenteTasaFinal,
        observacionTasa: modoTasa === 'manual'
          ? (observacionTasa.trim() || `Tasa manual fijada en ${tasaEfectiva.toFixed(2)} Bs/$`)
          : `Tasa ${fuenteTasaFinal} registrada (${tasaEfectiva.toFixed(2)} Bs/$)`,
        referencia: refFinal,
        observaciones: null,
        ...(motivoCoincidencia.trim() ? { motivoCoincidencia: motivoCoincidencia.trim() } : {}),
        metodoPago,
        cuentaOrigen: cuentaOrigenFinal ? capitalizarPalabras(cuentaOrigenFinal) : null,
        cuentaCustodiaId: cuentaSeleccionada?.id || null,
        partes: partes.length > 0 ? partes.map(p => ({
          monto: Number(p.monto),
          moneda,
          referencia: p.referencia?.trim() || null,
          metodoPago,
          cuentaOrigen: cuentaOrigenFinal,
          cuentaCustodiaId: cuentaSeleccionada?.id || null,
        })) : null,
      })
      onClose()
    } catch (submitError) {
      if (submitError.code === 'FINANCIAL_DUPLICATE_SIMILAR') {
        setMotivoCoincidencia('')
        setSolicitaMotivoCoincidencia(true)
      }
      setError(submitError.message || 'No se pudo registrar el movimiento.')
    }
  }

  return (
    <Modal
      isOpen busy={disabled} dirty={Boolean(concepto || monto || referencia)}
      onClose={() => { if (!disabled) onClose() }}
      title="Nuevo movimiento financiero"
      className="sm:max-w-xl"
    >
      <form onSubmit={submit} className="space-y-4" aria-busy={disabled}>
        {error && (
          <div className={`rounded-xl border p-3 text-xs font-bold ${solicitaMotivoCoincidencia ? 'border-amber-300 bg-amber-50 text-amber-900' : 'border-rose-200 bg-rose-50 text-rose-700'}`} role="alert">
            {error}
          </div>
        )}
        {solicitaMotivoCoincidencia && <Field label="Justificación de coincidencia (obligatoria, se guardará en el movimiento)">
          <input value={motivoCoincidencia} onChange={event => setMotivoCoincidencia(event.target.value)} maxLength={300} minLength={8} required disabled={disabled} className={inputClass} placeholder="Explica por qué es una operación distinta" />
        </Field>}

        {/* 1. Selector de Tipo (Ingreso / Egreso) */}
        <div className="grid grid-cols-2 gap-2 p-1.5 bg-slate-100/90 rounded-2xl">
          <button type="button" onClick={() => seleccionarTipo('ingreso')} disabled={disabled} className={`flex flex-col items-center justify-center gap-0.5 min-h-12 rounded-xl text-xs font-black transition-all cursor-pointer px-1 ${tipo === 'ingreso' ? 'bg-emerald-600 text-white shadow-md' : 'text-slate-600 hover:text-slate-900'}`}>
            <span className="flex items-center gap-1.5 whitespace-nowrap"><ArrowDownRight size={16} className="shrink-0" />Ingreso</span>
            <span className={`text-[10px] font-semibold leading-tight ${tipo === 'ingreso' ? 'text-emerald-100' : 'text-slate-400'}`}>Entrada</span>
          </button>
          <button type="button" onClick={() => seleccionarTipo('egreso')} disabled={disabled} className={`flex flex-col items-center justify-center gap-0.5 min-h-12 rounded-xl text-xs font-black transition-all cursor-pointer px-1 ${tipo === 'egreso' ? 'bg-rose-600 text-white shadow-md' : 'text-slate-600 hover:text-slate-900'}`}>
            <span className="flex items-center gap-1.5 whitespace-nowrap"><ArrowUpRight size={16} className="shrink-0" />Egreso</span>
            <span className={`text-[10px] font-semibold leading-tight ${tipo === 'egreso' ? 'text-rose-100' : 'text-slate-400'}`}>Salida / Gasto</span>
          </button>
        </div>

        {/* 2. Bloque Principal: Monto + Cuenta + Conversión y Tasa (Ocultable por defecto) */}
        <div className={`p-4 rounded-2xl border transition-all ${
          esVes ? 'bg-blue-50/40 border-blue-200/80' : 'bg-emerald-50/40 border-emerald-200/80'
        } space-y-3`}>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 items-end">
            {/* Monto Hero */}
            <div className="space-y-1">
              <label className="block text-xs font-bold text-slate-700">
                Monto *
              </label>
              <div className="relative">
                <input
                  type="text"
                  inputMode="decimal"
                  value={monto}
                  onChange={e => {
                    const normalizado = normalizarMontoInput(e.target.value)
                    if (normalizado !== null) {
                      setMonto(normalizado)
                      if (error) setError('')
                    }
                  }}
                  className="w-full h-11 pl-3.5 pr-14 rounded-xl border border-slate-200 bg-white text-lg font-black text-slate-900 focus:outline-none focus:ring-2 focus:ring-primary/20 focus:border-primary disabled:opacity-50"
                  placeholder="0.00"
                  disabled={disabled}
                  required
                />
                <span className="absolute right-3 top-1/2 -translate-y-1/2 text-xs font-black text-slate-400">
                  {moneda}
                </span>
              </div>
            </div>

            {/* Cuenta / Método */}
            <div className="space-y-1">
              <div className="flex items-center justify-between">
                <label className="block text-xs font-bold text-slate-700">
                  Cuenta / Medio de pago *
                </label>
                <span className={`px-2 py-0.5 rounded-md text-[10px] font-black ${
                  esVes ? 'bg-blue-100 text-blue-800' : 'bg-emerald-100 text-emerald-800'
                }`}>
                  {esVes ? 'Cartera Bs' : 'Cartera USD'}
                </span>
              </div>
              <CustomSelect
                value={metodoPago}
                onChange={handleCambiarMetodo}
                options={opcionesMetodo}
                disabled={disabled}
                showSubInTrigger={false}
              />
            </div>
          </div>

          {/* Fila de Conversión y Tasa (Ocultable por defecto) */}
          <MovimientoConversion
            esVes={esVes}
            equivalenteUsd={equivalenteUsd}
            equivalenteVes={equivalenteVes}
            tasaEfectiva={tasaEfectiva}
            modoTasa={modoTasa}
            usarBcv={() => setModoTasa('bcv')}
            usarUsdt={() => setModoTasa('usdt')}
            usarManual={() => setModoTasa('manual')}
            mostrarOpcionesTasa={mostrarOpcionesTasa}
            abrirSelector={() => setMostrarOpcionesTasa(true)}
            cerrarSelector={() => setMostrarOpcionesTasa(false)}
            tasaManual={tasaManual}
            setTasaManual={setTasaManual}
            observacionTasa={observacionTasa}
            setObservacionTasa={setObservacionTasa}
            usd={usd}
            usdt={usdt}
            disabled={disabled}
          />
        </div>

        {/* 2b. Cuenta de custodia asociada. Se oculta solo con exactamente una
            cuenta compatible (asignación automática); con varias cajas del mismo
            método el selector SIEMPRE aparece para poder elegir (4.7). */}
        {(!esEfectivo || opcionesCuenta.length > 1) && (
          <div className="space-y-1">
            <label className="block text-xs font-bold text-slate-700">
              {tipo === 'ingreso' ? 'Cuenta / Billetera de destino *' : 'Cuenta / Billetera de origen *'}
            </label>
            {opcionesCuenta.length > 0 ? (
              <CustomSelect value={cuentaOrigen} onChange={setCuentaOrigen} options={opcionesCuenta} placeholder={tipo === 'ingreso' ? '¿A qué cuenta ingresa?' : '¿Desde qué cuenta?'} disabled={disabled} showSubInTrigger={false} />
            ) : (
              <div className="p-3 rounded-xl border border-amber-200 bg-amber-50 text-xs font-semibold text-amber-800">
                No tienes ninguna cuenta registrada para <strong>{metodoPago}</strong>. Regístrala en Cuentas y Custodia.
              </div>
            )}
          </div>
        )}

        {/* 2c. Pago en varias partes (cuántos egresos) — oculto por ahora */}
        {MOSTRAR_PARTES && (
          <MovimientoPartes
            montoTotal={montoNum}
            partes={partes}
            onChange={setPartes}
            disabled={disabled}
            moneda={moneda}
          />
        )}

        {/* 3. Fecha y Categoría */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <Field label="Fecha del movimiento *">
            <DatePicker value={fecha} onChange={setFecha} disabled={disabled} max={today()} />
          </Field>

          <Field label="Categoría *">
            <CustomSelect
              value={categoria}
              onChange={handleCambiarCategoria}
              options={opcionesCategoria}
              placeholder="Selecciona una categoría..."
              disabled={disabled}
              rowActions={accionesCategoria}
            />
          </Field>
        </div>

        {/* Crear categoría personalizada (inline, sin cerrar el formulario) */}
        {creandoCategoria && (
          <CrearCategoriaPanel
            tipo={tipo}
            nombre={nuevaCategoria}
            onNombre={setNuevaCategoria}
            onGuardar={guardarNuevaCategoria}
            onCancelar={() => { setCreandoCategoria(false); setNuevaCategoria('') }}
            pending={crearCategoriaPending}
          />
        )}

        {/* 3b. Subcategoría (dependiente de la categoría seleccionada) */}
        {categoria && (
          <Field label={tieneSubcategorias ? 'Subcategoría *' : 'Subcategoría (opcional)'}>
            <CustomSelect
              value={subcategoria}
              onChange={handleCambiarSubcategoria}
              options={opcionesSubcategoria}
              placeholder={tieneSubcategorias ? 'Selecciona una subcategoría...' : 'Sin subcategorías (puedes crear una)'}
              disabled={disabled}
            />
          </Field>
        )}

        {creandoSubcategoria && categoria && (
          <div className="p-3 rounded-2xl border border-primary/20 bg-primary/5 space-y-2">
            <p className="text-xs font-black text-primary">Nueva subcategoría en {categoria}</p>
            <div className="flex flex-col sm:flex-row gap-2">
              <input
                value={nuevaSubcategoria}
                onChange={e => setNuevaSubcategoria(e.target.value)}
                maxLength={80}
                placeholder="Ej: Combustible, Reparaciones..."
                className={inputClass}
                disabled={crearSubcategoria.isPending}
              />
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={guardarNuevaSubcategoria}
                  disabled={crearSubcategoria.isPending || nuevaSubcategoria.trim().length < 2}
                  className="h-11 px-4 rounded-xl bg-primary text-xs font-black text-white disabled:opacity-50 cursor-pointer whitespace-nowrap"
                >
                  {crearSubcategoria.isPending ? 'Guardando...' : 'Guardar'}
                </button>
                <button
                  type="button"
                  onClick={() => { setCreandoSubcategoria(false); setNuevaSubcategoria('') }}
                  disabled={crearSubcategoria.isPending}
                  className="h-11 px-3 rounded-xl border border-slate-200 bg-white text-xs font-bold text-slate-600 cursor-pointer"
                >
                  Cancelar
                </button>
              </div>
            </div>
          </div>
        )}

        {/* 4. Concepto a Ancho Completo */}
        <Field label="Motivo del movimiento (obligatorio) *">
          <input
            value={concepto}
            onChange={e => setConcepto(e.target.value)}
            onBlur={() => setConcepto(prev => capitalizarTexto(prev))}
            maxLength={180}
            minLength={3}
            className={inputClass}
            placeholder="Ej: Pago de flete, compra de materiales, cobro de cliente..."
            disabled={disabled}
            required
            aria-label="Motivo del movimiento"
            title="Describe de dónde proviene el ingreso o a qué corresponde el egreso"
          />
        </Field>

        {/* 5. Referencia (solo si el método la usa) — visible, y Nota opcional colapsable */}
        {opcionSeleccionada.requiereReferencia && (
          <Field label="N° de Comprobante / Referencia (Opcional)">
            <input
              value={referencia}
              onChange={e => setReferencia(e.target.value)}
              maxLength={160}
              className={inputClass}
              placeholder="Ej: Transf. #987654, Fact. 001, Ref. Zelle"
              disabled={disabled}
            />
          </Field>
        )}

        {/* 6. Resumen previo a guardar (vivo) */}
        <MovimientoResumen
          tipo={tipo}
          moneda={moneda}
          montoNum={montoNum}
          esVes={esVes}
          equivalenteUsd={equivalenteUsd}
          equivalenteVes={equivalenteVes}
          tasaEfectiva={tasaEfectiva}
          modoTasa={modoTasa}
          categoria={categoria}
          metodoLabel={opcionSeleccionada.selectedLabel || metodoPago}
          concepto={concepto}
          referencia={referencia}
          cuentaOrigen={cuentaOrigenNombre || null}
          numPartes={partes.length}
        />

        {saldoCartera != null && (
          <p data-testid="saldo-cartera" className={`text-xs font-semibold ${excedeSaldo ? 'text-rose-700' : 'text-slate-500'}`}>
            Saldo disponible en {carteraEgreso.nombre}: {formatNumber(saldoCartera)} {carteraEgreso.moneda}
            {excedeSaldo ? ' — el monto lo supera.' : ''}
          </p>
        )}

        {/* 7. Botones de acción */}
        <div className="flex flex-col-reverse sm:flex-row sm:justify-end gap-2.5 pt-3 border-t border-slate-100">
          <button
            type="button"
            onClick={() => { if (!disabled) onClose() }}
            disabled={disabled}
            className="h-11 px-4 rounded-xl border border-slate-200 text-xs font-bold text-slate-600 hover:bg-slate-50 transition-colors cursor-pointer"
          >
            Cancelar
          </button>
          <button
            type="submit"
            disabled={disabled || excedeSaldo}
            className="h-11 px-5 rounded-xl bg-primary text-xs font-black text-white hover:bg-primary-hover disabled:opacity-50 active:scale-95 transition-all shadow-md inline-flex items-center justify-center gap-2 cursor-pointer"
            style={{ touchAction: 'manipulation' }}
          >
            {disabled ? (
              <>
                <Loader2 size={14} className="animate-spin" />
                Guardando...
              </>
            ) : (
              'Guardar movimiento'
            )}
          </button>
        </div>
      </form>

      {dialogosCategoria}
    </Modal>
  )
}
