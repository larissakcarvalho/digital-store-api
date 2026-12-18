/**
 * Tratador central de erros: toda falha vira JSON { message }.
 *
 * Centralizar aqui mantém um formato único de erro para o frontend e evita
 * cada controller montar sua resposta. Erros esperados (AppError) carregam
 * o próprio status; erros do Sequelize são traduzidos para status HTTP
 * coerentes (validação 400, unicidade/conflito 409) reaproveitando as
 * mensagens dos models. Erro 500 nunca expõe a mensagem interna para fora
 * (pode conter detalhe de banco/infra), mas é registrado no log do servidor.
 */
module.exports = (error, req, res, next) => {
  // Se a resposta já começou a ser enviada, não dá para trocá-la por um JSON
  // de erro: devolve ao Express para ele encerrar a conexão.
  if (res.headersSent) return next(error)

  let statusCode = error.statusCode || error.status || 500
  let message = statusCode >= 500 ? 'Erro interno do servidor.' : error.message

  if (error.name === 'SequelizeValidationError' || error.name === 'SequelizeUniqueConstraintError') {
    statusCode = error.name === 'SequelizeUniqueConstraintError' ? 409 : 400
    message = error.errors.map((item) => item.message).join(', ')
  } else if (error.name === 'SequelizeForeignKeyConstraintError') {
    statusCode = 409
    message = 'O recurso está relacionado a outros registros e não pode ser removido.'
  } else if (error instanceof SyntaxError && error.status === 400 && 'body' in error) {
    statusCode = 400
    message = 'O corpo da requisição contém JSON inválido.'
  }

  if (statusCode >= 500) console.error(error)
  return res.status(statusCode).json({ message })
}
