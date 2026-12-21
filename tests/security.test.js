/**
 * Testes das correções de segurança da auditoria de 20/12/2026.
 *
 * Cobrem os quatro pontos corrigidos: escrita do catálogo só para admin,
 * perfil de usuário fechado para estranhos, limite de tentativas em
 * cadastro/login e validação do JWT_SECRET fora do servidor tradicional.
 * Como em api.test.js, o banco é substituído por mocks: o que importa aqui
 * é quem passa e quem é barrado, não a persistência.
 */
process.env.DB_NAME = process.env.DB_NAME || 'digital_store_test'
process.env.DB_USER = process.env.DB_USER || 'root'
process.env.DB_HOST = process.env.DB_HOST || '127.0.0.1'
process.env.JWT_SECRET = 'chave-de-teste-0123456789-abcdefghij'

const jwt = require('jsonwebtoken')
const request = require('supertest')
const app = require('../src/app')
const { Category, User } = require('../src/models')
const rateLimit = require('../src/middleware/rateLimit')
const { getJwtSecret } = require('../src/utils/jwtSecret')
const { isAdminEmail } = require('../src/utils/admin')

// Usuários falsos no formato que o authenticate espera encontrar no banco.
const comum = { id: 7, email: 'cliente@exemplo.com' }
const dona = { id: 1, email: 'dona@exemplo.com' }

function tokenDe(user) {
  return jwt.sign({}, process.env.JWT_SECRET, { subject: String(user.id), expiresIn: '1d' })
}

// Faz User.findByPk responder o usuário dono do token (e o perfil pedido,
// quando o id coincide), sem tocar no banco.
function mockUsuarios() {
  return jest.spyOn(User, 'findByPk').mockImplementation(async (id) => {
    if (Number(id) === comum.id) return { ...comum, firstname: 'Cliente', surname: 'Comum' }
    if (Number(id) === dona.id) return { ...dona, firstname: 'Dona', surname: 'Loja' }
    return null
  })
}

describe('escrita do catálogo só para administradores', () => {
  const adminOriginal = process.env.ADMIN_EMAILS

  beforeEach(() => {
    process.env.ADMIN_EMAILS = dona.email
    mockUsuarios()
  })

  afterEach(() => {
    jest.restoreAllMocks()
    if (adminOriginal === undefined) delete process.env.ADMIN_EMAILS
    else process.env.ADMIN_EMAILS = adminOriginal
  })

  test('usuário comum logado não cria categoria nem produto (403)', async () => {
    const criarCategoria = jest.spyOn(Category, 'create')
    const categoria = await request(app)
      .post('/v1/category')
      .set('Authorization', `Bearer ${tokenDe(comum)}`)
      .send({ name: 'Invasão', slug: 'invasao' })
    expect(categoria.status).toBe(403)
    expect(criarCategoria).not.toHaveBeenCalled()

    const produto = await request(app)
      .delete('/v1/product/1')
      .set('Authorization', `Bearer ${tokenDe(comum)}`)
    expect(produto.status).toBe(403)
  })

  test('administradora cria categoria normalmente (201)', async () => {
    jest.spyOn(Category, 'create').mockResolvedValue({ id: 3, name: 'Calçados', slug: 'calcados' })
    const response = await request(app)
      .post('/v1/category')
      .set('Authorization', `Bearer ${tokenDe(dona)}`)
      .send({ name: 'Calçados', slug: 'calcados' })
    expect(response.status).toBe(201)
  })

  test('sem ADMIN_EMAILS configurada, ninguém escreve (falha fechada)', async () => {
    delete process.env.ADMIN_EMAILS
    const response = await request(app)
      .post('/v1/category')
      .set('Authorization', `Bearer ${tokenDe(dona)}`)
      .send({ name: 'Calçados', slug: 'calcados' })
    expect(response.status).toBe(403)
    expect(isAdminEmail(dona.email)).toBe(false)
  })

  test('lista de admins ignora maiúsculas e espaços', () => {
    process.env.ADMIN_EMAILS = ' Outra@Exemplo.com , DONA@exemplo.com '
    expect(isAdminEmail(dona.email)).toBe(true)
    expect(isAdminEmail(comum.email)).toBe(false)
    expect(isAdminEmail(undefined)).toBe(false)
  })
})

