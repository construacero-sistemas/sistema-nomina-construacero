// src/services/pdf/nominaResumenPDF.impl.js
// Planilla semanal horizontal (Carta landscape): replica las columnas completas
// de la Hoja semanal (sueldo semanal, bono semanal, extras, descansos, descuentos y neto USD/Bs).
import { jsPDF } from 'jspdf'
import { cargarLogo } from '../../../compat/services/pdf/pdfLogo.js'
import { WATERMARK_LOGO } from '../../../compat/services/pdf/watermarkBase64.js'
import { armarHojaSemanal, semanasDelPeriodo } from '../../../server/lib/nominaHoja.js'
import { reglasLeyDeConfig } from '../../../server/lib/nominaReglasLey.js'
import { formatHora12 } from '../../utils/timeUtils.js'
import {
  MARGIN, C_DARK, C_GRAY, C_AMBER, C_EMERALD, C_RED,
  fmtBs, fmtUsd, drawPremiumHeader,
} from '../../../compat/services/pdf/pdfShared.js'

function fmtHorasCompacto(n) {
  const v = Number(n || 0)
  return Number.isInteger(v) ? String(v) : v.toFixed(1)
}

function detalleExtrasPdf(f) {
  const total = Number(f.horasExtra || 0)
  if (!(total > 0)) return null
  const noc = Number(f.horasExtraNocturnas || 0)
  if (!(noc > 0)) return `${total.toFixed(1)} h`
  const norm = Math.max(0, Math.round((total - noc) * 100) / 100)
  return norm > 0 ? `${fmtHorasCompacto(norm)}+${fmtHorasCompacto(noc)}h noc` : `${fmtHorasCompacto(noc)}h noc`
}

function fecha(f) {
  if (!f) return '—'
  return new Date(`${f}T12:00:00`).toLocaleDateString('es-VE', { day: '2-digit', month: 'short', year: 'numeric' })
}

function subtituloPeriodo(periodo) {
  const nombre = String(periodo?.nombre || '').trim()
  const tieneFechas = Boolean(periodo?.desde || periodo?.hasta)
  const rango = tieneFechas ? `${fecha(periodo.desde)} – ${fecha(periodo.hasta)}` : ''
  const yaIncluyeRango = /\([^)]*[–—-][^)]*\)/.test(nombre) || /\b\d{1,2}\s*[–—]\s*\d{1,2}\b/.test(nombre)
  if (nombre && yaIncluyeRango) return nombre
  if (nombre && rango) return `${nombre} · ${rango}`
  return nombre || rango || 'Período'
}

function checkPage(doc, y, needed = 28) {
  const pageW = doc.internal.pageSize.getWidth()
  const pageH = doc.internal.pageSize.getHeight()
  if (y + needed > pageH - 22) {
    doc.addPage()
    try {
      doc.setGState(new doc.GState({ opacity: 0.05 }))
      doc.addImage(WATERMARK_LOGO, 'PNG', (pageW - 120) / 2, (pageH - 120) / 2, 120, 120)
      doc.setGState(new doc.GState({ opacity: 1 }))
    } catch (_) { /* la marca de agua es opcional */ }
    return MARGIN + 8
  }
  return y
}

function drawFooter(doc, config) {
  const pageW = doc.internal.pageSize.getWidth()
  const pageH = doc.internal.pageSize.getHeight()
  const contentW = pageW - MARGIN * 2
  const totalPages = doc.internal.getNumberOfPages()
  for (let p = 1; p <= totalPages; p++) {
    doc.setPage(p)
    doc.setDrawColor(0, 0, 0)
    doc.setLineWidth(0.3)
    doc.line(MARGIN, pageH - 14, MARGIN + contentW, pageH - 14)
    doc.setFont('helvetica', 'normal')
    doc.setFontSize(6)
    doc.setTextColor(...C_GRAY)
    let footName = (config && config.nombre_negocio) || 'Construacero Carabobo C.A.'
    if (footName.trim().toUpperCase() === 'PRUEBA' || footName.trim() === '') footName = 'Construacero Carabobo C.A.'
    doc.text(footName, MARGIN, pageH - 9.5)
    doc.text(`Generado: ${new Date().toLocaleString('es-VE')}`, MARGIN, pageH - 5.5)
    doc.text(`Página ${p} de ${totalPages}`, pageW - MARGIN, pageH - 9.5, { align: 'right' })
  }
}

