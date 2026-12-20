/**
 * Middleware de autorização: só administrador escreve no catálogo.
 *
 * Roda depois do authenticate (que já colocou o usuário em req.user):
 * estar logado não basta mais para criar, alterar ou apagar produto e
 * categoria. Sem isso, qualquer pessoa se cadastrava pela rota pública,
 * pegava um token e virava "admin" da loja ao vivo.
 *
 * Quem não é admin recebe 403; quem nem token tem já foi barrado antes,
 * com 401, pelo authenticate.
 */
const AppError = require('../utils/AppError')
const { isAdminEmail } = require('../utils/admin')

module.exports = function requireAdmin(req, res, next) {
  if (!isAdminEmail(req.user?.email)) {
    return next(new AppError('Apenas administradores podem alterar o catálogo.', 403))
  }
  return next()
}
