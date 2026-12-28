/**
 * Controller de produtos: busca pública filtrada e escrita autenticada.
 *
 * É o controller mais complexo porque produto é um agregado: além dos campos
 * próprios, ele carrega categorias (muitos-para-muitos), imagens e opções
 * com valores. As escritas rodam em transação para produto, vínculos,
 * imagens e opções entrarem juntos ou não entrarem; arquivos de imagem
 * gravados no caminho são apagados se a transação falhar.
 *
 * Leitura pública só enxerga produto habilitado (enabled=true): cadastrar
 * desabilitado é a forma de preparar um produto sem publicar. A resposta é
 * montada por serializeProduct num formato estável, independente de como o
 * Sequelize devolve as associações.
 */
const { Op } = require('sequelize')
const {
  Category,
  Product,
  ProductImage,
  ProductOption,
  ProductOptionValue,
  sequelize,
} = require('../models')
const AppError = require('../utils/AppError')
const asyncHandler = require('../utils/asyncHandler')
const { parsePagination } = require('../utils/pagination')
const { prepareImages, removePreparedImages, removeStoredImages } = require('../services/imageStorage')

// Tetos de validação: sem eles, valor fora do DECIMAL(10,2)/INT virava erro
// de banco (500) e um admin criava milhares de linhas numa transação só.
const MAX_PRICE = 99999999.99
const MAX_STOCK = 1000000
const SLUG_PATTERN = /^[a-z0-9]+(?:-[a-z0-9]+)*$/

// Campos do produto que o parâmetro fields pode pedir na busca (além de
// category_ids, images e options, tratados na serialização). Lista fechada
// para o cliente não montar consulta arbitrária nem expor coluna interna.
const productFields = [
  'id', 'enabled', 'name', 'slug', 'use_in_menu', 'stock', 'description',
  'price', 'price_with_discount', 'created_at', 'updated_at',
]
// Associações sempre carregadas junto do produto, para a resposta vir
// completa numa consulta só. through sem atributos esconde as colunas da
// tabela de junção; os valores das opções vêm separados (separate) e
// ordenados por id para a ordem de exibição ser a ordem cadastrada.
const associations = [
  { model: Category, as: 'categories', through: { attributes: [] } },
  { model: ProductImage, as: 'images' },
  {
    model: ProductOption,
    as: 'options',
    include: [{
      model: ProductOptionValue,
      as: 'optionValues',
      attributes: ['value'],
      separate: true,
      order: [['id', 'ASC']],
    }],
  },
]

/**
 * Converte o id da URL para inteiro positivo ou rejeita com 400.
 */
function parseId(value) {
  const id = Number(value)
  if (!Number.isInteger(id) || id < 1) throw new AppError('ID inválido.')
  return id
}

/**
 * Valida id referenciado no corpo/query (categoria, imagem, opção).
 *
 * Aceita número ou texto numérico porque ids chegam dos dois jeitos (JSON e
 * query string); qualquer outra coisa é 400 indicando o campo culpado.
 */
function parseReferenceId(value, field) {
  if (
    !['number', 'string'].includes(typeof value)
    || String(value).trim() === ''
    || !Number.isInteger(Number(value))
    || Number(value) < 1
  ) {
    throw new AppError(`O ID informado em ${field} é inválido.`)
  }
  return Number(value)
}

/**
 * Valida número não negativo (preços), aceitando texto numérico.
 * Rejeita vazio, texto não numérico e negativo antes de chegar ao banco.
 */
function parseNonNegativeNumber(value, field, max = MAX_PRICE) {
  if (
    !['number', 'string'].includes(typeof value)
    || String(value).trim() === ''
    || !Number.isFinite(Number(value))
    || Number(value) < 0
    || Number(value) > max
  ) {
    throw new AppError(`O campo ${field} deve ser um número entre 0 e ${max}.`)
  }
  return Number(value)
}

/**
 * Valida lista de ids e remove duplicados, preservando a ordem.
 * Duplicado em category_ids, por exemplo, não deve virar vínculo repetido
 * nem fazer a conferência de existência falhar.
 */
function parseIds(value, field) {
  if (!Array.isArray(value) || value.length > 50) {
    throw new AppError(`O campo ${field} deve ser uma lista de IDs válidos.`)
  }
  return [...new Set(value.map((id) => parseReferenceId(id, field)))]
}

