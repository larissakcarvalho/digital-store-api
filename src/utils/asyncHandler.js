/**
 * Envolve handlers async para erros virarem next(error).
 *
 * O Express 4 não captura rejeições de funções async sozinho: sem este
 * invólucro, um throw dentro de um controller viraria requisição pendurada
 * em vez de resposta de erro. Com ele, os controllers podem simplesmente
 * lançar AppError e deixar o errorHandler responder.
 */
module.exports = (handler) => (req, res, next) =>
  Promise.resolve(handler(req, res, next)).catch(next)
