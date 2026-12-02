// api/handlers/__tests__/nomina.flujo.test.js
// Reglas de ciclo de vida: bloqueos por estado, recálculo no destructivo,
// transiciones de período y aislamiento de tenant. Todo contra fetch mockeado.
import { describe, it, expect, vi, afterEach } from 'vitest'
import { ENV, OPERADORES, IDS, makeRequest, readResponse, installFetchMock, authOk, expectSinRedReal } from './_harness'
let operadorActual = OPERADORES.administracion
vi.mock('../../lib/auth.js', () => ({
  validateOperator: vi.fn(async () => authOk(operadorActual)),
}))
vi.mock('../../lib/audit.js', () => ({
  registrarAuditoria: vi.fn(async () => {}),
}))
const H = await import('../nomina.js')
let mock
afterEach(() => { mock?.restore(); vi.clearAllMocks(); operadorActual = OPERADORES.administracion })
// ─── Bloqueo de asistencia por período cerrado ───────────────────────────────
describe('asistencia bloqueada por estado del período', () => {
  it('no permite registrar en un período cerrado', async () => {
    mock = installFetchMock([
      { match: '/nomina_periodos', respond: [{ id: IDS.periodo, nombre: 'Semana 1', estado: 'cerrado' }] },
    ])
    const res = await H.handleRegistrarAsistencia(
      makeRequest({ empleadoId: IDS.empleado, fecha: '2026-08-03', horaEntrada: '08:00', horaSalida: '17:00' }),
      ENV
    )
    const { status, body } = await readResponse(res)
    expect(status).toBe(400)
    expect(String(body.error)).toMatch(/cerrado/i)
  })
  it('no permite registro masivo en un período pagado', async () => {
    mock = installFetchMock([
      { match: '/nomina_periodos', respond: [{ nombre: 'Semana 1', estado: 'pagado' }] },
    ])
    const res = await H.handleRegistrarAsistenciaMasivo(
      makeRequest({ fecha: '2026-08-03', horaEntrada: '08:00', horaSalida: '17:00' }), ENV
    )
    const { status, body } = await readResponse(res)
    expect(status).toBe(400)
    expect(String(body.error)).toMatch(/pagado/i)
  })
  it('no permite eliminar un registro de un período cerrado', async () => {
    mock = installFetchMock([
      { match: '/registro_asistencia', method: 'GET', respond: [{ fecha: '2026-08-03' }] },
      { match: '/nomina_periodos', respond: [{ nombre: 'Semana 1', estado: 'cerrado' }] },
    ])
    const res = await H.handleEliminarAsistencia(makeRequest({ id: IDS.registro }), ENV)
    const { status, body } = await readResponse(res)
    expect(status).toBe(400)
    expect(String(body.error)).toMatch(/cerrado/i)
  })
  it('rechaza registrar si el empleado no tiene configuración de nómina', async () => {
    mock = installFetchMock([
      { match: '/nomina_periodos', respond: [] },
      { match: '/nomina_config_empleado', respond: [] },
    ])
    const res = await H.handleRegistrarAsistencia(
      makeRequest({ empleadoId: IDS.empleado, fecha: '2026-08-03', horaEntrada: '08:00', horaSalida: '17:00' }),
      ENV
    )
    const { status, body } = await readResponse(res)
    expect(status).toBe(400)
    expect(String(body.error)).toMatch(/no tiene configuración/i)
  })
  it('una ausencia guarda horas en null', async () => {
    let enviado = null
    mock = installFetchMock([
      { match: '/nomina_periodos', respond: [] },
      { match: '/configuracion_negocio', respond: [{}] },
      { match: '/nomina_config_empleado', respond: [{ horas_jornada: 8 }] },
      // F-10: la ausencia valida que ese día le toque trabajar (lunes 2026-08-03)
      // y que no sea un feriado no laborable.
      { match: '/nomina_horarios', method: 'GET', respond: [] },
      { match: '/nomina_feriados', respond: [] },
      { match: '/registro_asistencia', method: 'GET', respond: [] },
      { match: '/registro_asistencia', method: 'POST', respond: (url, init) => {
        enviado = JSON.parse(init.body)
        return [{ id: IDS.registro }]
      }},
    ])
    await H.handleRegistrarAsistencia(
      makeRequest({ empleadoId: IDS.empleado, fecha: '2026-08-03', horaEntrada: '08:00', horaSalida: '17:00', esAusencia: true }),
      ENV
    )
    expect(enviado.hora_entrada).toBeNull()
    expect(enviado.hora_salida).toBeNull()
    expect(enviado.horas_trabajadas).toBe(0)
    expect(enviado.es_ausencia).toBe(true)
  })
})
// ─── Creación de período: solapamiento ───────────────────────────────────────
describe('creación de período', () => {
  it('rechaza fechas que se solapan con otro período', async () => {
    mock = installFetchMock([
      { match: '/nomina_periodos', method: 'GET', respond: [{ id: IDS.periodo, nombre: 'Semana previa' }] },
    ])
    const res = await H.handleCrearPeriodo(
      makeRequest({ nombre: 'Nueva', desde: '2026-08-03', hasta: '2026-08-09' }), ENV
    )
    const { status, body } = await readResponse(res)
    expect(status).toBe(400)
    expect(String(body.error)).toMatch(/solapan/i)
  })
  it('normaliza un tipo desconocido a semanal', async () => {
    let enviado = null
    mock = installFetchMock([
      { match: '/nomina_periodos', method: 'GET',  respond: [] },
      { match: '/nomina_periodos', method: 'POST', respond: (url, init) => {
        enviado = JSON.parse(init.body)
        return [{ id: IDS.periodo }]
      }},
    ])
    await H.handleCrearPeriodo(
      makeRequest({ nombre: 'P', desde: '2026-08-03', hasta: '2026-08-09', tipo: 'anual' }), ENV
    )
    expect(enviado.tipo).toBe('semanal')
    expect(enviado.estado).toBe('abierto')
  })
})
// ─── Cálculo: recálculo no destructivo ───────────────────────────────────────
describe('cálculo de período', () => {
  const periodoAbierto = { id: IDS.periodo, nombre: 'Semana 1', desde: '2026-08-03', hasta: '2026-08-09', estado: 'abierto' }
  it('no recalcula un período cerrado', async () => {
    mock = installFetchMock([
      { match: '/nomina_periodos', respond: [{ ...periodoAbierto, estado: 'cerrado' }] },
    ])
    const res = await H.handleCalcularPeriodo(makeRequest({ periodoId: IDS.periodo }), ENV)
    const { status, body } = await readResponse(res)
    expect(status).toBe(400)
    expect(String(body.error)).toMatch(/cerrado/i)
  })
  it('devuelve 404 si el período no existe', async () => {
    mock = installFetchMock([{ match: '/nomina_periodos', respond: [] }])
    const res = await H.handleCalcularPeriodo(makeRequest({ periodoId: IDS.periodo }), ENV)
    const { status } = await readResponse(res)
    expect(status).toBe(404)
  })
  it('falla si no hay empleados activos', async () => {
    mock = installFetchMock([
      { match: '/nomina_periodos',        respond: [periodoAbierto] },
      { match: '/nomina_config_empleado', respond: [] },
      { match: '/nomina_horarios', respond: [] },
      { match: '/nomina_feriados', respond: [] },
      { match: '/nomina_vacaciones', respond: [] },
      { match: '/configuracion_negocio',  respond: [{}] },
      { match: '/registro_asistencia',    respond: [] },
      { match: '/nomina_lineas',          respond: [] },
    ])
    const res = await H.handleCalcularPeriodo(makeRequest({ periodoId: IDS.periodo }), ENV)
    const { status, body } = await readResponse(res)
    expect(status).toBe(400)
    expect(String(body.error)).toMatch(/no hay empleados/i)
  })
  it('calcula los montos a partir de la asistencia registrada', async () => {
    let insertadas = null
    mock = installFetchMock([
      { match: '/nomina_periodos',        respond: [periodoAbierto] },
      { match: '/nomina_config_empleado', respond: [
        { empleado_id: IDS.empleado, cargo: 'Almacenista', salario_dia_usd: 30, horas_jornada: 8 },
      ]},
      { match: '/nomina_horarios', respond: [] },
      { match: '/nomina_feriados', respond: [] },
      { match: '/nomina_vacaciones', respond: [] },
      // Esta prueba mira solo el pago del trabajo; el descanso pagado tiene las suyas
      // (nominaDescanso.test.js). Desde el 19/11/2026 las faltas ya no lo quitan.
      { match: '/configuracion_negocio',  respond: [{
        nomina_factor_hora_extra: 1.5, nomina_factor_sabado: 1.25, nomina_factor_feriado: 2,
        nomina_descanso_remunerado: false,
      }]},
      { match: '/registro_asistencia', respond: [
        { empleado_id: IDS.empleado, fecha: '2026-08-03', horas_normales: 8, horas_extra: 2, es_sabado: false, es_feriado: false, es_ausencia: false },
        { empleado_id: IDS.empleado, fecha: '2026-08-04', horas_normales: 8, horas_extra: 0, es_sabado: false, es_feriado: false, es_ausencia: false },
      ]},
      { match: '/nomina_lineas', method: 'GET',    respond: [] },
      { match: '/nomina_lineas', method: 'DELETE', respond: [] },
      { match: '/nomina_lineas', method: 'POST',   respond: (url, init) => {
        insertadas = JSON.parse(init.body)
        return []
      }},
    ])
    const res = await H.handleCalcularPeriodo(makeRequest({ periodoId: IDS.periodo }), ENV)
    const { status, body } = await readResponse(res)
    expect(status).toBe(200)
    expect(body.lineas_generadas).toBe(1)
    const l = insertadas[0]
    expect(l.dias_trabajados).toBe(5)
    expect(l.monto_normal_usd).toBe(150)         // 5 × 30 (Opción A: hábiles presentes por defecto)
    // Bono semanal guardado en el recibo (migración 268): sale de la semana, no se suma.
    expect(l.bono_semanal_usd).toBe(35)
    expect(l.sueldo_semanal_usd).toBe(115)       // 150 − 35
    expect(l.horas_extra).toBe(2)
    expect(l.monto_extra_usd).toBe(11.25)        // 2 × 3.75 × 1.5
    expect(l.total_neto_usd).toBe(161.25)
  })
  it('preserva las líneas ya pagadas al recalcular', async () => {
    let urlDelete = null
    let insertadas = null
    mock = installFetchMock([
      { match: '/nomina_periodos',        respond: [periodoAbierto] },
      { match: '/nomina_config_empleado', respond: [
        { empleado_id: IDS.empleado,  salario_dia_usd: 30, horas_jornada: 8 },
        { empleado_id: IDS.empleado2, salario_dia_usd: 40, horas_jornada: 8 },
      ]},
      { match: '/nomina_horarios', respond: [] },
      { match: '/nomina_feriados', respond: [] },
      { match: '/nomina_vacaciones', respond: [] },
      { match: '/configuracion_negocio', respond: [{}] },
      { match: '/registro_asistencia',   respond: [] },
      // El empleado 1 ya cobró; el 2 no.
      { match: '/nomina_lineas', method: 'GET', respond: [
        { empleado_id: IDS.empleado,  pagado: true,  bonos_usd: 0, deducciones_usd: 0 },
        { empleado_id: IDS.empleado2, pagado: false, bonos_usd: 15, deducciones_usd: 5, nota_bonos: 'Bono X' },
      ]},
      { match: '/nomina_lineas', method: 'DELETE', respond: (url) => { urlDelete = url; return [] } },
      { match: '/nomina_lineas', method: 'POST',   respond: (url, init) => {
        insertadas = JSON.parse(init.body); return []
      }},
    ])
    const res = await H.handleCalcularPeriodo(makeRequest({ periodoId: IDS.periodo }), ENV)
    const { status, body } = await readResponse(res)
    expect(status).toBe(200)
    expect(body.lineas_preservadas).toBe(1)
    expect(body.lineas_generadas).toBe(1)
    // No se borra el período completo: al no haber líneas obsoletas, el upsert
    // conserva la línea pagada y actualiza únicamente la no pagada.
    expect(urlDelete).toBeNull()
    // Solo se reinserta/upserta el no pagado.
    expect(insertadas).toHaveLength(1)
    expect(insertadas[0].empleado_id).toBe(IDS.empleado2)
  })
  it('re-aplica los ajustes manuales de las líneas no pagadas', async () => {
    let insertadas = null
    mock = installFetchMock([
      { match: '/nomina_periodos',        respond: [periodoAbierto] },
      { match: '/nomina_config_empleado', respond: [
        { empleado_id: IDS.empleado, salario_dia_usd: 30, horas_jornada: 8 },
      ]},
      { match: '/nomina_horarios', respond: [] },
      { match: '/nomina_feriados', respond: [] },
      { match: '/nomina_vacaciones', respond: [] },
      { match: '/configuracion_negocio', respond: [{ nomina_descanso_remunerado: false }] },
      { match: '/registro_asistencia',   respond: [
        { empleado_id: IDS.empleado, fecha: '2026-08-03', horas_normales: 8, horas_extra: 0, es_sabado: false, es_feriado: false, es_ausencia: false },
      ]},
      { match: '/nomina_lineas', method: 'GET', respond: [
        { empleado_id: IDS.empleado, pagado: false, bonos_usd: 20, deducciones_usd: 10,
          nota_bonos: 'Bono productividad', nota_deducciones: 'Adelanto' },
      ]},
      { match: '/nomina_lineas', method: 'DELETE', respond: [] },
      { match: '/nomina_lineas', method: 'POST',   respond: (url, init) => {
        insertadas = JSON.parse(init.body); return []
      }},
    ])
    await H.handleCalcularPeriodo(makeRequest({ periodoId: IDS.periodo }), ENV)
    const l = insertadas[0]
    expect(l.bonos_usd).toBe(20)
    expect(l.deducciones_usd).toBe(10)
    expect(l.nota_bonos).toBe('Bono productividad')
    expect(l.nota_deducciones).toBe('Adelanto')
    expect(l.total_bruto_usd).toBe(170)  // 150 (5 días hábiles) + 20
    expect(l.total_neto_usd).toBe(160)   // 170 − 10
  })

  it('paga el sábado y el domingo de descanso con la semana completa (LOTTT art. 119)', async () => {
    let insertadas = null
    const semana = ['2026-08-03', '2026-08-04', '2026-08-05', '2026-08-06', '2026-08-07']
    mock = installFetchMock([
      { match: '/nomina_periodos',        respond: [periodoAbierto] },
      { match: '/nomina_config_empleado', respond: [{ empleado_id: IDS.empleado, salario_dia_usd: 30, horas_jornada: 8 }] },
      { match: '/nomina_horarios', respond: [] },
      { match: '/nomina_feriados', respond: [] },
      { match: '/nomina_vacaciones', respond: [] },
      { match: '/configuracion_negocio', respond: [{}] },
      { match: '/registro_asistencia', respond: semana.map(fecha => (
        { empleado_id: IDS.empleado, fecha, horas_normales: 8, horas_extra: 0, es_sabado: false, es_feriado: false, es_ausencia: false }
      )) },
      { match: '/nomina_lineas', method: 'GET',    respond: [] },
      { match: '/nomina_lineas', method: 'POST',   respond: (url, init) => { insertadas = JSON.parse(init.body); return [] } },
    ])
    const res = await H.handleCalcularPeriodo(makeRequest({ periodoId: IDS.periodo }), ENV)
    expect((await readResponse(res)).status).toBe(200)
    const l = insertadas[0]
    expect(l.dias_trabajados).toBe(5)
    expect(l.dias_descanso).toBe(2)
    expect(l.monto_normal_usd).toBe(210)   // 7 × 30
  })
  it('si la base no tiene la columna dias_descanso, guarda sin ella', async () => {
    const intentos = []
    mock = installFetchMock([
      { match: '/nomina_periodos',        respond: [periodoAbierto] },
      { match: '/nomina_config_empleado', respond: [{ empleado_id: IDS.empleado, salario_dia_usd: 30, horas_jornada: 8 }] },
      { match: '/nomina_horarios', respond: [] },
      { match: '/nomina_feriados', respond: [] },
      { match: '/nomina_vacaciones', respond: [] },
      { match: '/configuracion_negocio', respond: [{}] },
      { match: '/registro_asistencia', respond: [] },
      { match: '/nomina_lineas', method: 'GET',    respond: [] },
      { match: '/nomina_lineas', method: 'POST',   respond: (url, init) => {
        const filas = JSON.parse(init.body)
        intentos.push(filas)
        if ('dias_descanso' in filas[0]) return { __raw: { code: 'PGRST204', message: "Could not find the 'dias_descanso' column" }, ok: false, status: 400 }
        return []
      } },
    ])
    const res = await H.handleCalcularPeriodo(makeRequest({ periodoId: IDS.periodo }), ENV)
    expect((await readResponse(res)).status).toBe(200)
    expect(intentos).toHaveLength(2)
    expect('dias_descanso' in intentos[1][0]).toBe(false)
  })
  it('no calcula si no puede leer los feriados del período', async () => {
    mock = installFetchMock([
      { match: '/nomina_periodos',        respond: [periodoAbierto] },
      { match: '/nomina_config_empleado', respond: [{ empleado_id: IDS.empleado, salario_dia_usd: 30, horas_jornada: 8 }] },
      { match: '/nomina_horarios', respond: [] },
      { match: '/nomina_feriados', respond: { __raw: {}, ok: false, status: 500 } },
      { match: '/nomina_vacaciones', respond: [] },
      { match: '/configuracion_negocio', respond: [{}] },
      { match: '/registro_asistencia', respond: [] },
      { match: '/nomina_lineas', method: 'GET', respond: [] },
    ])
    const res = await H.handleCalcularPeriodo(makeRequest({ periodoId: IDS.periodo }), ENV)
    const { status, body } = await readResponse(res)
    expect(status).toBe(500)
    expect(String(body.error)).toMatch(/feriados/i)
  })

  it('vacaciones en todo el período dejan bruto en $0, dias_vacaciones=7, dias_ausencia=0 y bono=0', async () => {
    let insertadas = null
    mock = installFetchMock([
      { match: '/nomina_periodos',        respond: [periodoAbierto] },
      { match: '/nomina_config_empleado', respond: [{ empleado_id: IDS.empleado, salario_dia_usd: 30, horas_jornada: 8 }] },
      { match: '/nomina_horarios', respond: [] },
      { match: '/nomina_feriados', respond: [] },
      { match: '/nomina_vacaciones', respond: [{ empleado_id: IDS.empleado, desde: periodoAbierto.desde, hasta: periodoAbierto.hasta, anulada: false }] },
      { match: '/configuracion_negocio', respond: [{}] },
      { match: '/registro_asistencia', respond: [] },
      { match: '/nomina_lineas', method: 'GET', respond: [] },
      { match: '/nomina_lineas', method: 'POST', respond: (url, init) => { insertadas = JSON.parse(init.body); return [] } },
    ])
    const res = await H.handleCalcularPeriodo(makeRequest({ periodoId: IDS.periodo }), ENV)
    expect((await readResponse(res)).status).toBe(200)
    const l = insertadas[0]
    expect(l.total_bruto_usd).toBe(0)
    expect(l.dias_vacaciones).toBe(7)
    expect(l.dias_ausencia).toBe(0)
    expect(l.bono_semanal_usd).toBe(0)
  })

  it('si aún no existe la tabla nomina_vacaciones (404 PGRST205), calcula igual sin vacaciones', async () => {
    let insertadas = null
    mock = installFetchMock([
      { match: '/nomina_periodos',        respond: [periodoAbierto] },
      { match: '/nomina_config_empleado', respond: [{ empleado_id: IDS.empleado, salario_dia_usd: 30, horas_jornada: 8 }] },
      { match: '/nomina_horarios', respond: [] },
      { match: '/nomina_feriados', respond: [] },
      { match: '/nomina_vacaciones', respond: { __raw: { code: 'PGRST205', message: "Could not find the table 'public.nomina_vacaciones'" }, ok: false, status: 404 } },
      { match: '/configuracion_negocio', respond: [{}] },
      { match: '/registro_asistencia', respond: [] },
      { match: '/nomina_lineas', method: 'GET', respond: [] },
      { match: '/nomina_lineas', method: 'POST', respond: (url, init) => { insertadas = JSON.parse(init.body); return [] } },
    ])
    const res = await H.handleCalcularPeriodo(makeRequest({ periodoId: IDS.periodo }), ENV)
    expect((await readResponse(res)).status).toBe(200)
    expect(insertadas[0].dias_vacaciones).toBe(0)
    expect(insertadas[0].total_bruto_usd).toBe(210)
  })

})
// Las pruebas del 409 por jornadas abiertas viven en nomina.periodos-jornadas.test.js
// (el contrato completo está en server/lib/nominaUtils.js#esJornadaAbierta).
// ─── Cierre y reapertura ─────────────────────────────────────────────────────
describe('cierre y reapertura de período', () => {
  // El cierre (cerrar = marcar pagado, regla del 19/11/2026) vive en nomina.cierre.test.js.
  it('no reabre si hay recibos ya pagados', async () => {
    mock = installFetchMock([
      { match: '/nomina_periodos', respond: [{ id: IDS.periodo, nombre: 'P', estado: 'cerrado' }] },
      { match: '/nomina_lineas',   respond: [{ id: IDS.linea }] },  // hay pagadas
    ])
    const res = await H.handleReabrirPeriodo(makeRequest({ periodoId: IDS.periodo }), ENV)
    const { status, body } = await readResponse(res)
    expect(status).toBe(400)
    expect(String(body.error)).toMatch(/revierte los pagos/i)
  })
  it('reabre y limpia los sellos de cierre', async () => {
    let enviado = null
    mock = installFetchMock([
      { match: '/nomina_periodos', method: 'GET',   respond: [{ id: IDS.periodo, nombre: 'P', estado: 'cerrado' }] },
      { match: '/nomina_lineas',   respond: [] },
      { match: '/nomina_periodos', method: 'PATCH', respond: (url, init) => {
        enviado = JSON.parse(init.body); return []
      }},
    ])
    const res = await H.handleReabrirPeriodo(makeRequest({ periodoId: IDS.periodo }), ENV)
    const { status } = await readResponse(res)
    expect(status).toBe(200)
    expect(enviado.estado).toBe('abierto')
    expect(enviado.cerrado_en).toBeNull()
    expect(enviado.cerrado_por).toBeNull()
  })
})