/**
 * Normaliza o radius da opção para inteiro de pixels.
 * Aceita o formato do projeto-base ("3px") além do número puro; ausente é 0.
 */
function parseRadius(radius) {
  if (radius === undefined) return 0
  if (!['number', 'string'].includes(typeof radius) || String(radius).trim() === '') {
    throw new AppError('O radius deve ser um inteiro não negativo.')
  }
  const parsed = Number(String(radius).replace(/px$/i, ''))
  if (!Number.isInteger(parsed) || parsed < 0 || parsed > 1000) throw new AppError('O radius deve ser um inteiro entre 0 e 1000.')
  return parsed
}

/**
 * Valida e normaliza as opções enviadas (tamanho, cor etc.).
 *
 * Três intenções possíveis por item: deleted=true remove a opção existente;
 * item com id em atualização parcial altera só os campos enviados; item sem
 * id cria opção nova, exigindo título e ao menos um valor. values e o alias
 * value são aceitos por compatibilidade; valores repetidos são deduplicados
 * e limitados a 255 caracteres, o tamanho da coluna. Atualização sem nenhum
 * campo é erro, para não fingir que alterou algo.
 */
function normalizeOptions(options, partial = false) {
  if (options === undefined) return undefined
  if (!Array.isArray(options) || options.length > 20) throw new AppError('O campo options deve ser uma lista de até 20 itens.')

  return options.map((option) => {
    if (option?.deleted === true) {
      return { id: parseReferenceId(option.id, 'options'), deleted: true }
    }
    if (partial && option?.id !== undefined) {
      const updates = { id: parseReferenceId(option.id, 'options'), deleted: false }
      if (option.title !== undefined) {
        if (typeof option.title !== 'string' || !option.title.trim()) throw new AppError('O título da opção não pode ser vazio.')
        if (option.title.trim().length > 100) throw new AppError('O título da opção excede 100 caracteres.')
        updates.title = option.title.trim()
      }
      if (option.shape !== undefined) {
        if (!['square', 'circle'].includes(option.shape)) throw new AppError('Formato de opção inválido.')
        updates.shape = option.shape
      }
      if (option.radius !== undefined) updates.radius = parseRadius(option.radius)
      if (option.type !== undefined) {
        if (!['text', 'color'].includes(option.type)) throw new AppError('Tipo de opção inválido.')
        updates.type = option.type
      }
      const values = option.values ?? option.value
      if (values !== undefined) {
        if (!Array.isArray(values) || !values.length || values.some((value) => typeof value !== 'string' || !value.trim())) {
          throw new AppError('Os valores da opção devem ser uma lista de textos.')
        }
        if (values.length > 100 || values.some((value) => value.trim().length > 255)) {
          throw new AppError('Cada opção aceita até 100 valores de até 255 caracteres.')
        }
        updates.values = [...new Set(values.map((value) => value.trim()))]
      }
      if (Object.keys(updates).length === 2) throw new AppError('Informe campos para atualizar a opção.')
      return updates
    }
    if (!option || typeof option.title !== 'string' || !option.title.trim()) {
      throw new AppError('Cada opção precisa informar um título.')
    }
    if (option.title.trim().length > 100) throw new AppError('O título da opção excede 100 caracteres.')
    const values = option.values ?? option.value
    if (!Array.isArray(values) || !values.length || values.some((value) => typeof value !== 'string' || !value.trim())) {
      throw new AppError(`A opção ${option.title} precisa conter uma lista de valores.`)
    }
    if (values.length > 100 || values.some((value) => value.trim().length > 255)) {
      throw new AppError('Cada opção aceita até 100 valores de até 255 caracteres.')
    }
    const shape = option.shape || 'square'
    const type = option.type || 'text'
    if (!['square', 'circle'].includes(shape) || !['text', 'color'].includes(type)) {
      throw new AppError('Formato ou tipo de opção inválido.')
    }
    return {
      id: option.id,
      deleted: option.deleted === true,
      title: option.title.trim(),
      shape,
      radius: parseRadius(option.radius),
      type,
      values: [...new Set(values.map((value) => value.trim()))],
    }
  })
}

/**
 * Valida e normaliza as imagens enviadas.
 *
 * deleted=true remove; item só com id mantém a imagem como está; item com
 * content é imagem nova ou substituta, cujo conteúdo (URL, caminho ou
 * base64) é tratado depois por imageStorage.prepareImages.
 */
