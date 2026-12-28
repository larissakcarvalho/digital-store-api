/**
 * Interpreta e valida limit/page das buscas paginadas.
 *
 * Teto de 100 itens por página: antes, limit=-1 ("todos") e qualquer limit
 * gigante eram aceitos, e uma chamada pública forçava varredura + joins do
 * catálogo inteiro repetidamente (custo de banco/serverless, DoS barato).
 * limit=-1 continua aceito por compatibilidade com clientes antigos, mas
 * agora significa o teto (100), nunca a tabela inteira. Acima do teto é
 * 400, para quem consome perceber e paginar de verdade.
 */
const AppError = require('./AppError')

const MAX_LIMIT = 100
const MAX_PAGE = 10000

function parsePagination(query, defaultLimit = 12) {
  const rawLimit = query.limit === undefined ? defaultLimit : Number(query.limit)
  const page = query.page === undefined ? 1 : Number(query.page)

  if (!Number.isInteger(rawLimit) || (rawLimit < 1 && rawLimit !== -1) || rawLimit > MAX_LIMIT) {
    throw new AppError(`O parâmetro limit deve ser um inteiro entre 1 e ${MAX_LIMIT} (ou -1 para o teto).`)
  }
  if (!Number.isInteger(page) || page < 1 || page > MAX_PAGE) {
    throw new AppError('O parâmetro page deve ser um inteiro positivo.')
  }

  const limit = rawLimit === -1 ? MAX_LIMIT : rawLimit
  return { limit, page, offset: (page - 1) * limit }
}

module.exports = { parsePagination, MAX_LIMIT }