describe('perfil de usuário fechado para estranhos', () => {
  beforeEach(() => {
    process.env.ADMIN_EMAILS = dona.email
    mockUsuarios()
  })

  afterEach(() => {
    jest.restoreAllMocks()
    delete process.env.ADMIN_EMAILS
  })

  test('sem token, consultar perfil é 401', async () => {
    const response = await request(app).get(`/v1/user/${comum.id}`)
    expect(response.status).toBe(401)
  })

  test('usuário comum não consulta o perfil de outra pessoa (403)', async () => {
    const response = await request(app)
      .get(`/v1/user/${dona.id}`)
      .set('Authorization', `Bearer ${tokenDe(comum)}`)
    expect(response.status).toBe(403)
  })

  test('o próprio usuário e a administradora consultam (200)', async () => {
    const proprio = await request(app)
      .get(`/v1/user/${comum.id}`)
      .set('Authorization', `Bearer ${tokenDe(comum)}`)
    expect(proprio.status).toBe(200)
    expect(proprio.body.email).toBe(comum.email)

    const pelaAdmin = await request(app)
      .get(`/v1/user/${comum.id}`)
      .set('Authorization', `Bearer ${tokenDe(dona)}`)
    expect(pelaAdmin.status).toBe(200)
  })
})

describe('limite de tentativas por IP', () => {
  test('passou do teto na janela, responde 429 com Retry-After', () => {
    const middleware = rateLimit({ windowMs: 60_000, max: 2, message: 'Devagar.' })
    const req = { ip: '203.0.113.10' }
    const res = { set: jest.fn() }
    const next = jest.fn()

    middleware(req, res, next)
    middleware(req, res, next)
    expect(next).toHaveBeenCalledTimes(2)
    expect(next.mock.calls.every(([erro]) => erro === undefined)).toBe(true)

    middleware(req, res, next)
    const erro = next.mock.calls[2][0]
    expect(erro.statusCode).toBe(429)
    expect(res.set).toHaveBeenCalledWith('Retry-After', expect.any(String))

    // Outro IP tem a própria contagem e não é punido pelo abuso alheio.
    middleware({ ip: '203.0.113.11' }, res, next)
    expect(next.mock.calls[3][0]).toBeUndefined()
  })
})

describe('validação do JWT_SECRET', () => {
  const original = process.env.JWT_SECRET

  afterEach(() => {
    process.env.JWT_SECRET = original
  })

  test('aceita segredo longo e recusa ausente, curto ou de exemplo', () => {
    expect(getJwtSecret()).toBe(original)

    delete process.env.JWT_SECRET
    expect(() => getJwtSecret()).toThrow(/JWT_SECRET/)

    process.env.JWT_SECRET = 'curto-demais'
    expect(() => getJwtSecret()).toThrow(/JWT_SECRET/)

    process.env.JWT_SECRET = 'troque-esta-chave-por-uma-aleatoria-longa'
    expect(() => getJwtSecret()).toThrow(/JWT_SECRET/)
  })
})

describe('cadastro com autenticação mal configurada', () => {
  const original = process.env.JWT_SECRET

  afterEach(() => {
    jest.restoreAllMocks()
    process.env.JWT_SECRET = original
  })

  test('não cria a conta se o JWT_SECRET estiver inválido', async () => {
    const criar = jest.spyOn(User, 'create')
    process.env.JWT_SECRET = 'curto'

    const resposta = await request(app).post('/v1/user').send({
      firstname: 'Ana',
      surname: 'Teste',
      email: 'ana@exemplo.com',
      password: 'senha-segura',
      confirmPassword: 'senha-segura',
    })

    expect(resposta.status).toBe(500)
    expect(criar).not.toHaveBeenCalled()
  })
})