function normalizeImages(images) {
  if (images === undefined) return undefined
  if (!Array.isArray(images) || images.length > 20) throw new AppError('O campo images deve ser uma lista de até 20 itens.')
  return images.map((image) => {
    if (!image || typeof image !== 'object') throw new AppError('Cada imagem deve ser um objeto válido.')
    if (image.deleted === true) {
      return { id: parseReferenceId(image.id, 'images'), deleted: true }
    }
    if (image.id !== undefined && image.content === undefined) {
      const id = parseReferenceId(image.id, 'images')
      return { id, deleted: false }
    }
    if (typeof image.content !== 'string' || !image.content.trim()) {
      throw new AppError('Cada imagem precisa informar o campo content.')
    }
    if (image.type !== undefined && typeof image.type !== 'string') {
      throw new AppError('O tipo da imagem deve ser um texto.')
    }
    return {
      id: image.id,
      deleted: false,
      content: image.content.trim(),
      type: image.type,
    }
  })
}

/**
 * Valida e normaliza o corpo de criação/atualização de produto.
 *
 * Na criação, name, slug e price são obrigatórios e os demais campos ganham
 * padrão seguro (desabilitado, estoque 0, sem desconto, sem categorias). Na
 * atualização parcial, campo ausente significa "não mexer" — inclusive
 * category_ids/images/options, que só são sincronizados quando enviados.
 * Só campos conhecidos são devolvidos: campo extra no corpo nunca é gravado.
 */
function validateProduct(body, partial = false) {
  const values = {}
  const required = ['name', 'slug', 'price']
  for (const field of required) {
    if (body[field] === undefined && partial) continue
    if (field === 'price') {
      values.price = parseNonNegativeNumber(body.price, field)
    } else {
      if (typeof body[field] !== 'string' || !body[field].trim()) {
        throw new AppError(`O campo ${field} é obrigatório.`)
      }
      values[field] = body[field].trim()
    }
  }
  if (values.name?.length > 160 || values.slug?.length > 180) {
    throw new AppError('Nome ou slug excede o tamanho máximo permitido.')
  }
  if (values.slug !== undefined && !SLUG_PATTERN.test(values.slug)) {
    throw new AppError('O slug deve usar letras minúsculas, números e hífens.')
  }

  for (const field of ['enabled', 'use_in_menu']) {
    if (body[field] !== undefined) {
      if (typeof body[field] !== 'boolean') throw new AppError(`O campo ${field} deve ser booleano.`)
      values[field] = body[field]
    } else if (!partial && field === 'enabled') {
      values.enabled = false
    }
  }

  if (body.stock !== undefined) {
    if (
      !['number', 'string'].includes(typeof body.stock)
      || String(body.stock).trim() === ''
      || !Number.isInteger(Number(body.stock))
      || Number(body.stock) < 0
      || Number(body.stock) > MAX_STOCK
    ) {
      throw new AppError(`O campo stock deve ser um inteiro entre 0 e ${MAX_STOCK}.`)
    }
    values.stock = Number(body.stock)
  } else if (!partial) {
    values.stock = 0
  }

  if (body.description !== undefined) {
    if (typeof body.description !== 'string' || body.description.length > 5000) {
      throw new AppError('O campo description deve ser texto de até 5000 caracteres.')
    }
    values.description = body.description
  } else if (!partial) {
    values.description = null
  }

  if (body.price_with_discount !== undefined) {
    values.price_with_discount = parseNonNegativeNumber(body.price_with_discount, 'price_with_discount')
  } else if (!partial) {
    values.price_with_discount = 0
  }

  if (body.category_ids !== undefined) values.category_ids = parseIds(body.category_ids, 'category_ids')
  else if (!partial) values.category_ids = []
  // Desconto maior que o preço é erro de cadastro, não promoção: barra na
  // API (antes só o front barrava). Na atualização parcial com um campo só,
  // a conferência final acontece no controller contra o valor salvo.
  if (
    values.price !== undefined
    && values.price_with_discount !== undefined
    && values.price_with_discount > values.price
  ) {
    throw new AppError('O preço com desconto não pode ser maior que o preço.')
  }
  values.images = normalizeImages(body.images)
  values.options = normalizeOptions(body.options, partial)
  return values
}

