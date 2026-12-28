/**
 * Controller de categorias: busca paginada, detalhe e escrita autenticada.
 *
 * Mesmo padrão dos demais controllers: validar antes do banco, responder
 * 201/204 nas escritas e deixar o errorHandler traduzir conflitos (nome ou
 * slug repetidos viram 409 pela unicidade no banco).
 */
const { Category } = require('../models')
const AppError = require('../utils/AppError')
const asyncHandler = require('../utils/asyncHandler')
const { parsePagination } = require('../utils/pagination')

// Campos que o parâmetro fields pode pedir na busca: lista fechada para não
// expor coluna interna nem deixar o cliente montar consulta arbitrária.
const allowedFields = new Set(['id', 'name', 'slug', 'use_in_menu'])

function parseId(value) {
  const id = Number(value)
  if (!Number.isInteger(id) || id < 1) throw new AppError('ID inválido.')
  return id
}

/**
 * Valida e normaliza o corpo de criação/atualização de categoria.
 *
 * Com partial=true (atualização), campo ausente significa "não mexer"; sem
 * ele (criação), name e slug são obrigatórios e use_in_menu assume false.
 * Só os campos conhecidos são devolvidos, então campo extra no corpo nunca
 * é gravado.
 */
function validateCategory(body, partial = false) {
  const values = {}
  for (const field of ['name', 'slug']) {
    if (body[field] === undefined && partial) continue
    if (typeof body[field] !== 'string' || !body[field].trim()) {
      throw new AppError(`O campo ${field} é obrigatório.`)
    }
    values[field] = body[field].trim()
  }
  if (values.name?.length > 100 || values.slug?.length > 120) {
    throw new AppError('Nome ou slug excede o tamanho máximo permitido.')
  }
  if (values.slug !== undefined && !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(values.slug)) {
    throw new AppError('O slug deve usar letras minúsculas, números e hífens.')
  }

  if (body.use_in_menu !== undefined) {
    if (typeof body.use_in_menu !== 'boolean') throw new AppError('O campo use_in_menu deve ser booleano.')
    values.use_in_menu = body.use_in_menu
  } else if (!partial) {
    values.use_in_menu = false
  }
  return values
}

/**
 * GET /v1/category/search — lista paginada { data, total, limit, page }.
 *
 * Aceita fields (subconjunto de colunas) e use_in_menu=true/false, que é
 * como o frontend monta o menu só com categorias visíveis. Ordenação por id
 * mantém a paginação estável entre chamadas.
 */
exports.search = asyncHandler(async (req, res) => {
  const { limit, page, offset } = parsePagination(req.query)
  const attributes = req.query.fields
    ? req.query.fields.split(',').map((field) => field.trim())
    : undefined

  if (attributes?.some((field) => !allowedFields.has(field))) {
    throw new AppError('O parâmetro fields contém campos inválidos.')
  }

  const where = {}
  if (req.query.use_in_menu !== undefined) {
    if (!['true', 'false'].includes(req.query.use_in_menu)) {
      throw new AppError('O parâmetro use_in_menu deve ser true ou false.')
    }
    where.use_in_menu = req.query.use_in_menu === 'true'
  }

  const result = await Category.findAndCountAll({
    where,
    attributes,
    limit,
    offset,
    order: [['id', 'ASC']],
  })
  return res.status(200).json({ data: result.rows, total: result.count, limit, page })
})

/** GET /v1/category/:id — uma categoria ou 404. */
exports.show = asyncHandler(async (req, res) => {
  const category = await Category.findByPk(parseId(req.params.id))
  if (!category) throw new AppError('Categoria não encontrada.', 404)
  return res.status(200).json(category)
})

/** POST /v1/category — cria categoria (autenticado) e responde 201. */
exports.create = asyncHandler(async (req, res) => {
  const category = await Category.create(validateCategory(req.body))
  return res.status(201).json(category)
})

/**
 * PUT /v1/category/:id — atualização parcial (autenticado), responde 204.
 * Corpo sem nenhum campo válido é erro, para não fingir que atualizou.
 */
exports.update = asyncHandler(async (req, res) => {
  const category = await Category.findByPk(parseId(req.params.id))
  if (!category) throw new AppError('Categoria não encontrada.', 404)
  const updates = validateCategory(req.body, true)
  if (!Object.keys(updates).length) throw new AppError('Informe ao menos um campo para atualizar.')
  await category.update(updates)
  return res.status(204).end()
})

/**
 * DELETE /v1/category/:id — remove categoria (autenticado), responde 204.
 * Se houver produtos vinculados, a chave estrangeira barra e vira 409.
 */
exports.remove = asyncHandler(async (req, res) => {
  const category = await Category.findByPk(parseId(req.params.id))
  if (!category) throw new AppError('Categoria não encontrada.', 404)
  await category.destroy()
  return res.status(204).end()
})
