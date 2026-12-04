const MOVEMENT_TYPES = new Set(['ingreso', 'egreso'])
const CURRENCIES = new Set(['USD', 'VES', 'EUR', 'USDT'])
const RATE_SOURCES = new Set(['BCV', 'EURO', 'USDT', 'MANUAL', 'FIJA'])
// Límites alineados con NUMERIC(18,6), NUMERIC(24,8) y el total NUMERIC(24,6).
// También mantienen los cálculos dentro de la precisión segura de Number.
const MAX_AMOUNT = 1_000_000_000
const MAX_RATE = 1_000_000
const MAX_RANGE_DAYS = 366

export const DEFAULT_CATEGORIES = [
  { nombre: 'Ventas', tipo: 'ingreso' },
  { nombre: 'Servicios', tipo: 'ingreso' },
  { nombre: 'Otros ingresos', tipo: 'ingreso' },
  { nombre: 'Nómina', tipo: 'egreso' },
  { nombre: 'Comisiones', tipo: 'egreso' },
  { nombre: 'Proveedores', tipo: 'egreso' },
  { nombre: 'Servicios públicos', tipo: 'egreso' },
  { nombre: 'Transporte', tipo: 'egreso' },
  { nombre: 'Operación y Local', tipo: 'egreso' },
  { nombre: 'Impuestos', tipo: 'egreso' },
  { nombre: 'Financieros', tipo: 'egreso' },
  { nombre: 'Retiros / Socios', tipo: 'egreso' },
  { nombre: 'Otros gastos', tipo: 'egreso' },
]

export const DEFAULT_SUBCATEGORIES = {
  transporte: ['Combustible', 'Reparaciones y Repuestos', 'Comisiones Choferes', 'Peajes y Viáticos', 'Fletes Externos'],
  proveedores: ['Compra de Acero / Material', 'Ferretería / Insumos', 'Flete de Compra'],
  'nómina': ['Sueldos y Salarios', 'Bonos / Incentivos', 'Adelantos / Préstamos', 'Vacaciones / Liquidaciones', 'Comida / Beneficios'],
  'operación y local': ['Alquiler', 'Mantenimiento de Galpón', 'Papelería y Oficina'],
  'servicios públicos': ['Electricidad', 'Agua', 'Internet / Telefonía'],
  impuestos: ['IVA / ISLR', 'Alcaldía / Patente', 'Contabilidad y Trámites'],
  financieros: ['Comisiones Bancarias', 'Comisiones P2P / Binance', 'Diferencial Cambiario'],
  'retiros / socios': ['Retiro de Socios', 'Préstamo a Socios'],
  'otros gastos': ['Gastos Varios'],
  ventas: ['Venta Contado', 'Cobro de Crédito', 'Venta de Chatarra / Sobrantes'],
  servicios: ['Fletes Cobrados', 'Corte / Doblado / Servicios'],
  'otros ingresos': ['Aporte de Socios', 'Reembolsos', 'Devoluciones'],
}

export function roundMoney(value) {
  return Math.round(Number(value) * 1_000_000) / 1_000_000
}

export function isValidIsoDate(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false
  const date = new Date(`${value}T12:00:00Z`)
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value
}

export function validateDateRange(desde, hasta) {
  if (!isValidIsoDate(desde) || !isValidIsoDate(hasta)) {
    throw new RangeError('Rango de fechas inválido')
  }
  const start = new Date(`${desde}T12:00:00Z`)
  const end = new Date(`${hasta}T12:00:00Z`)
  const days = Math.round((end - start) / 86400000)
  if (days < 0 || days > MAX_RANGE_DAYS) {
    throw new RangeError('El rango debe estar entre 0 y 366 días')
  }
  return { desde, hasta }
}

export function capitalizarTexto(str) {
  if (!str || typeof str !== 'string') return ''
  const trimmed = String(str).trim()
  if (!trimmed) return ''
  return trimmed.charAt(0).toUpperCase() + trimmed.slice(1)
}