/**
 * Forma pública de uma opção: valores como lista simples de textos,
 * na ordem cadastrada, sem expor a tabela de valores.
 */
function serializeOption(option) {
  return {
    id: option.id,
    title: option.title,
    shape: option.shape,
    radius: option.radius,
    type: option.type,
    values: (option.optionValues || []).map((item) => item.value),
  }
}

/**
 * Forma pública do produto, no contrato que o frontend consome.
 *
 * Preços DECIMAL do MySQL chegam como texto e são convertidos para número;
 * categorias viram só os ids; imagens desabilitadas ficam de fora e cada
 * imagem expõe content (o caminho/URL), não a coluna path. Com fields, a
 * resposta traz só os campos pedidos (validados contra a lista permitida).
 */
function serializeProduct(product, fields) {
  const data = product.toJSON()
  const result = {
    id: data.id,
    enabled: data.enabled,
    name: data.name,
    slug: data.slug,
    use_in_menu: data.use_in_menu,
    stock: data.stock,
    description: data.description,
    price: Number(data.price),
    price_with_discount: Number(data.price_with_discount),
    category_ids: (data.categories || []).map((category) => category.id),
    images: (data.images || []).filter((image) => image.enabled).map((image) => ({
      id: image.id,
      content: image.path,
    })),
    options: (data.options || []).map(serializeOption),
    created_at: data.createdAt,
    updated_at: data.updatedAt,
  }
  if (!fields) return result
  const allowed = new Set([...productFields, 'category_ids', 'images', 'options'])
  const invalid = fields.find((field) => !allowed.has(field))
  if (invalid) throw new AppError(`Campo inválido no parâmetro fields: ${invalid}.`)
  return Object.fromEntries(fields.map((field) => [field, result[field]]))
}

/**
 * Sincroniza filhos simples do produto (imagens) dentro da transação.
 *
 * Item com id precisa pertencer a este produto — id de outro produto é erro,
 * para ninguém alterar imagem alheia chutando ids. Item sem id é criado;
 * deleted=true remove. Filhos não mencionados são preservados: a atualização
 * é parcial também nas listas.
 */
async function syncChildren(model, productId, items, transaction, fields) {
  // Caminhos de arquivo que deixam de ser referenciados (imagem excluída ou
  // substituída): o controller apaga os arquivos DEPOIS do commit, para a
  // imagem "excluída" não continuar acessível em /media nem virar órfã.
  const removedPaths = []
  if (!items) return removedPaths
  const current = await model.findAll({ where: { product_id: productId }, transaction })
  const currentById = new Map(current.map((item) => [item.id, item]))

  for (const item of items) {
    if (item.id !== undefined) {
      const existing = currentById.get(Number(item.id))
      if (!existing) throw new AppError('Uma imagem ou opção informada não pertence a este produto.')
      currentById.delete(Number(item.id))
      if (item.deleted) {
        if (existing.path) removedPaths.push(existing.path)
        await existing.destroy({ transaction })
      } else if (Object.keys(fields(item)).length) {
        if (existing.path && fields(item).path && fields(item).path !== existing.path) {
          removedPaths.push(existing.path)
        }
        await existing.update(fields(item), { transaction })
      }
    } else if (!item.deleted) {
      await model.create({ product_id: productId, ...fields(item) }, { transaction })
    }
  }
  return removedPaths
}

/**
 * Sincroniza opções e seus valores dentro da transação.
 *
 * Mantém as duas representações dos valores em dia: o texto separado por
 * vírgula em product_options.values (compatibilidade) e as linhas de
 * product_option_values (onde a busca filtra). Ao trocar os valores, as
 * linhas antigas são apagadas e recriadas na nova ordem. Mesma regra de
 * posse do syncChildren: opção de outro produto é erro.
 */
