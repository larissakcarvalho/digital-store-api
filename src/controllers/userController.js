/**
 * Controller de usuários: cadastro, login (emissão de JWT) e conta própria.
 *
 * As validações são feitas aqui, antes do banco, para responder 400 com
 * mensagem clara em vez de deixar o Sequelize estourar erro genérico; o
 * model continua sendo a última linha de defesa (unicidade do e-mail, hash
 * da senha). Alterar/remover exigem ser o próprio usuário (403 caso
 * contrário), mesmo autenticado.
 */
const crypto = require('crypto')
const bcrypt = require('bcryptjs')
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
// Hash fictício (formato bcrypt válido) para o login gastar o mesmo tempo
// quando o e-mail não existe: sem ele, a resposta rápida revelava quais
// e-mails estão cadastrados, apesar da mensagem de erro única.
const DUMMY_HASH = '$2a$12$abcdefghijklmnopqrstuuABCDEFGHIJKLMNOPQRSTUVWXYZ01234'

/**
 * Valida a expiração do JWT vinda do ambiente, com teto de 7 dias.
 * Aceita segundos ou sufixo s/m/h/d (ex.: 3600, 30m, 12h, 1d); valor
 * absurdo ou ilegível é erro de configuração (500), nunca token eterno.
 */
function jwtExpiresInSeconds() {
  const raw = String(process.env.JWT_EXPIRES_IN || '1d').trim()
  const match = raw.match(/^(\d+)([smhd])?$/)
  if (!match) throw new AppError('JWT_EXPIRES_IN inválido.', 500)
  const factor = { s: 1, m: 60, h: 3600, d: 86400 }[match[2] || 's']
  const seconds = Number(match[1]) * factor
  if (seconds < 60 || seconds > 7 * 86400) {
    throw new AppError('JWT_EXPIRES_IN fora do intervalo permitido (1 minuto a 7 dias).', 500)
  }
  return seconds
}

/** Confere a senha atual para operações sensíveis da conta. */
async function requireCurrentPassword(user, value) {
  const current = requireText(value, 'currentPassword')
  // Senha cadastrada nunca passa de 72 bytes (teto do cadastro): acima
  // disso é tentativa inválida e nem vale gastar o bcrypt conferindo.
  if (Buffer.byteLength(current, 'utf8') > 72) {
    throw new AppError('Senha atual incorreta.', 401)
  }
  if (!(await user.checkPassword(current))) {
    throw new AppError('Senha atual incorreta.', 401)
  }
}

/** Valida senha nova (mínimo 8, máximo 72 bytes do bcrypt) e confirmação. */
function validateNewPassword(password, confirmPassword) {
  const value = requireText(password, 'password')
  if (value.length < 8) throw new AppError('A senha deve ter ao menos 8 caracteres.')
  if (Buffer.byteLength(value, 'utf8') > 72) throw new AppError('A senha não pode exceder 72 bytes.')
  if (confirmPassword !== undefined && value !== requireText(confirmPassword, 'confirmPassword')) {
    throw new AppError('As senhas não conferem.')
  }
  return value
}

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
  validateNewPassword(password, confirmPassword)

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
  // Mesmos tetos do cadastro antes de consultar o banco e rodar o bcrypt:
  // e-mail acima de 255 ou senha acima de 72 bytes nunca correspondem a
  // uma conta válida, então a resposta é o mesmo 401 genérico, sem o
  // custo de CPU de conferir uma senha gigante.
  if (email.length > 255 || Buffer.byteLength(password, 'utf8') > 72) {
    throw new AppError('E-mail ou senha inválidos.', 401)
  }
  const user = await User.findOne({ where: { email } })

  // E-mail inexistente também roda o bcrypt (contra o hash fictício) para
  // o tempo de resposta não revelar se a conta existe.
  const passwordOk = user
    ? await user.checkPassword(password)
    : await bcrypt.compare(password, DUMMY_HASH)
  if (!user || !passwordOk) {
    throw new AppError('E-mail ou senha inválidos.', 401)
  }

  const token = jwt.sign({ tv: Number(user.token_version || 0) }, getJwtSecret(), {
    algorithm: 'HS256',
    subject: String(user.id),
    expiresIn: jwtExpiresInSeconds(),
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
  if (updates.email) {
    updates.email = updates.email.toLowerCase()
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(updates.email)) throw new AppError('E-mail inválido.')
    // Trocar o e-mail é trocar a identidade da conta: exige a senha atual
    // (token roubado sozinho não sequestra a conta) e revoga os tokens
    // emitidos antes, incrementando token_version.
    if (updates.email !== user.email) {
      await requireCurrentPassword(user, req.body.currentPassword)
      updates.token_version = Number(user.token_version || 0) + 1
    }
  }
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
  // Excluir a conta exige a senha atual, não só um token válido.
  await requireCurrentPassword(user, req.body?.currentPassword)
  await user.destroy()
  return res.status(204).end()
})