export function capitalizarPalabras(str) {
  if (!str || typeof str !== 'string') return ''
  const EXCEPCIONES = new Set(['de', 'del', 'la', 'las', 'el', 'los', 'en', 'y', 'a', 'por', 'con'])
  return String(str)
    .trim()
    .split(/\s+/)
    .map((word, idx) => {
      if (!word) return ''
      if (word.length > 1 && word === word.toUpperCase()) return word
      const cleanWord = word.replace(/^[^\w]+|[^\w]+$/g, '')
      if (cleanWord.length > 1 && cleanWord === cleanWord.toUpperCase() && !/^\d+$/.test(cleanWord)) {
        return word
      }
      const lower = word.toLowerCase()
      if (idx > 0 && EXCEPCIONES.has(lower)) return lower
      return word.charAt(0).toUpperCase() + word.slice(1)
    })
    .join(' ')
}

export function normalizeMovement(input = {}) {
  const tipo = String(input.tipo || '').trim().toLowerCase()
  const moneda = String(input.moneda || '').trim().toUpperCase()
  const categoria = capitalizarPalabras(input.categoria)
  const subcategoriaRaw = input.subcategoria == null ? '' : String(input.subcategoria).trim()
  const subcategoria = subcategoriaRaw ? capitalizarPalabras(subcategoriaRaw) : null
  const concepto = capitalizarTexto(input.concepto)
  const monto = Number(input.monto)
  const tasaVes = moneda === 'VES' ? 1 : Number(input.tasaVes ?? input.tasa_ves)
  const tasaUsdInput = input.tasaUsdVes ?? input.tasa_usd_ves
  let tasaUsdVes = null
  if (moneda === 'USD') {
    tasaUsdVes = tasaVes
  } else if (moneda === 'USDT') {
    tasaUsdVes = tasaUsdInput != null && tasaUsdInput !== '' ? Number(tasaUsdInput) : null
  } else if (tasaUsdInput != null && tasaUsdInput !== '') {
    tasaUsdVes = Number(tasaUsdInput)
  }
  const fuenteTasa = moneda === 'VES' ? 'FIJA' : String(input.fuenteTasa ?? input.fuente_tasa ?? '').trim().toUpperCase()
  const fecha = String(input.fecha || '')
  const referencia = input.referencia == null ? null : String(input.referencia).trim()
  const observaciones = input.observaciones == null ? null : String(input.observaciones).trim()
  const metodoPago = (input.metodoPago ?? input.metodo_pago) == null ? null : String(input.metodoPago ?? input.metodo_pago).trim()
  const cuentaOrigen = (input.cuentaOrigen ?? input.cuenta_origen) == null ? null : String(input.cuentaOrigen ?? input.cuenta_origen).trim()
  const partesInput = Array.isArray(input.partes) ? input.partes : null
  const partes = partesInput == null ? null : normalizePartes(partesInput, monto)
  const idempotencyKey = String(input.idempotencyKey ?? input.idempotency_key ?? '').trim()

  if (!MOVEMENT_TYPES.has(tipo)) throw new RangeError('tipo debe ser ingreso o egreso')
  if (!CURRENCIES.has(moneda)) throw new RangeError('moneda financiera inválida')
  if (!categoria || categoria.length > 80) throw new RangeError('categoría obligatoria o demasiado larga')
  if (subcategoria && subcategoria.length > 80) throw new RangeError('subcategoría demasiado larga')
  // El motivo/concepto es obligatorio y debe ser descriptivo: sin él no se puede
  // saber al final de mes de dónde provienen los ingresos y los egresos.
  if (!concepto || concepto.length < 3 || concepto.length > 180) {
    throw new RangeError('concepto (motivo) obligatorio: mínimo 3 caracteres, máximo 180')
  }
  if (!isValidIsoDate(fecha)) throw new RangeError('fecha inválida')
  // Hoy en Caracas (como la base, migración 260): se puede registrar el pasado, nunca el futuro.
  if (fecha > new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Caracas', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date())) {
    throw new RangeError('la fecha no puede ser futura: el máximo es hoy')
  }
  if (!Number.isFinite(monto) || monto <= 0 || monto > MAX_AMOUNT) throw new RangeError('monto inválido')
  if (!Number.isFinite(tasaVes) || tasaVes <= 0 || tasaVes > MAX_RATE) throw new RangeError('tasa VES inválida')
  if (tasaUsdVes != null && (!Number.isFinite(tasaUsdVes) || tasaUsdVes <= 0 || tasaUsdVes > MAX_RATE)) {
    throw new RangeError('tasa USD→VES inválida')
  }
  if (!RATE_SOURCES.has(fuenteTasa)) throw new RangeError('fuente de tasa inválida')
  if (fuenteTasa === 'MANUAL' && !input.observacionTasa?.toString().trim()) {
    throw new RangeError('Una tasa manual requiere observación')
  }
  if (referencia && referencia.length > 160) throw new RangeError('referencia demasiado larga')
  if (observaciones && observaciones.length > 1000) throw new RangeError('observaciones demasiado largas')
  if (metodoPago && metodoPago.length > 60) throw new RangeError('método de pago demasiado largo')
  if (cuentaOrigen && cuentaOrigen.length > 80) throw new RangeError('cuenta de origen demasiado larga')
  if (!/^[A-Za-z0-9._:-]{16,128}$/.test(idempotencyKey)) {
    throw new RangeError('idempotencyKey inválida')
  }

  return {
    tipo,
    moneda,
    categoria,
    subcategoria,
    concepto,
    fecha,
    monto: roundMoney(monto),
    tasa_ves: roundMoney(tasaVes),
    tasa_usd_ves: tasaUsdVes == null ? null : roundMoney(tasaUsdVes),
    fuente_tasa: fuenteTasa,
    observacion_tasa: input.observacionTasa ? String(input.observacionTasa).trim().slice(0, 300) : null,
    referencia,
    observaciones,
    metodo_pago: metodoPago,
    cuenta_origen: cuentaOrigen ? capitalizarPalabras(cuentaOrigen) : null,
    partes,
    idempotency_key: idempotencyKey,
  }
}

