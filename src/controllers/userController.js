/**
 * Controller de usuários: cadastro, login (emissão de JWT) e conta própria.
 *
 * As validações são feitas aqui, antes do banco, para responder 400 com
 * mensagem clara em vez de deixar o Sequelize estourar erro genérico; o
 * model continua sendo a última linha de defesa (unicidade do e-mail, hash
 * da senha). Alterar/remover exigem ser o próprio usuário (403 caso
 * contrário), mesmo autenticado.
 */
const jwt = require('jsonwebtoken')
const { User } = require('../models')
const AppError = require('../utils/AppError')
const asyncHandler = require('../utils/asyncHandler')
const { getJwtSecret } = require('../utils/jwtSecret')
const { isAdminEmail } = require('../utils/admin')

/**
 * Exige texto não vazio e devolve já sem espaços das pontas.
 * Usado em todos os campos de cadastro/login/atualização.
 */
function requireText(value, field) {
  if (typeof value !== 'string' || !value.trim()) {
    throw new AppError(`O campo ${field} é obrigatório.`)
  }
  return value.trim()
}

/**
 * Converte o id da URL para inteiro positivo ou rejeita com 400.
 * Evita consultar o banco com id absurdo ("abc", 0, -1, 1.5).
 */
function parseId(value) {
  const id = Number(value)
  if (!Number.isInteger(id) || id < 1) throw new AppError('ID inválido.')
  return id
}

/**
 * POST /v1/user — cadastra usuário e responde 201 com o perfil público.
 *
 * E-mail é normalizado para minúsculas para "Ana@x.com" e "ana@x.com" serem
 * a mesma conta. A senha tem mínimo de 8 caracteres e máximo de 72 bytes
 * porque o bcrypt ignora o que passa de 72 bytes: aceitar mais daria falsa
 * sensação de senha mais forte. E-mail repetido cai na unicidade do banco e
 * vira 409 pelo errorHandler.
 */
exports.create = asyncHandler(async (req, res) => {
  const firstname = requireText(req.body.firstname, 'firstname')
  const surname = requireText(req.body.surname, 'surname')
  const email = requireText(req.body.email, 'email').toLowerCase()
  const password = requireText(req.body.password, 'password')
  const confirmPassword = requireText(req.body.confirmPassword, 'confirmPassword')

  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new AppError('E-mail inválido.')
  if (firstname.length > 100 || surname.length > 100 || email.length > 255) {
    throw new AppError('Nome ou e-mail excede o tamanho máximo permitido.')
  }
  if (password.length < 8) throw new AppError('A senha deve ter ao menos 8 caracteres.')
  if (Buffer.byteLength(password, 'utf8') > 72) throw new AppError('A senha não pode exceder 72 bytes.')
  if (password !== confirmPassword) throw new AppError('As senhas não conferem.')

  // Confere a configuração de autenticação antes de gravar: sem um
  // JWT_SECRET válido, a conta nasceria mas o login automático seguinte
  // falharia com 500, deixando a pessoa cadastrada sem conseguir entrar.
  getJwtSecret()

  const user = await User.create({ firstname, surname, email, password })
  return res.status(201).json(user)
})

/**
 * POST /v1/user/token — login: confere e-mail/senha e emite o JWT.
 *
 * A mensagem de falha é a mesma para e-mail inexistente e senha errada, para
 * não revelar quais e-mails estão cadastrados. O token carrega só o id do
 * usuário (subject) e expira em JWT_EXPIRES_IN (padrão 1 dia); quem valida
 * depois é o middleware authenticate.
 */
exports.createToken = asyncHandler(async (req, res) => {
  const email = requireText(req.body.email, 'email').toLowerCase()
  const password = requireText(req.body.password, 'password')
  const user = await User.findOne({ where: { email } })

  if (!user || !(await user.checkPassword(password))) {
    throw new AppError('E-mail ou senha inválidos.', 401)
  }

  const token = jwt.sign({}, getJwtSecret(), {
    subject: String(user.id),
    expiresIn: process.env.JWT_EXPIRES_IN || '1d',
  })
  return res.status(200).json({ token })
})

/**
 * GET /v1/user/:id — perfil do usuário (sem senha, via toJSON).
 *
 * Exige autenticação (na rota) e só o próprio usuário ou um administrador
 * enxerga o perfil: id é sequencial, então perfil público viraria lista de
 * nomes e e-mails de todos os cadastrados para quem variasse o número.
 */
exports.show = asyncHandler(async (req, res) => {
  const id = parseId(req.params.id)
  if (Number(req.user.id) !== id && !isAdminEmail(req.user.email)) {
    throw new AppError('Você não pode consultar este usuário.', 403)
  }
  const user = await User.findByPk(id)
  if (!user) throw new AppError('Usuário não encontrado.', 404)
  return res.status(200).json(user)
})

/**
 * PUT /v1/user/:id — atualiza nome/e-mail da própria conta (204).
 *
 * Só os campos listados são aceitos: qualquer outro campo do corpo (ex.:
 * senha) é ignorado em vez de gravado, evitando atualização em massa
 * indesejada. Corpo sem nenhum campo válido é erro, para a chamada não
 * parecer que atualizou algo.
 */
exports.update = asyncHandler(async (req, res) => {
  const id = parseId(req.params.id)
  if (Number(req.user.id) !== id) throw new AppError('Você não pode alterar este usuário.', 403)

  const user = await User.findByPk(id)
  if (!user) throw new AppError('Usuário não encontrado.', 404)

  const fields = ['firstname', 'surname', 'email']
  const updates = {}
  for (const field of fields) {
    if (req.body[field] !== undefined) updates[field] = requireText(req.body[field], field)
  }
  if (updates.email) updates.email = updates.email.toLowerCase()
  if (!Object.keys(updates).length) throw new AppError('Informe ao menos um campo para atualizar.')
  if (
    updates.firstname?.length > 100
    || updates.surname?.length > 100
    || updates.email?.length > 255
  ) {
    throw new AppError('Nome ou e-mail excede o tamanho máximo permitido.')
  }

  await user.update(updates)
  return res.status(204).end()
})

/**
 * DELETE /v1/user/:id — remove a própria conta (204).
 * Tokens já emitidos param de valer porque authenticate busca o usuário.
 */
exports.remove = asyncHandler(async (req, res) => {
  const id = parseId(req.params.id)
  if (Number(req.user.id) !== id) throw new AppError('Você não pode remover este usuário.', 403)

  const user = await User.findByPk(id)
  if (!user) throw new AppError('Usuário não encontrado.', 404)
  await user.destroy()
  return res.status(204).end()
})