async function syncOptions(productId, options, transaction) {
  if (!options) return
  const current = await ProductOption.findAll({ where: { product_id: productId }, transaction })
  const currentById = new Map(current.map((option) => [option.id, option]))

  for (const option of options) {
    const { values, id, deleted, ...attributes } = option
    if (id !== undefined) {
      const existing = currentById.get(Number(id))
      if (!existing) throw new AppError('Uma imagem ou opção informada não pertence a este produto.')
      currentById.delete(Number(id))
      if (deleted) {
        await existing.destroy({ transaction })
      } else {
        const updates = { ...attributes }
        if (values !== undefined) {
          updates.values = values.join(',')
        }
        if (Object.keys(updates).length) await existing.update(updates, { transaction })
        if (values !== undefined) {
          await ProductOptionValue.destroy({ where: { option_id: existing.id }, transaction })
          await ProductOptionValue.bulkCreate(
            values.map((value) => ({ option_id: existing.id, value })),
            { transaction },
          )
        }
      }
    } else if (!deleted) {
      const created = await ProductOption.create(
        { product_id: productId, ...attributes, values: values.join(',') },
        { transaction },
      )
      await ProductOptionValue.bulkCreate(
        values.map((value) => ({ option_id: created.id, value })),
        { transaction },
      )
    }
  }
}

/**
 * GET /v1/product/search — busca pública paginada de produtos habilitados.
 *
 * Filtros combináveis: match (texto em nome/descrição), price-range
 * (mínimo-máximo), category_ids (produto em qualquer uma delas) e
 * option[ID]=valor1,valor2 para filtrar por valores de uma opção; vários
 * filtros de opção diferentes se combinam com E (o produto precisa atender
 * a todos), enquanto valores do mesmo filtro se combinam com OU.
 */
exports.search = asyncHandler(async (req, res) => {
  const { limit, page, offset } = parsePagination(req.query)
  const where = { enabled: true }
  const include = associations.map((association) => ({ ...association }))

  if (req.query.match !== undefined) {
    const match = String(req.query.match).trim()
    if (!match || match.length > 100) throw new AppError('O parâmetro match deve ter entre 1 e 100 caracteres.')
    // Escapa os curingas do LIKE: buscar "%" é buscar o caractere, não
    // "qualquer coisa" (antes, match=% listava o catálogo inteiro).
    const escaped = match.replace(/[\\%_]/g, (char) => `\\${char}`)
    where[Op.or] = [
      { name: { [Op.like]: `%${escaped}%` } },
      { description: { [Op.like]: `%${escaped}%` } },
    ]
  }

  if (req.query['price-range'] !== undefined) {
    const range = String(req.query['price-range']).match(/^(\d+(?:\.\d+)?)-(\d+(?:\.\d+)?)$/)
    if (!range || Number(range[1]) > Number(range[2])) throw new AppError('O parâmetro price-range deve ter o formato mínimo-máximo.')
    where.price = { [Op.between]: [Number(range[1]), Number(range[2])] }
  }

  if (req.query.category_ids !== undefined) {
    const categoryIds = parseIds(String(req.query.category_ids).split(','), 'category_ids')
    include[0].where = { id: { [Op.in]: categoryIds } }
    include[0].required = true
  }

  // Os filtros de opção podem chegar em formatos diferentes conforme o
  // cliente monta a query (option[10]=P literal, option como lista ou como
  // objeto): aqui todos são reduzidos a pares [idDaOpção, valores].
  const optionFilterEntries = Object.entries(req.query).flatMap(([key, rawValues]) => {
    const literalMatch = key.match(/^option\[(\d+)\]$/)
    if (literalMatch) return [[literalMatch[1], rawValues]]
    if (key === 'option' && Array.isArray(rawValues)) {
      return rawValues.flatMap((value, index) => (
        value === undefined ? [] : [[String(index), value]]
      ))
    }
    if (key === 'option' && rawValues && typeof rawValues === 'object' && !Array.isArray(rawValues)) {
      return Object.entries(rawValues)
    }
    return []
  })
  const optionFilters = optionFilterEntries.map(([rawId, rawValues]) => {
      const optionId = parseReferenceId(rawId, 'option')
      const candidates = Array.isArray(rawValues) ? rawValues : [rawValues]
      const values = [...new Set(candidates.flatMap((candidate) => {
        if (typeof candidate !== 'string') throw new AppError('Os filtros de opção devem conter textos.')
        return candidate.split(',').map((value) => value.trim()).filter(Boolean)
      }))]
      if (!values.length) throw new AppError('Informe pelo menos um valor para filtrar a opção.')
      if (values.some((value) => value.length > 255)) {
        throw new AppError('Cada valor do filtro de opção deve ter no máximo 255 caracteres.')
      }
      return { optionId, values }
    })
  // Cada filtro de opção vira uma subconsulta de ids de produto que têm
  // aquela opção com um dos valores pedidos. Id e valores vão como
  // replacements (bind do driver), nunca interpolados no SQL montado à mão.
  const replacements = {}
  if (optionFilters.length) {
    where[Op.and] = optionFilters.map(({ optionId, values }, index) => {
      replacements[`optionId${index}`] = optionId
      replacements[`optionValues${index}`] = values
      const productIds = sequelize.literal(
        '(SELECT po.product_id FROM product_options AS po '
        + 'INNER JOIN product_option_values AS pov ON pov.option_id = po.id '
        + `WHERE po.id = :optionId${index} AND pov.value IN (:optionValues${index}))`,
      )
      return sequelize.where(sequelize.col('Product.id'), { [Op.in]: productIds })
    })
  }

  const fields = req.query.fields
    ? String(req.query.fields).split(',').map((field) => field.trim())
    : undefined
  const allowedFields = new Set([...productFields, 'category_ids', 'images', 'options'])
  const invalidField = fields?.find((field) => !allowedFields.has(field))
  if (invalidField) throw new AppError(`Campo inválido no parâmetro fields: ${invalidField}.`)
  const result = await Product.findAndCountAll({
    where,
    include,
    // distinct porque os JOINs com categorias/imagens/opções multiplicam
    // linhas: sem ele, total e paginação contariam o mesmo produto várias
    // vezes.
    distinct: true,
    limit,
    offset,
    order: [['id', 'ASC']],
    replacements,
  })
  return res.status(200).json({
    data: result.rows.map((product) => serializeProduct(product, fields)),
    total: result.count,
    limit,
    page,
  })
})

