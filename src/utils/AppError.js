/**
 * Erro esperado da aplicação, com status HTTP próprio.
 *
 * Controllers lançam AppError para regras de negócio e validação (ex.: 404
 * não encontrado, 403 sem permissão) e o errorHandler transforma em resposta
 * JSON. Separar de Error comum permite distinguir "erro do cliente" de
 * "falha interna" sem espalhar res.status(...) pelos controllers.
 */
class AppError extends Error {
  constructor(message, statusCode = 400) {
    super(message)
    this.statusCode = statusCode
  }
}

module.exports = AppError
