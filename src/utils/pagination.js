/**
 * Interpreta e valida limit/page das buscas paginadas.
 *
 * limit=-1 é a convenção da API para "todos os registros" (o frontend pede o
 * catálogo inteiro assim); nesse caso offset fica undefined para o Sequelize
 * não paginar. Valores não inteiros ou fora do intervalo são rejeitados com
 * 400 em vez de serem silenciosamente corrigidos, para quem consome perceber
 * o parâmetro errado.
 */
const AppError = require('./AppError')

function parsePagination(query, defaultLimit = 12) {
  const limit = query.limit === undefined ? defaultLimit : Number(query.limit)
  const page = query.page === undefined ? 1 : Number(query.page)

  if (!Number.isInteger(limit) || (limit < 1 && limit !== -1)) {
    throw new AppError('O parâmetro limit deve ser um inteiro positivo ou -1.')
  }
  if (!Number.isInteger(page) || page < 1) {
    throw new AppError('O parâmetro page deve ser um inteiro positivo.')
  }

  return {
    limit,
    page,
    offset: limit === -1 ? undefined : (page - 1) * limit,
  }
}

module.exports = { parsePagination }