// ─── Eliminación de períodos ──────────────────────────────────────────────────
describe('eliminación de períodos', () => {
  it('no elimina si el período está pagado', async () => {
    mock = installFetchMock([
      { match: '/nomina_periodos', respond: [{ id: IDS.periodo, nombre: 'P', estado: 'pagado' }] },
    ])
    const res = await H.handleEliminarPeriodo(makeRequest({ periodoId: IDS.periodo }), ENV)
    const { status, body } = await readResponse(res)
    expect(status).toBe(400)
    expect(String(body.error)).toMatch(/pagado/i)
  })

  it('no elimina si hay recibos pagados', async () => {
    mock = installFetchMock([
      { match: '/nomina_periodos', respond: [{ id: IDS.periodo, nombre: 'P', estado: 'abierto' }] },
      { match: '/nomina_lineas',   respond: [{ id: IDS.linea }] },
    ])
    const res = await H.handleEliminarPeriodo(makeRequest({ periodoId: IDS.periodo }), ENV)
    const { status, body } = await readResponse(res)
    expect(status).toBe(400)
    expect(String(body.error)).toMatch(/revierte los pagos/i)
  })

  it('no elimina el período ni anuncia éxito si los recibos conservan historial financiero', async () => {
    mock = installFetchMock([
      { match: '/nomina_periodos', method: 'GET', respond: [{ id: IDS.periodo, nombre: 'P', estado: 'abierto' }] },
      { match: '/nomina_lineas', method: 'GET', respond: [] },
      { match: '/nomina_lineas', method: 'DELETE', respond: { __raw: { code: '23503' }, ok: false, status: 409 } },
    ])
    const { status, body } = await readResponse(await H.handleEliminarPeriodo(makeRequest({ periodoId: IDS.periodo }), ENV))
    expect(status).toBe(409)
    expect(body.error).toMatch(/historial de pago/)
    expect(mock.calls.filter(c => c.method === 'DELETE')).toHaveLength(1)
    expect(mock.calls.some(c => c.method === 'DELETE' && c.url.includes('/nomina_periodos'))).toBe(false)
  })

  it('elimina líneas asociadas y el período', async () => {
    mock = installFetchMock([
      { match: '/nomina_periodos', method: 'GET',    respond: [{ id: IDS.periodo, nombre: 'P', estado: 'abierto' }] },
      { match: '/nomina_lineas',   method: 'GET',    respond: [] },
      { match: '/nomina_lineas',   method: 'DELETE', respond: [] },
      { match: '/nomina_tasas_snapshot', method: 'DELETE', respond: [] },
      { match: '/nomina_periodos', method: 'DELETE', respond: [] },
    ])
    const res = await H.handleEliminarPeriodo(makeRequest({ periodoId: IDS.periodo }), ENV)
    const { status } = await readResponse(res)
    expect(status).toBe(200)
    const deletes = mock.calls.filter(c => c.method === 'DELETE')
    // Recibos, tasas congeladas del cierre (período reabierto) y período, en ese orden.
    expect(deletes.map(c => c.url.match(/\/rest\/v1\/(\w+)/)[1])).toEqual(['nomina_lineas', 'nomina_tasas_snapshot', 'nomina_periodos'])
  })

  it('período reabierto: si la base rechaza el borrado por registros asociados, el aviso dice por qué', async () => {
    mock = installFetchMock([
      { match: '/nomina_periodos', method: 'GET', respond: [{ id: IDS.periodo, nombre: 'P', estado: 'abierto' }] },
      { match: '/nomina_lineas', method: 'GET', respond: [] },
      { match: '/nomina_lineas', method: 'DELETE', respond: [] },
      { match: '/nomina_tasas_snapshot', method: 'DELETE', respond: [] },
      { match: '/nomina_periodos', method: 'DELETE', respond: { __raw: { code: '23503', message: 'violates foreign key constraint' }, ok: false, status: 409 } },
    ])
    const { status, body } = await readResponse(await H.handleEliminarPeriodo(makeRequest({ periodoId: IDS.periodo }), ENV))
    expect(status).toBe(409)
    expect(body.error).toMatch(/registros asociados/)
  })
})
// RPC boundary coverage; committed period and receipt effects belong to scripts/test-db.mjs.
describe('receipt payment RPC lifecycle', () => {
  const payment = {
    operationId: IDS.registro, lineaIds: [IDS.linea], cuentaCustodiaId: IDS.config,
    tasaBcv: '400', tasaUsdVes: '400', fuenteTasa: 'BCV', metodoPago: 'Efectivo $',
  }
  const outcome = { recibos_pagados: 2, total_usd: '150.500000', asignacionIds: [IDS.empleado, IDS.empleado2], movimientoIds: [IDS.linea, IDS.linea2] }
  const confirmed = { ok: true, estado: 'confirmada', tipo: 'pagar_nomina', operationId: IDS.periodo,
    idempotencyKey: payment.operationId, resultado: outcome, ...outcome }

  it.each([
    ['open period', 'PT409', 409, 'Receipts must be unpaid and periods closed'],
    ['already-paid receipt', 'PT409', 409, 'Receipt already paid'],
    ['incomplete tenant receipt batch', 'PT404', 404, 'Receipt not found'],
  ])('propagates the transactional rejection for %s', async (_scenario, code, expectedStatus, message) => {
    mock = installFetchMock([{ match: '/rpc/finanzas_operar', method: 'POST',
      respond: { __raw: { code, message }, ok: false, status: expectedStatus } }])
    const { status, body } = await readResponse(await H.handlePagarLineas(
      makeRequest({ ...payment, lineaIds: [IDS.linea, IDS.linea2] }), ENV))
    expect(status).toBe(expectedStatus)
    expect(body).toMatchObject({ code })
    expect(body).not.toHaveProperty('ok', true)
    expect(mock.calls).toHaveLength(1)
    expect(mock.calls[0].body).toMatchObject({ p_cuenta_id: OPERADORES.administracion.cuenta_id,
      p_tipo: 'pagar_nomina', p_clave: payment.operationId, p_payload: { lineaIds: [IDS.linea, IDS.linea2] } })
    expect(mock.calls.filter(call => call.method === 'PATCH')).toHaveLength(0)
  })

  it('forwards the payment reference and returns the database decimal total without recalculating', async () => {
    mock = installFetchMock([{ match: '/rpc/finanzas_operar', method: 'POST', respond: confirmed }])
    const result = await readResponse(await H.handlePagarLineas(
      makeRequest({ ...payment, lineaIds: [IDS.linea2, IDS.linea], referencia: 'Transferencia BNC 999', total_usd: 1 }), ENV))
    expect(result).toEqual({ status: 200, body: confirmed })
    expect(mock.calls).toHaveLength(1)
    expect(mock.calls[0].body).toEqual({
      p_cuenta_id: OPERADORES.administracion.cuenta_id, p_operador_id: OPERADORES.administracion.id,
      p_tipo: 'pagar_nomina', p_clave: payment.operationId, p_ip: '127.0.0.1',
      p_payload: { lineaIds: [IDS.linea, IDS.linea2], referencia: 'Transferencia BNC 999', cuentaCustodiaId: IDS.config,
        tasaBcv: '400', tasaUsdVes: '400', fuenteTasa: 'BCV', metodoPago: 'Efectivo $', observacionTasa: null, zonaHoraria: 'America/Caracas' },
    })
    expectSinRedReal(mock.calls)
  })

  it('does not issue a separate period update after a confirmed full-batch payment', async () => {
    mock = installFetchMock([{ match: '/rpc/finanzas_operar', method: 'POST', respond: confirmed }])
    const result = await readResponse(await H.handlePagarLineas(makeRequest({ ...payment, lineaIds: [IDS.linea, IDS.linea2] }), ENV))
    expect(result).toEqual({ status: 200, body: confirmed })
    expect(mock.calls).toHaveLength(1)
    expect(mock.calls[0].url).toBe(`${ENV.SUPABASE_URL}/rest/v1/rpc/finanzas_operar`)
  })

  it('does not fetch pending receipts or close the period independently for a partial batch', async () => {
    const partial = { recibos_pagados: 1, total_usd: '100.000000', asignacionIds: [IDS.empleado], movimientoIds: [IDS.linea] }
    const result = { ...confirmed, resultado: partial, ...partial }
    mock = installFetchMock([{ match: '/rpc/finanzas_operar', method: 'POST', respond: result }])
    expect(await readResponse(await H.handlePagarLineas(makeRequest(payment), ENV))).toEqual({ status: 200, body: result })
    expect(mock.calls).toHaveLength(1)
    expect(mock.calls[0].body.p_payload.lineaIds).toEqual([IDS.linea])
    expect(mock.calls[0].url).toBe(`${ENV.SUPABASE_URL}/rest/v1/rpc/finanzas_operar`)
  })
})
describe('payment reversal RPC lifecycle', () => {
  const reversal = { operationId: IDS.registro, lineaId: IDS.linea, motivo: 'Incorrect payment' }

  it.each([
    ['unpaid receipt', 'PT409', 409],
    ['missing receipt', 'PT404', 404],
    ['legacy receipt requiring reconciliation', 'PT422', 422],
  ])('propagates rejection for %s without another write', async (_scenario, code, expectedStatus) => {
    mock = installFetchMock([{ match: '/rpc/finanzas_operar', method: 'POST',
      respond: { __raw: { code }, ok: false, status: expectedStatus } }])
    const { status, body } = await readResponse(await H.handleRevertirPagoLinea(makeRequest(reversal), ENV))
    expect(status).toBe(expectedStatus)
    expect(body).toMatchObject({ code })
    expect(body).not.toHaveProperty('ok', true)
    expect(mock.calls).toHaveLength(1)
    expect(mock.calls[0].body).toMatchObject({ p_tipo: 'revertir_nomina', p_clave: reversal.operationId,
      p_cuenta_id: OPERADORES.administracion.cuenta_id, p_payload: { lineaId: IDS.linea, motivo: reversal.motivo } })
  })

  it('returns the confirmed explicit reversal without clearing receipt or period state separately', async () => {
    const outcome = { lineaId: IDS.linea, asignacionId: IDS.empleado, movimientoId: IDS.linea2, total_usd: '100.000000', reversionContable: true }
    const confirmed = { ok: true, estado: 'confirmada', tipo: 'revertir_nomina', operationId: IDS.periodo,
      idempotencyKey: reversal.operationId, resultado: outcome, ...outcome }
    mock = installFetchMock([{ match: '/rpc/finanzas_operar', method: 'POST', respond: confirmed }])
    expect(await readResponse(await H.handleRevertirPagoLinea(makeRequest(reversal), ENV))).toEqual({ status: 200, body: confirmed })
    expect(mock.calls).toHaveLength(1)
    expect(mock.calls[0].url).toBe(`${ENV.SUPABASE_URL}/rest/v1/rpc/finanzas_operar`)
    expect(mock.calls[0].body.p_payload).toEqual({ lineaId: IDS.linea, motivo: reversal.motivo, zonaHoraria: 'America/Caracas' })
  })
})