/**
 * GET /v1/product/:id — detalhe público; produto desabilitado responde 404,
 * como se não existisse, para não vazar cadastro ainda não publicado.
 */
exports.show = asyncHandler(async (req, res) => {
  const product = await Product.findOne({
    where: { id: parseId(req.params.id), enabled: true },
    include: associations,
  })
  if (!product) throw new AppError('Produto não encontrado.', 404)
  return res.status(200).json(serializeProduct(product))
})

/**
 * GET /v1/product/admin — lista completa para a área administrativa
 * (autenticado + admin na rota), incluindo produtos ocultos.
 *
 * Sem ela, o admin listava pela busca pública (só enabled=true) e produto
 * oculto desaparecia da interface sem como reabilitar, editar ou excluir.
 * Mesma paginação com teto e mesmo formato da busca pública.
 */
exports.adminSearch = asyncHandler(async (req, res) => {
  const { limit, page, offset } = parsePagination(req.query)
  const result = await Product.findAndCountAll({
    include: associations,
    distinct: true,
    limit,
    offset,
    order: [['id', 'ASC']],
  })
  res.set('Cache-Control', 'no-store')
  return res.status(200).json({
    data: result.rows.map((product) => serializeProduct(product)),
    total: result.count,
    limit,
    page,
  })
})

/**
 * POST /v1/product — cria produto completo (autenticado), responde 201.
 *
 * Fluxo: valida, prepara as imagens (grava base64 em disco), e dentro de uma
 * transação cria o produto, confere se todas as categorias existem, vincula
 * categorias, imagens e opções e relê o produto montado para responder.
 * Qualquer falha desfaz a transação e apaga os arquivos recém-gravados,
 * para não sobrar produto pela metade nem imagem órfã.
 */
exports.create = asyncHandler(async (req, res) => {
  const values = validateProduct(req.body)
  let preparedImages = { images: values.images, createdFiles: [] }
  const transaction = await sequelize.transaction()
  try {
    preparedImages = await prepareImages(values.images)
    values.images = preparedImages.images
    const { category_ids: categoryIds, images, options, ...attributes } = values
    const product = await Product.create(attributes, { transaction })
    if (categoryIds.length) {
      const categories = await Category.findAll({ where: { id: categoryIds }, transaction })
      if (categories.length !== categoryIds.length) throw new AppError('Uma ou mais categorias não existem.')
      await product.setCategories(categories, { transaction })
    }
    await syncChildren(ProductImage, product.id, images, transaction, (image) => ({ path: image.path, enabled: true }))
    await syncOptions(product.id, options, transaction)
    const created = await Product.findByPk(product.id, { include: associations, transaction })
    const response = serializeProduct(created)
    await transaction.commit()
    return res.status(201).json(response)
  } catch (error) {
    await transaction.rollback()
    try {
      await removePreparedImages(preparedImages)
    } catch (cleanupError) {
      console.error('Não foi possível remover imagens após falha ao criar produto:', cleanupError)
    }
    throw error
  }
})