/**
 * POST /v1/user/:id/password — troca a senha da própria conta (204).
 * Exige a senha atual e revoga todos os tokens emitidos antes
 * (token_version sobe); a pessoa entra de novo com a senha nova.
 */
exports.changePassword = asyncHandler(async (req, res) => {
  const id = parseId(req.params.id)
  if (Number(req.user.id) !== id) throw new AppError('Você não pode alterar este usuário.', 403)
  const user = await User.findByPk(id)
  if (!user) throw new AppError('Usuário não encontrado.', 404)
  await requireCurrentPassword(user, req.body.currentPassword)
  const password = validateNewPassword(req.body.password, req.body.confirmPassword)
  await user.update({ password, token_version: Number(user.token_version || 0) + 1 })
  return res.status(204).end()
})

/**
 * POST /v1/user/password/forgot — pede recuperação de senha.
 *
 * Recuperação honesta: ainda não há provedor de e-mail ligado a esta API,
 * então o pedido responde 503 dizendo que a recuperação por e-mail não
 * está disponível — em vez de prometer instruções que nunca chegam. A
 * resposta é a mesma exista ou não a conta (não revela e-mails
 * cadastrados) e nenhum token é gerado enquanto não houver canal de
 * entrega. Quando um provedor for configurado, o fluxo é: gerar token de
 * uso único (1 hora), guardar só o hash (colunas já existentes) e enviar
 * o token pelo provedor — nunca na resposta nem em log. A rota de reset
 * abaixo já valida esse token.
 */
exports.forgotPassword = asyncHandler(async (req, res) => {
  // Valida o formato do pedido (400 se vier sem e-mail), mas não consulta
  // o banco: sem canal de entrega, nada é gerado nem prometido.
  requireText(req.body.email, 'email')
  return res.status(503).json({
    message: 'A recuperação de senha por e-mail ainda não está disponível nesta API.',
  })
})

/**
 * POST /v1/user/password/reset — redefine a senha com o token de uso
 * único (204). Token errado, vencido ou já usado responde o mesmo 400.
 * Ao redefinir, o token é apagado e os JWTs antigos são revogados.
 */
exports.resetPassword = asyncHandler(async (req, res) => {
  const email = requireText(req.body.email, 'email').toLowerCase()
  const token = requireText(req.body.token, 'token')
  // Token emitido tem 43 caracteres (32 bytes em base64url); muito acima
  // disso é lixo e cai no mesmo 400 de token inválido.
  if (token.length > 128) throw new AppError('Token de recuperação inválido ou vencido.')
  const password = validateNewPassword(req.body.password, req.body.confirmPassword)
  const user = await User.findOne({ where: { email } })
  const hash = crypto.createHash('sha256').update(token).digest('hex')
  const valid = user
    && user.password_reset_token_hash
    && user.password_reset_expires_at
    && new Date(user.password_reset_expires_at).getTime() > Date.now()
    && crypto.timingSafeEqual(Buffer.from(hash), Buffer.from(user.password_reset_token_hash))
  if (!valid) throw new AppError('Token de recuperação inválido ou vencido.')
  await user.update({
    password,
    token_version: Number(user.token_version || 0) + 1,
    password_reset_token_hash: null,
    password_reset_expires_at: null,
  })
  return res.status(204).end()
})