/**
 * Valida y normaliza los tramos (partes) de un movimiento.
 * - Cada tramo debe tener monto > 0.
 * - La suma de los tramos debe coincidir con el monto total (tolerancia mínima).
 * - Se acepta una referencia opcional por tramo.
 * Devuelve null si no hay tramos.
 */
function normalizePartes(partes, montoTotal) {
  if (partes.length === 0) return null
  const total = Number(montoTotal)
  let suma = 0
  const out = partes.map(parte => {
    const monto = Number(parte?.monto)
    if (!Number.isFinite(monto) || monto <= 0 || monto > MAX_AMOUNT) {
      throw new RangeError('monto de tramo inválido')
    }
    suma += monto
    const ref = parte?.referencia == null ? null : String(parte.referencia).trim()
    if (ref && ref.length > 160) throw new RangeError('referencia de tramo demasiado larga')
    return {
      monto: roundMoney(monto),
      moneda: parte?.moneda ? String(parte.moneda).trim().toUpperCase() : null,
      referencia: ref,
      metodo_pago: parte?.metodoPago ? String(parte.metodoPago).trim() : null,
      cuenta_origen: parte?.cuentaOrigen ? String(parte.cuentaOrigen).trim() : null,
    }
  })
  // Tolerancia de 1 centavo por redondeo
  if (Math.abs(suma - total) > 0.01) {
    throw new RangeError('La suma de los tramos debe igualar el monto total')
  }
  return out
}

export function normalizeCategory(input = {}) {
  const nombre = String(input.nombre || '').trim()
  const tipo = String(input.tipo || 'ambos').trim().toLowerCase()
  if (!nombre || nombre.length > 80) throw new RangeError('nombre de categoría obligatorio o demasiado largo')
  if (!['ingreso', 'egreso', 'ambos'].includes(tipo)) throw new RangeError('tipo de categoría inválido')
  return { nombre, tipo }
}

