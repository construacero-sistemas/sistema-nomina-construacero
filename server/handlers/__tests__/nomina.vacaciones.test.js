// Tests de /api/nomina/vacaciones (GET, crear, anular) y permisos/tenant/período cerrado.
import { afterEach, describe, expect, it, vi } from 'vitest'
import { ENV, IDS, OPERADORES, authOk, installFetchMock, makeRequest, readResponse } from './_harness'

let operadorActual = OPERADORES.nomina

vi.mock('../../lib/auth.js', () => ({
  validateOperator: vi.fn(async () => authOk(operadorActual)),
}))
vi.mock('../../lib/audit.js', () => ({
  registrarAuditoria: vi.fn(async () => {}),
}))

const H = await import('../nomina.js')
let mock

afterEach(() => {
  mock?.restore()
  operadorActual = OPERADORES.nomina
  vi.clearAllMocks()
})

const getReq = (query = 'desde=2026-12-01&hasta=2026-12-31') => new Request(
  `http://worker.test/api/nomina/vacaciones${query ? `?${query}` : ''}`,
  { method: 'GET' },
)

describe('nomina.vacaciones', () => {
  it('permite crear vacaciones como nomina y como jefe (201 con cuenta_id y creado_por)', async () => {
    for (const rol of ['nomina', 'jefe']) {
      operadorActual = OPERADORES[rol]
      mock = installFetchMock([
        { match: '/clientes', method: 'GET', respond: [{ id: IDS.empleado }] },
        { match: '/nomina_vacaciones', method: 'GET', respond: [] },
        { match: '/nomina_periodos', method: 'GET', respond: [] },
        { match: '/nomina_vacaciones', method: 'POST', respond: [{ id: IDS.registro, empleado_id: IDS.empleado, desde: '2026-12-07', hasta: '2026-12-20', nota: 'Anuales', anulada: false }] },
      ])
      const { status, body } = await readResponse(await H.handleCrearVacaciones(
        makeRequest({ empleadoId: IDS.empleado, desde: '2026-12-07', hasta: '2026-12-20', nota: 'Anuales' }),
        ENV,
      ))
      expect(status).toBe(201)
      expect(body.ok).toBe(true)
      expect(body.vacaciones.id).toBe(IDS.registro)
      const post = mock.calls.find(c => c.method === 'POST')
      expect(post.body).toMatchObject({
        empleado_id: IDS.empleado,
        desde: '2026-12-07',
        hasta: '2026-12-20',
        nota: 'Anuales',
        cuenta_id: OPERADORES[rol].cuenta_id,
        creado_por: OPERADORES[rol].id,
      })
      mock.restore()
      mock = null
    }
  })

  it.each(['logistica', 'finanzas'])('%s recibe 403 en crear/anular/get sin consultar Supabase', async rol => {
    operadorActual = OPERADORES[rol]
    mock = installFetchMock([])
    expect((await readResponse(await H.handleGetVacaciones(getReq(), ENV))).status).toBe(403)
    expect((await readResponse(await H.handleCrearVacaciones(makeRequest({ empleadoId: IDS.empleado, desde: '2026-12-07', hasta: '2026-12-11' }), ENV))).status).toBe(403)
    expect((await readResponse(await H.handleAnularVacaciones(makeRequest({ id: IDS.registro }), ENV))).status).toBe(403)
    expect(mock.calls).toHaveLength(0)
  })

  it('rechaza 400 por rango inválido (hasta < desde) y por empleadoId inválido', async () => {
    mock = installFetchMock([])
    const r1 = await readResponse(await H.handleCrearVacaciones(makeRequest({ empleadoId: IDS.empleado, desde: '2026-12-10', hasta: '2026-12-09' }), ENV))
    const r2 = await readResponse(await H.handleCrearVacaciones(makeRequest({ empleadoId: 'no-uuid', desde: '2026-12-07', hasta: '2026-12-10' }), ENV))
    expect(r1.status).toBe(400)
    expect(r2.status).toBe(400)
    expect(mock.calls).toHaveLength(0)
  })

  it('devuelve 404 si el empleado no existe', async () => {
    mock = installFetchMock([
      { match: '/clientes', method: 'GET', respond: [] },
      { match: '/nomina_vacaciones', method: 'GET', respond: [] },
      { match: '/nomina_periodos', method: 'GET', respond: [] },
    ])
    const { status } = await readResponse(await H.handleCrearVacaciones(
      makeRequest({ empleadoId: IDS.empleado, desde: '2026-12-07', hasta: '2026-12-11' }),
      ENV,
    ))
    expect(status).toBe(404)
  })

  it('devuelve 409 si se solapa con otras vacaciones del mismo empleado', async () => {
    mock = installFetchMock([
      { match: '/clientes', method: 'GET', respond: [{ id: IDS.empleado }] },
      { match: '/nomina_vacaciones', method: 'GET', respond: [{ id: IDS.registro, desde: '2026-12-05', hasta: '2026-12-10' }] },
      { match: '/nomina_periodos', method: 'GET', respond: [] },
    ])
    const { status, body } = await readResponse(await H.handleCrearVacaciones(
      makeRequest({ empleadoId: IDS.empleado, desde: '2026-12-09', hasta: '2026-12-15' }),
      ENV,
    ))
    expect(status).toBe(409)
    expect(String(body.error)).toMatch(/ya tiene vacaciones/i)
  })

  it('devuelve 409 si un período cerrado se cruza con el rango', async () => {
    mock = installFetchMock([
      { match: '/clientes', method: 'GET', respond: [{ id: IDS.empleado }] },
      { match: '/nomina_vacaciones', method: 'GET', respond: [] },
      { match: '/nomina_periodos', method: 'GET', respond: [{ id: IDS.periodo, nombre: 'Semana 1', estado: 'cerrado' }] },
    ])
    const { status, body } = await readResponse(await H.handleCrearVacaciones(
      makeRequest({ empleadoId: IDS.empleado, desde: '2026-12-07', hasta: '2026-12-11' }),
      ENV,
    ))
    expect(status).toBe(409)
    expect(String(body.error)).toMatch(/cerrado/i)
  })

  it('anula vacaciones enviando PATCH con anulada: true', async () => {
    mock = installFetchMock([
      { match: '/nomina_vacaciones', method: 'GET', respond: [{ id: IDS.registro, empleado_id: IDS.empleado, desde: '2026-12-07', hasta: '2026-12-11' }] },
      { match: '/nomina_periodos', method: 'GET', respond: [] },
      { match: '/nomina_vacaciones', method: 'PATCH', respond: [{ id: IDS.registro, anulada: true }] },
    ])
    const { status, body } = await readResponse(await H.handleAnularVacaciones(makeRequest({ id: IDS.registro }), ENV))
    expect(status).toBe(200)
    expect(body.ok).toBe(true)
    const patch = mock.calls.find(c => c.method === 'PATCH')
    expect(patch.body).toMatchObject({ anulada: true, anulada_por: OPERADORES.nomina.id })
  })

  it('devuelve 409 al intentar anular vacaciones de un período cerrado', async () => {
    mock = installFetchMock([
      { match: '/nomina_vacaciones', method: 'GET', respond: [{ id: IDS.registro, empleado_id: IDS.empleado, desde: '2026-12-07', hasta: '2026-12-11' }] },
      { match: '/nomina_periodos', method: 'GET', respond: [{ id: IDS.periodo, nombre: 'Semana 1', estado: 'pagado' }] },
    ])
    const { status, body } = await readResponse(await H.handleAnularVacaciones(makeRequest({ id: IDS.registro }), ENV))
    expect(status).toBe(409)
    expect(String(body.error)).toMatch(/cerrado/i)
  })

  it('devuelve 404 al intentar anular vacaciones inexistentes o ya anuladas', async () => {
    mock = installFetchMock([
      { match: '/nomina_vacaciones', method: 'GET', respond: [] },
    ])
    const { status } = await readResponse(await H.handleAnularVacaciones(makeRequest({ id: IDS.registro }), ENV))
    expect(status).toBe(404)
  })

  it('GET filtra por cuenta_id y devuelve [] si la tabla aún no existe (404 / PGRST205)', async () => {
    mock = installFetchMock([
      { match: '/nomina_vacaciones', method: 'GET', respond: [{ id: IDS.registro, empleado_id: IDS.empleado, desde: '2026-12-07', hasta: '2026-12-11' }] },
    ])
    const okRes = await readResponse(await H.handleGetVacaciones(getReq(), ENV))
    expect(okRes.status).toBe(200)
    expect(okRes.body).toHaveLength(1)
    expect(mock.calls[0].url).toContain(`cuenta_id=eq.${OPERADORES.nomina.cuenta_id}`)

    mock.restore()
    mock = installFetchMock([
      { match: '/nomina_vacaciones', method: 'GET', respond: { __raw: { code: 'PGRST205', message: "Could not find the table 'public.nomina_vacaciones'" }, ok: false, status: 404 } },
    ])
    const sinTabla = await readResponse(await H.handleGetVacaciones(getReq(), ENV))
    expect(sinTabla.status).toBe(200)
    expect(sinTabla.body).toEqual([])
  })
})
