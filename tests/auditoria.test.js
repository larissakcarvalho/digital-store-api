/**
 * Testes das correções da auditoria de 28/12/2026 (API).
 *
 * Cobrem paginação com teto, cabeçalhos de segurança, validação de slug/
 * desconto/tetos, imagem só HTTPS/caminho de imagem e rate limit por conta.
 * Banco substituído por mocks, como em api.test.js.
 */
process.env.DB_NAME = process.env.DB_NAME || 'digital_store_test'
process.env.DB_USER = process.env.DB_USER || 'root'
process.env.DB_HOST = process.env.DB_HOST || '127.0.0.1'
process.env.JWT_SECRET = process.env.JWT_SECRET || 'test-secret-with-at-least-32-characters'

const request = require('supertest')
const app = require('../src/app')
const { Product, User } = require('../src/models')
const { parsePagination } = require('../src/utils/pagination')
const { prepareImages } = require('../src/services/imageStorage')
const rateLimit = require('../src/middleware/rateLimit')

describe('paginação com teto', () => {
  test('limit=-1 vira o teto de 100, nunca a tabela inteira', () => {
    expect(parsePagination({ limit: '-1' })).toEqual({ limit: 100, page: 1, offset: 0 })
  })

  test('limit acima do teto e page absurda são 400', () => {
    expect(() => parsePagination({ limit: '101' })).toThrow(/limit/)
    expect(() => parsePagination({ limit: '100000' })).toThrow(/limit/)
    expect(() => parsePagination({ page: '999999' })).toThrow(/page/)
  })
})

describe('cabeçalhos de segurança', () => {
  test('resposta JSON traz nosniff, CSP fechada e sem X-Powered-By', async () => {
    const response = await request(app).get('/health')
    expect(response.headers['x-content-type-options']).toBe('nosniff')
    expect(response.headers['content-security-policy']).toContain("default-src 'none'")
    expect(response.headers['referrer-policy']).toBe('no-referrer')
    expect(response.headers['x-powered-by']).toBeUndefined()
  })

  test('busca pública tem cache compartilhado curto', async () => {
    jest.spyOn(Product, 'findAndCountAll').mockResolvedValue({ rows: [], count: 0 })
    const response = await request(app).get('/v1/product/search?limit=2')
    expect(response.status).toBe(200)
    expect(response.headers['cache-control']).toContain('s-maxage=60')
    jest.restoreAllMocks()
  })
})

describe('imagem por URL/caminho', () => {
  test('rejeita http, credencial embutida e caminho que não é imagem', async () => {
    await expect(prepareImages([{ content: 'http://exemplo.com/foto.png' }]))
      .rejects.toThrow(/HTTPS/)
    await expect(prepareImages([{ content: 'https://user:pass@exemplo.com/foto.png' }]))
      .rejects.toThrow(/HTTPS/)
    await expect(prepareImages([{ content: '/etc/passwd' }]))
      .rejects.toThrow(/caminho da imagem/)
    await expect(prepareImages([{ content: '/\\exemplo.com/foto.png' }]))
      .rejects.toThrow(/caminho da imagem/)
  })

  test('aceita https e caminho de imagem local', async () => {
    const prepared = await prepareImages([
      { content: 'https://exemplo.com/foto.png' },
      { content: '/produc-image-1.jpeg' },
    ])
    expect(prepared.images.map((image) => image.path)).toEqual([
      'https://exemplo.com/foto.png',
      '/produc-image-1.jpeg',
    ])
  })
})

describe('rate limit por conta', () => {
  test('mesmo e-mail em IPs diferentes esbarra no teto por conta', () => {
    const middleware = rateLimit({
      windowMs: 60000,
      max: 2,
      message: 'Devagar.',
      keyGenerator: (req, ip) => (req.body?.email ? `conta:${req.body.email}` : ip),
    })
    const res = { set: jest.fn() }
    const next = jest.fn()
    const body = { email: 'alvo@exemplo.com' }
    middleware({ ip: '203.0.113.1', body }, res, next)
    middleware({ ip: '203.0.113.2', body }, res, next)
    middleware({ ip: '203.0.113.3', body }, res, next)
    expect(next.mock.calls[2][0].statusCode).toBe(429)
  })
})

describe('recuperação de senha honesta e tetos de login (31/12)', () => {
  test('forgot responde 503 sem prometer e-mail e sem gerar token', async () => {
    const findOne = jest.spyOn(User, 'findOne')
    const response = await request(app)
      .post('/v1/user/password/forgot')
      .send({ email: 'alguem@exemplo.com' })
    expect(response.status).toBe(503)
    expect(response.body.message).toMatch(/ainda não está disponível/)
    // Nem consulta o banco: a resposta não depende de a conta existir.
    expect(findOne).not.toHaveBeenCalled()
    jest.restoreAllMocks()
  })

  test('login com senha acima de 72 bytes é 401 sem consultar o banco', async () => {
    const findOne = jest.spyOn(User, 'findOne')
    const response = await request(app)
      .post('/v1/user/token')
      .send({ email: 'alguem@exemplo.com', password: 'x'.repeat(200) })
    expect(response.status).toBe(401)
    expect(findOne).not.toHaveBeenCalled()
    jest.restoreAllMocks()
  })
})