export function normalizeReportQuery(url) {
  const desde = url.searchParams.get('desde')
  const hasta = url.searchParams.get('hasta')
  validateDateRange(desde, hasta)
  const tipo = url.searchParams.get('tipo') || null
  const moneda = url.searchParams.get('moneda')?.toUpperCase() || null
  const categoria = url.searchParams.get('categoria') || null
  const subcategoria = url.searchParams.get('subcategoria') || null
  const limit = clampInteger(url.searchParams.get('limit'), 50, 1, 100)
  const offset = clampInteger(url.searchParams.get('offset'), 0, 0, 100000)
  if (tipo && !MOVEMENT_TYPES.has(tipo)) throw new RangeError('tipo de filtro inválido')
  if (moneda && !CURRENCIES.has(moneda)) throw new RangeError('moneda de filtro inválida')
  if (categoria && categoria.length > 80) throw new RangeError('categoría de filtro inválida')
  if (subcategoria && subcategoria.length > 80) throw new RangeError('subcategoría de filtro inválida')
  return { desde, hasta, tipo, moneda, categoria, subcategoria, limit, offset }
}

function clampInteger(value, fallback, min, max) {
  if (value == null || value === '') return fallback
  const parsed = Number(value)
  if (!Number.isInteger(parsed) || parsed < min || parsed > max) throw new RangeError('paginación inválida')
  return parsed
}

export function summarizeRows(rows = []) {
  const summary = {
    ingresos_ves: 0,
    egresos_ves: 0,
    balance_ves: 0,
    ingresos_usd: 0,
    egresos_usd: 0,
    balance_usd: 0,
    ingresos_usd_puro: 0,
    egresos_usd_puro: 0,
    balance_usd_puro: 0,
    ingresos_usdt_puro: 0,
    egresos_usdt_puro: 0,
    balance_usdt_puro: 0,
    ingresos_ves_puro: 0,
    egresos_ves_puro: 0,
    balance_ves_puro: 0,
    movimientos: 0,
    movimientos_sin_usd: 0,
    categorias: [],
  }
  const categories = new Map()
  for (const row of rows) {
    const totalVes = Number(row.total_ves) || 0
    const totalUsd = Number(row.total_usd) || 0
    const totalUsdPuro = Number(row.total_usd_puro) || 0
    const totalUsdtPuro = Number(row.total_usdt_puro) || 0
    const totalVesPuro = Number(row.total_ves_puro) || 0
    const key = `${row.tipo}:${row.categoria}`
    const item = categories.get(key) || {
      tipo: row.tipo,
      categoria: row.categoria,
      total_ves: 0,
      total_usd: 0,
      total_usd_puro: 0,
      total_usdt_puro: 0,
      total_ves_puro: 0,
      movimientos: 0,
      _subMap: new Map(),
    }
    item.total_ves = roundMoney(item.total_ves + totalVes)
    item.total_usd = roundMoney(item.total_usd + totalUsd)
    item.total_usd_puro = roundMoney(item.total_usd_puro + totalUsdPuro)
    item.total_usdt_puro = roundMoney(item.total_usdt_puro + totalUsdtPuro)
    item.total_ves_puro = roundMoney(item.total_ves_puro + totalVesPuro)
    item.movimientos += Number(row.movimientos) || 0
    if (Object.prototype.hasOwnProperty.call(row, 'subcategoria')) {
      const subName = row.subcategoria || 'Sin subcategoría'
      const sub = item._subMap.get(subName) || {
        subcategoria: subName,
        total_ves: 0,
        total_usd: 0,
        total_usd_puro: 0,
        total_usdt_puro: 0,
        total_ves_puro: 0,
        movimientos: 0,
      }
      sub.total_ves = roundMoney(sub.total_ves + totalVes)
      sub.total_usd = roundMoney(sub.total_usd + totalUsd)
      sub.total_usd_puro = roundMoney(sub.total_usd_puro + totalUsdPuro)
      sub.total_usdt_puro = roundMoney(sub.total_usdt_puro + totalUsdtPuro)
      sub.total_ves_puro = roundMoney(sub.total_ves_puro + totalVesPuro)
      sub.movimientos += Number(row.movimientos) || 0
      item._subMap.set(subName, sub)
    }
    categories.set(key, item)
    summary.movimientos += Number(row.movimientos) || 0
    summary.movimientos_sin_usd += Number(row.movimientos_sin_usd) || 0
    if (row.tipo === 'ingreso') {
      summary.ingresos_ves = roundMoney(summary.ingresos_ves + totalVes)
      summary.ingresos_usd = roundMoney(summary.ingresos_usd + totalUsd)
      summary.ingresos_usd_puro = roundMoney(summary.ingresos_usd_puro + totalUsdPuro)
      summary.ingresos_usdt_puro = roundMoney(summary.ingresos_usdt_puro + totalUsdtPuro)
      summary.ingresos_ves_puro = roundMoney(summary.ingresos_ves_puro + totalVesPuro)
    }
    if (row.tipo === 'egreso') {
      summary.egresos_ves = roundMoney(summary.egresos_ves + totalVes)
      summary.egresos_usd = roundMoney(summary.egresos_usd + totalUsd)
      summary.egresos_usd_puro = roundMoney(summary.egresos_usd_puro + totalUsdPuro)
      summary.egresos_usdt_puro = roundMoney(summary.egresos_usdt_puro + totalUsdtPuro)
      summary.egresos_ves_puro = roundMoney(summary.egresos_ves_puro + totalVesPuro)
    }
  }
  summary.balance_ves = roundMoney(summary.ingresos_ves - summary.egresos_ves)
  summary.balance_usd = roundMoney(summary.ingresos_usd - summary.egresos_usd)
  summary.balance_usd_puro = roundMoney(summary.ingresos_usd_puro - summary.egresos_usd_puro)
  summary.balance_usdt_puro = roundMoney(summary.ingresos_usdt_puro - summary.egresos_usdt_puro)
  summary.balance_ves_puro = roundMoney(summary.ingresos_ves_puro - summary.egresos_ves_puro)
  summary.categorias = [...categories.values()]
    .map(({ _subMap, ...rest }) => ({
      ...rest,
      ...(_subMap.size > 0
        ? { subcategorias: [..._subMap.values()].sort((a, b) => b.total_usd - a.total_usd) }
        : {}),
    }))
    .sort((a, b) => b.total_usd - a.total_usd)
  return summary
}

