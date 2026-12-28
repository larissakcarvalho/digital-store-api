/**
 * Montagem da aplicação Express (sem abrir porta).
 *
 * Separar app de servidor permite reusar o mesmo app em três lugares: no
 * servidor local (src/server.js), na função serverless da Vercel
 * (api/index.js) e nos testes com supertest, sem subir porta nenhuma.
 * API demonstrativa de portfólio: usuários, categorias e produtos da loja.
 *
 * A ordem dos middlewares importa: CORS e JSON vêm antes das rotas, a rota
 * de "não encontrada" e o errorHandler vêm por último para capturarem o que
 * nenhuma rota tratou.
 */
require('dotenv').config()

const express = require('express')
const cors = require('cors')
const path = require('path')
const swaggerUi = require('swagger-ui-express')
const AppError = require('./utils/AppError')
const users = require('./routes/users')
const categories = require('./routes/categories')
const products = require('./routes/products')
const openapi = require('./docs/openapi')
const errorHandler = require('./middleware/errorHandler')

const app = express()
// Parser de query simples (sem objetos aninhados automáticos): os filtros de
// opção da busca de produtos (option[ID]=valor) são interpretados à mão no
// controller, com validação própria, em vez de confiar no parser estendido.
app.set('query parser', 'simple')
// Atrás do proxy da Vercel, req.ip só é o IP de quem chamou (e não o do
// proxy, igual para todo mundo) com trust proxy ligado: é esse IP que o
// rate limit de cadastro/login conta. Um salto só, o da plataforma.
// Só confia no X-Forwarded-For atrás de proxy conhecido (Vercel ou
// TRUST_PROXY=true explícito). Ligado sempre, rodando exposto direto o
// cabeçalho forjado trocaria o IP contado pelo rate limit e o anularia.
if (process.env.VERCEL || process.env.TRUST_PROXY === 'true') app.set('trust proxy', 1)
app.disable('x-powered-by')

// Cabeçalhos de segurança em toda resposta. A API só devolve JSON, então a
// CSP pode ser fechada (default-src 'none'); a página do Swagger é a única
// exceção e ganha uma CSP própria, restrita à própria origem.
app.use((req, res, next) => {
  res.set('X-Content-Type-Options', 'nosniff')
  res.set('Referrer-Policy', 'no-referrer')
  res.set('X-Frame-Options', 'DENY')
  res.set('Cross-Origin-Resource-Policy', 'same-site')
  if (req.path.startsWith('/api-docs')) {
    res.set('Content-Security-Policy', "default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; frame-ancestors 'none'; base-uri 'none'")
  } else {
    res.set('Content-Security-Policy', "default-src 'none'; frame-ancestors 'none'; base-uri 'none'")
  }
  next()
})
// Origens autorizadas no CORS, vindas de FRONTEND_URL (lista separada por
// vírgula) para o mesmo código servir o frontend local e o publicado sem
// liberar qualquer site. Requisições sem Origin (curl, testes, servidor a
// servidor) são aceitas porque CORS só protege navegadores.
const allowedOrigins = (process.env.FRONTEND_URL || 'http://localhost:5173')
  .split(',')
  .map((origin) => origin.trim())

app.use(cors({
  origin(origin, callback) {
    if (!origin || allowedOrigins.includes(origin)) return callback(null, true)
    return callback(new AppError('Origem não autorizada pelo CORS.', 403))
  },
}))
// Serve em /media as imagens enviadas em base64 e gravadas em uploads/
// (ver src/services/imageStorage.js). index:false impede listar a pasta.
app.use('/media', express.static(path.resolve(__dirname, '..', 'uploads'), {
  index: false,
  // nosniff + CSP sandbox: mesmo um arquivo disfarçado (ex.: GIF polyglot)
  // não é interpretado como HTML/script na origem da API.
  setHeaders(res) {
    res.set('X-Content-Type-Options', 'nosniff')
    res.set('Content-Security-Policy', "default-src 'none'; sandbox")
    res.set('Cross-Origin-Resource-Policy', 'cross-origin')
  },
}))
// Limite de 2 MB no corpo JSON: comporta imagem em base64 (que infla ~33%)
// sem aceitar payloads arbitrariamente grandes. O middleware seguinte exige
// que POST/PUT/PATCH tragam um objeto JSON, para os controllers poderem ler
// req.body.campo sem checar o tipo do corpo a cada rota.
app.use(express.json({ limit: '2mb' }))
app.use((req, res, next) => {
  if (
    ['POST', 'PUT', 'PATCH'].includes(req.method)
    && (!req.body || typeof req.body !== 'object' || Array.isArray(req.body))
  ) {
    return next(new AppError('O corpo da requisição deve ser um objeto JSON.'))
  }
  return next()
})

// Raiz informativa e health check: confirmam que a API está no ar e apontam
// para a documentação, sem tocar no banco.
app.get('/', (req, res) => res.status(200).json({
  name: 'Digital Store API',
  author: 'Larissa Carvalho',
  status: 'ok',
  docs: '/api-docs',
  health: '/health',
}))
app.get('/health', (req, res) => res.status(200).json({ status: 'ok' }))
// Swagger público é decisão de portfólio (recrutador explora a API sem
// login); SWAGGER_ENABLED=false desliga docs e especificação em produção
// sem mexer no código, caso a decisão mude.
if (process.env.SWAGGER_ENABLED !== 'false') {
  app.get('/api-docs.json', (req, res) => res.status(200).json(openapi))
  // Documentação interativa (Swagger UI) e a especificação OpenAPI em JSON,
  // geradas a partir de src/docs/openapi.js.
  app.use('/api-docs', swaggerUi.serve, swaggerUi.setup(openapi))
}
// Rotas versionadas em /v1: uma futura quebra de contrato pode nascer em
// /v2 sem derrubar quem já consome esta versão (o frontend da loja).
app.use('/v1/user', users)
app.use('/v1/category', categories)
app.use('/v1/product', products)

app.use((req, res, next) => {
// Qualquer caminho que não casou com rota nenhuma vira 404 no mesmo formato
// de erro do resto da API, em vez da página HTML padrão do Express.
  next(new AppError('Rota não encontrada.', 404))
})
app.use(errorHandler)

module.exports = app