// ─── Agregados del listado de períodos ───────────────────────────────────────
describe('totales del listado de períodos', () => {
  it('agrega empleados, bruto, deducciones, neto y pagados por período', async () => {
    mock = installFetchMock([
      { match: '/nomina_periodos', respond: [{ id: IDS.periodo, nombre: 'P', estado: 'cerrado' }] },
      { match: '/nomina_lineas',   respond: [
        { periodo_id: IDS.periodo, total_bruto_usd: 100, deducciones_usd: 10, total_neto_usd: 90, pagado: true },
        { periodo_id: IDS.periodo, total_bruto_usd: 50, deducciones_usd: 4.5, total_neto_usd: 45.5, pagado: false },
      ]},
    ])
    const res = await H.handleGetPeriodos(makeRequest(), ENV)
    const { status, body } = await readResponse(res)
    expect(status).toBe(200)
    expect(body[0].total_empleados).toBe(2)
    expect(body[0].total_bruto_usd).toBe(150)
    expect(body[0].total_deducciones_usd).toBe(14.5)
    expect(body[0].total_neto_usd).toBe(135.5)
    expect(body[0].lineas_pagadas).toBe(1)
    expect(mock.calls[1].url).toContain('deducciones_usd')
  })
  it('no consulta líneas si no hay períodos', async () => {
    mock = installFetchMock([{ match: '/nomina_periodos', respond: [] }])
    const res = await H.handleGetPeriodos(makeRequest(), ENV)
    const { status, body } = await readResponse(res)
    expect(status).toBe(200)
    expect(body).toEqual([])
    expect(mock.calls).toHaveLength(1)
  })
})