export function movementResponse(row) {
  if (!row) return null
  return {
    id: row.id,
    numero: row.numero == null ? null : Number(row.numero),
    fecha: row.fecha,
    tipo: row.tipo,
    categoria: row.categoria,
    subcategoria: row.subcategoria ?? null,
    concepto: row.concepto,
    monto: Number(row.monto),
    moneda: row.moneda,
    tasa_ves: Number(row.tasa_ves),
    tasa_usd_ves: row.tasa_usd_ves == null ? null : Number(row.tasa_usd_ves),
    tasa_registrada_en: row.tasa_registrada_en ?? null,
    monto_ves: row.monto_ves == null ? null : Number(row.monto_ves),
    fuente_tasa: row.fuente_tasa,
    observacion_tasa: row.observacion_tasa,
    referencia: row.referencia,
    observaciones: row.observaciones,
    metodo_pago: row.metodo_pago ?? null,
    cuenta_origen: row.cuenta_origen ?? null,
    cuenta_custodia_id: row.cuenta_custodia_id ?? null,
    operacion_id: row.operacion_id ?? null,
    motivo_coincidencia: row.motivo_coincidencia ?? null,
    origen_operacion: row.origen_operacion ?? null,
    partes: row.partes ? (typeof row.partes === 'string' ? JSON.parse(row.partes) : row.partes) : null,
    estado: row.estado,
    creado_en: row.creado_en,
    anulado_en: row.anulado_en,
    motivo_anulacion: row.motivo_anulacion,
  }
}