function construirFilasFallback({ periodo, lineas, config, hoja }) {
  const reglas = reglasLeyDeConfig(config)
  const semanas = hoja?.semanas || semanasDelPeriodo(periodo?.desde, periodo?.hasta)
  const bonoSemanal = hoja?.bonoSemanal ?? reglas.bonoSemanalUsd
  return armarHojaSemanal({
    lineas,
    divisor: reglas.divisorMensual,
    bonoSemanal,
    semanas,
  })
}

async function generarNominaResumenPDFImpl({
  periodo = {},
  lineas = [],
  hoja = null,
  tasaCongelada = null,
  config = {},
  action = 'download',
}) {
  const doc = new jsPDF({ unit: 'mm', format: 'letter', orientation: 'landscape' })
  const pageW = doc.internal.pageSize.getWidth()
  const pageH = doc.internal.pageSize.getHeight()
  const contentW = pageW - MARGIN * 2
  const logoData = await cargarLogo(config.logo_url)

  const tasaCierre = Number(tasaCongelada?.valor) || 0
  const subtituloBase = subtituloPeriodo(periodo)
  const subtitulo = tasaCierre > 0
    ? `${subtituloBase} · Tasa cierre: ${fmtBs(tasaCierre)}/$ (${tasaCongelada?.fuente || 'Cierre'})`
    : subtituloBase

  let y = drawPremiumHeader({
    doc, logoData, config,
    title: 'Planilla de Nómina (Hoja Semanal)',
    subtitle: subtitulo,
    customBgColor:       [255, 255, 255],
    customAccentColor:   [0, 0, 0],
    customTextColor:     [0, 0, 0],
    customSubtitleColor: [0, 0, 0],
    customBorderColor:   [0, 0, 0],
  })

  try {
    doc.setGState(new doc.GState({ opacity: 0.05 }))
    doc.addImage(WATERMARK_LOGO, 'PNG', (pageW - 120) / 2, (pageH - 120) / 2, 120, 120)
    doc.setGState(new doc.GState({ opacity: 1 }))
  } catch (_) { /* la marca de agua es opcional */ }

  const hojaCalculada = hoja?.filas?.length ? hoja : construirFilasFallback({ periodo, lineas, config, hoja })
  const filas = hojaCalculada.filas || []
  const totales = hojaCalculada.totales || {}
  const topeBono = Number(hojaCalculada.bonoSemanal || 0) * Math.max(1, Number(hojaCalculada.semanas) || 1)

  const bsDeFila = f => {
    if (f.pagado && Number(f.tasaPago) > 0 && f.totalPagadoBs != null) return Number(f.totalPagadoBs)
    return tasaCierre > 0 ? Number(f.neto || 0) * tasaCierre : 0
  }
  const totalBs = filas.reduce((s, f) => s + bsDeFila(f), 0)

  // ── KPIs ────────────────────────────────────────────────────────────────────
  const kpiBoxH = 14
  const colW = contentW / 4
  const labels = ['Empleados', 'Total a cobrar', 'Descuentos', totalBs > 0 ? 'Total neto (USD / Bs)' : 'Total neto (USD)']
  const values = [
    String(filas.length),
    fmtUsd(totales.totalACobrar),
    fmtUsd(totales.descuentos),
    totalBs > 0 ? `${fmtUsd(totales.neto)} · ${fmtBs(totalBs)}` : fmtUsd(totales.neto),
  ]
  const colors = [C_DARK, C_DARK, C_RED, C_EMERALD]

  doc.setFillColor(248, 250, 252)
  doc.setDrawColor(226, 232, 240)
  doc.setLineWidth(0.3)
  doc.roundedRect(MARGIN, y, contentW, kpiBoxH, 2, 2, 'FD')
  for (let i = 0; i < 4; i++) {
    if (i > 0) {
      doc.setDrawColor(220, 225, 235)
      doc.setLineWidth(0.3)
      doc.line(MARGIN + i * colW, y + 2, MARGIN + i * colW, y + kpiBoxH - 2)
    }
    doc.setFont('helvetica', 'normal')
    doc.setFontSize(6.5)
    doc.setTextColor(...C_GRAY)
    doc.text(labels[i].toUpperCase(), MARGIN + i * colW + 3, y + 4.5)
    doc.setFont('helvetica', 'bold')
    doc.setFontSize(i === 3 && totalBs > 0 ? 8.5 : 10)
    doc.setTextColor(...colors[i])
    doc.text(values[i], MARGIN + i * colW + 3, y + 10.2)
  }
  y += kpiBoxH + 5

  // ── Tabla horizontal (251 mm <= contentW ~251.4 mm) ─────────────────────────
  const hayVacaciones = filas.some(f => Number(f.diasVacaciones || 0) > 0)
  const C_SKY = [3, 105, 161]
  const cols = hayVacaciones
    ? [
      { id: 'empleado',   label: 'EMPLEADO',     x: MARGIN + 0,   w: 44 },
      { id: 'dias',       label: 'DÍAS TRAB.',   x: MARGIN + 44,  w: 17 },
      { id: 'descanso',   label: 'DESCANSO',     x: MARGIN + 61,  w: 17 },
      { id: 'sueldo',     label: 'SUELDO SEM.',  x: MARGIN + 78,  w: 20 },
      { id: 'bono',       label: 'BONO SEM.',    x: MARGIN + 98,  w: 20 },
      { id: 'extra',      label: 'H. EXTRA',     x: MARGIN + 118, w: 19 },
      { id: 'descFer',    label: 'DESC./FER.',   x: MARGIN + 137, w: 19 },
      { id: 'vacaciones', label: 'VAC.',         x: MARGIN + 156, w: 12 },
      { id: 'otros',      label: 'OTROS',        x: MARGIN + 168, w: 16 },
      { id: 'cobrar',     label: 'TOT. COBRAR',  x: MARGIN + 184, w: 22 },
      { id: 'descuentos', label: 'DESCUENTOS',   x: MARGIN + 206, w: 20 },
      { id: 'neto',       label: 'NETO',         x: MARGIN + 226, w: 25 },
    ]
    : [
      { id: 'empleado',   label: 'EMPLEADO',     x: MARGIN + 0,   w: 48 },
      { id: 'dias',       label: 'DÍAS TRAB.',   x: MARGIN + 48,  w: 18 },
      { id: 'descanso',   label: 'DESCANSO',     x: MARGIN + 66,  w: 18 },
      { id: 'sueldo',     label: 'SUELDO SEM.',  x: MARGIN + 84,  w: 22 },
      { id: 'bono',       label: 'BONO SEM.',    x: MARGIN + 106, w: 22 },
      { id: 'extra',      label: 'H. EXTRA',     x: MARGIN + 128, w: 19 },
      { id: 'descFer',    label: 'DESC./FER.',   x: MARGIN + 147, w: 20 },
      { id: 'otros',      label: 'OTROS',        x: MARGIN + 167, w: 17 },
      { id: 'cobrar',     label: 'TOT. COBRAR',  x: MARGIN + 184, w: 23 },
      { id: 'descuentos', label: 'DESCUENTOS',   x: MARGIN + 207, w: 20 },
      { id: 'neto',       label: 'NETO',         x: MARGIN + 227, w: 24 },
    ]
  const col = Object.fromEntries(cols.map(c => [c.id, c]))

  function headers(yPos) {
    doc.setFillColor(240, 242, 245)
    doc.rect(MARGIN, yPos, contentW, 7, 'F')
    doc.setFont('helvetica', 'bold')
    doc.setFontSize(5.8)
    doc.setTextColor(...C_DARK)
    cols.forEach(c => doc.text(c.label, c.x + 1.5, yPos + 4.8))
    return yPos + 8
  }

  function montoConDetalle(columna, monto, detalle = null, color = C_DARK, bold = false) {
    doc.setFont('helvetica', bold ? 'bold' : 'normal')
    doc.setFontSize(6.5)
    doc.setTextColor(...(Number(monto || 0) > 0 ? color : C_GRAY))
    doc.text(Number(monto || 0) > 0 ? fmtUsd(monto) : '—', columna.x + 1.5, y + 3.2)
    if (detalle) {
      doc.setFont('helvetica', 'normal')
      doc.setFontSize(4.9)
      doc.setTextColor(...C_GRAY)
      doc.text(String(detalle), columna.x + 1.5, y + 6.2)
    }
  }

  y = headers(y)

  filas.forEach((f, idx) => {
    y = checkPage(doc, y, 9.5)
    if (y < MARGIN + 11) y = headers(y)

    if (idx % 2 === 0) {
      doc.setFillColor(252, 252, 253)
      doc.rect(MARGIN, y - 1, contentW, 8.2, 'F')
    }

    doc.setFont('helvetica', 'bold')
    doc.setFontSize(6.5)
    doc.setTextColor(...C_DARK)
    doc.text(String(f.nombre || '—').substring(0, hayVacaciones ? 26 : 28), col.empleado.x + 1.5, y + 3.2)

    doc.setFont('helvetica', 'normal')
    doc.setFontSize(4.9)
    doc.setTextColor(...C_GRAY)
    const mensualTxt = Number(f.sueldoMensual || 0) > 0 ? `${fmtUsd(f.sueldoMensual)}/mes` : ''
    doc.text(mensualTxt, col.empleado.x + 1.5, y + 6.2)

    montoConDetalle(col.dias, f.valorDiasTrabajados, `${Number(f.diasTrabajados || 0)} d`)
    montoConDetalle(col.descanso, f.valorDescansoPagado, `${Number(f.diasDescansoPagados || 0)} d`)
    montoConDetalle(col.sueldo, f.sueldoSemanal, null, C_DARK)
    const bonoIncompleto = topeBono > 0 && Number(f.bonoSemanal || 0) > 0 && Number(f.bonoSemanal) < topeBono - 0.005
    montoConDetalle(col.bono, f.bonoSemanal, bonoIncompleto ? `de ${fmtUsd(topeBono)}` : null, C_EMERALD)
    montoConDetalle(col.extra, f.totalExtras, detalleExtrasPdf(f), C_AMBER)
    montoConDetalle(col.descFer, f.valorDescansoTrabajado, Number(f.diasDescansoTrabajados || 0) > 0 ? `${f.diasDescansoTrabajados} d` : null, C_DARK)
    if (hayVacaciones) {
      const vacDias = Number(f.diasVacaciones || 0)
      doc.setFont('helvetica', vacDias > 0 ? 'bold' : 'normal')
      doc.setFontSize(6.5)
      doc.setTextColor(...(vacDias > 0 ? C_SKY : C_GRAY))
      doc.text(vacDias > 0 ? `${vacDias} d` : '—', col.vacaciones.x + 1.5, y + 3.2)
    }
    montoConDetalle(col.otros, f.otrosPagos, null, C_EMERALD)
    montoConDetalle(col.cobrar, f.totalACobrar, null, C_DARK, true)
    montoConDetalle(col.descuentos, f.descuentos, null, C_RED)

    const bsFila = bsDeFila(f)
    const subNeto = bsFila > 0 ? fmtBs(bsFila) : (f.pagado ? 'PAGADO' : null)
    montoConDetalle(col.neto, f.neto, subNeto, C_EMERALD, true)

    y += 8.5
  })

  // ── Fila de totales ─────────────────────────────────────────────────────────
  y = checkPage(doc, y, 14)
  doc.setFillColor(248, 250, 252)
  doc.setDrawColor(226, 232, 240)
  doc.setLineWidth(0.3)
  doc.rect(MARGIN, y, contentW, 10, 'FD')
  doc.setFont('helvetica', 'bold')
  doc.setFontSize(6.8)
  doc.setTextColor(...C_DARK)
  doc.text(`TOTALES (${filas.length})`, col.empleado.x + 1.5, y + 4.8)

  const paresTotales = [
    [col.dias, totales.valorDiasTrabajados],
    [col.descanso, totales.valorDescansoPagado],
    [col.sueldo, totales.sueldoSemanal],
    [col.bono, totales.bonoSemanal],
    [col.extra, totales.totalExtras],
    [col.descFer, totales.valorDescansoTrabajado],
    [col.otros, totales.otrosPagos],
    [col.cobrar, totales.totalACobrar],
    [col.descuentos, totales.descuentos],
  ]
  for (const [columna, val] of paresTotales) {
    doc.setTextColor(...(columna === col.descuentos && Number(val || 0) > 0 ? C_RED : C_DARK))
    doc.text(fmtUsd(val), columna.x + 1.5, y + 4.8)
  }
  if (hayVacaciones) {
    doc.setTextColor(...C_SKY)
    doc.text(`${Number(totales.diasVacaciones || 0)} d`, col.vacaciones.x + 1.5, y + 4.8)
  }
  doc.setTextColor(...C_EMERALD)
  doc.text(fmtUsd(totales.neto), col.neto.x + 1.5, y + 4.8)
  if (totalBs > 0) {
    doc.setFont('helvetica', 'normal')
    doc.setFontSize(5.2)
    doc.text(fmtBs(totalBs), col.neto.x + 1.5, y + 8.3)
  }

  y += 12

  const filasConNocturna = filas.filter(f => Number(f.horasExtraNocturnas || 0) > 0)
  if (filasConNocturna.length > 0) {
    const reglas = reglasLeyDeConfig(config)
    const corte = filasConNocturna.find(f => f.horaExtraNocturnaDesde)?.horaExtraNocturnaDesde
      || hoja?.horaExtraNocturnaDesde
      || reglas.horaExtraNocturnaDesde
    const totalNocH = filasConNocturna.reduce((s, f) => s + Number(f.horasExtraNocturnas || 0), 0)
    const totalNocUsd = filasConNocturna.reduce((s, f) => s + Number(f.montoExtraNocturna || 0), 0)
    const tarifaNoc = totalNocH > 0 && totalNocUsd > 0
      ? totalNocUsd / totalNocH
      : (hoja?.montoHoraExtraNocturnaUsd ?? reglas.montoHoraExtraNocturnaUsd)
    doc.setFont('helvetica', 'normal')
    doc.setFontSize(5.5)
    doc.setTextColor(...C_GRAY)
    const textoNota = tarifaNoc > 0
      ? `noc = horas extra desde las ${formatHora12(corte)} a ${fmtUsd(tarifaNoc)}/h`
      : `noc = horas extra desde las ${formatHora12(corte)}`
    doc.text(textoNota, MARGIN, y)
  }

  drawFooter(doc, config)

  const nombreArch = `nomina-${(periodo.nombre || 'periodo').replace(/[^\w-]+/g, '-').toLowerCase()}.pdf`
  if (action === 'print') {
    doc.autoPrint()
    window.open(doc.output('bloburl'), '_blank')
  } else {
    doc.save(nombreArch)
  }
}

export { generarNominaResumenPDFImpl };