/**
 * PUT /v1/product/:id — atualização parcial (autenticado), responde 204.
 *
 * Só mexe no que foi enviado: campos próprios, categorias (a lista enviada
 * substitui os vínculos), imagens e opções (sincronizadas por id, com
 * deleted para remover). Corpo sem nada para atualizar é erro. Mesma
 * disciplina transacional da criação, incluindo apagar arquivos novos se
 * algo falhar.
 */
exports.update = asyncHandler(async (req, res) => {
  const id = parseId(req.params.id)
  const values = validateProduct(req.body, true)
  const { category_ids: categoryIdUpdates, images: imageUpdates, options: optionUpdates, ...attributeUpdates } = values
  if (
    !Object.keys(attributeUpdates).length
    && categoryIdUpdates === undefined
    && imageUpdates === undefined
    && optionUpdates === undefined
  ) {
    throw new AppError('Informe ao menos um campo para atualizar.')
  }
  let preparedImages = { images: values.images, createdFiles: [] }
  const transaction = await sequelize.transaction()
  try {
    preparedImages = await prepareImages(values.images)
    values.images = preparedImages.images
    const product = await Product.findByPk(id, { transaction })
    if (!product) throw new AppError('Produto não encontrado.', 404)
    const { category_ids: categoryIds, images, options, ...attributes } = values
    // Desconto efetivo (novo ou salvo) nunca maior que o preço efetivo.
    const effectivePrice = attributes.price ?? Number(product.price)
    const effectiveDiscount = attributes.price_with_discount ?? Number(product.price_with_discount)
    if (effectiveDiscount > effectivePrice) {
      throw new AppError('O preço com desconto não pode ser maior que o preço.')
    }
    if (Object.keys(attributes).length) await product.update(attributes, { transaction })
    if (categoryIds !== undefined) {
      const categories = await Category.findAll({ where: { id: categoryIds }, transaction })
      if (categories.length !== categoryIds.length) throw new AppError('Uma ou mais categorias não existem.')
      await product.setCategories(categories, { transaction })
    }
    const removedImagePaths = await syncChildren(ProductImage, id, images, transaction, (image) => ({
      ...(image.path !== undefined ? { path: image.path } : {}),
      ...(image.path !== undefined ? { enabled: true } : {}),
    }))
    await syncOptions(id, options, transaction)
    await transaction.commit()
    // Só depois do commit: apagar antes deixaria o produto apontando para
    // arquivo inexistente se a transação falhasse. Falha aqui é só log —
    // a escrita já valeu; o arquivo vira órfão, não erro para o cliente.
    try {
      await removeStoredImages(removedImagePaths)
    } catch (cleanupError) {
      console.error('Não foi possível remover imagens substituídas/excluídas:', cleanupError)
    }
    return res.status(204).end()
  } catch (error) {
    await transaction.rollback()
    try {
      await removePreparedImages(preparedImages)
    } catch (cleanupError) {
      console.error('Não foi possível remover imagens após falha ao atualizar produto:', cleanupError)
    }
    throw error
  }
})

/**
 * DELETE /v1/product/:id — remove o produto (autenticado), responde 204.
 * Imagens, opções, valores e vínculos somem junto pelo CASCADE do banco.
 */
exports.remove = asyncHandler(async (req, res) => {
  const product = await Product.findByPk(parseId(req.params.id))
  if (!product) throw new AppError('Produto não encontrado.', 404)
  // Coleta os arquivos antes: o CASCADE apaga as linhas, mas não os
  // arquivos em uploads/ — sem isto, a imagem excluída continuava
  // acessível em /media para quem tinha a URL.
  const images = await ProductImage.findAll({ where: { product_id: product.id } })
  await product.destroy()
  try {
    await removeStoredImages(images.map((image) => image.path))
  } catch (cleanupError) {
    console.error('Não foi possível remover imagens do produto excluído:', cleanupError)
  }
  return res.status(204).end()
})
