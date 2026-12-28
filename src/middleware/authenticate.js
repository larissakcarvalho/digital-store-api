/**
 * Middleware de autenticação por token JWT (Bearer).
 *
 * Protege as rotas de escrita: leitura do catálogo é pública, mas criar,
 * alterar e remover exige login. Além de conferir a assinatura e a validade
 * do token, busca o usuário no banco: assim, token de usuário já removido
 * para de funcionar na hora, e req.user chega pronto para os controllers
 * decidirem permissão (ex.: só alterar a própria conta).
 */
const jwt = require('jsonwebtoken')
const { User } = require('../models')
const AppError = require('../utils/AppError')
const { getJwtSecret } = require('../utils/jwtSecret')

module.exports = async function authenticate(req, res, next) {
  const authorization = req.get('authorization')
  // Formato esperado é exatamente "Bearer <token>": qualquer outra coisa é
  // tratada como ausência de autenticação (401), sem revelar detalhes.
  const parts = authorization?.trim().split(/\s+/) || []
  const [scheme, token] = parts
  if (parts.length !== 2 || scheme !== 'Bearer' || !token) {
    return next(new AppError('Token de autenticação ausente ou inválido.', 401))
  }

  // getJwtSecret valida o segredo também no serverless: segredo fraco ou de
  // exemplo é erro de configuração (500), nunca token aceito. Fica fora do
  // try abaixo para não ser confundido com token inválido (401).
  let secret
  try {
    secret = getJwtSecret()
  } catch (error) {
    return next(error)
  }

  let payload
  try {
  // verify confere assinatura e expiração; o id do usuário viaja no subject
  // (sub) do token, definido na emissão em userController.createToken.
    // Algoritmo fixado: nunca aceitar o alg que o próprio token declara.
    payload = jwt.verify(token, secret, { algorithms: ['HS256'] })
  } catch {
    return next(new AppError('Token de autenticação inválido ou expirado.', 401))
  }

  try {
    const user = await User.findByPk(payload.sub)
    if (!user) return next(new AppError('Usuário do token não encontrado.', 401))
    // Revogação: trocar senha/e-mail incrementa token_version e derruba
    // todos os tokens emitidos antes (tv antigo não confere mais).
    if (Number(payload.tv || 0) !== Number(user.token_version || 0)) {
      return next(new AppError('Token de autenticação inválido ou expirado.', 401))
    }
    req.user = user
    return next()
  } catch (error) {
    return next(error)
  }
}
