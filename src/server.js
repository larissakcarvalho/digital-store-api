/**
 * Servidor HTTP para execução local/tradicional (npm start, npm run dev).
 *
 * Na Vercel quem recebe as requisições é api/index.js; aqui o processo abre
 * a porta, confere a configuração mínima e só então aceita tráfego.
 */
require('dotenv').config()

const app = require('./app')
const { sequelize } = require('./models')
const { getJwtSecret } = require('./utils/jwtSecret')

const port = Number(process.env.PORT || 3000)

/**
 * Sobe a API falhando cedo se a configuração estiver errada.
 *
 * JWT_SECRET curto ou ausente derruba a subida porque assinar tokens com
 * segredo fraco comprometeria a autenticação inteira. A conexão com o banco
 * é testada (authenticate) antes do listen para o processo não parecer
 * saudável sem conseguir responder às rotas que usam o banco.
 */
async function start() {
  // Mesma régua do caminho serverless (src/utils/jwtSecret.js): ausente,
  // curto ou placeholder derruba a subida antes de aceitar tráfego.
  getJwtSecret()
  await sequelize.authenticate()
  const server = app.listen(port, () => {
    console.log(`Digital Store API disponível em http://localhost:${port}`)
  })

  // Encerramento gracioso em Ctrl+C (SIGINT) e parada do provedor (SIGTERM):
  // para de aceitar requisições, fecha a conexão com o banco e só então sai,
  // em vez de cortar requisições no meio.
  const shutdown = async () => {
    server.close(async () => {
      await sequelize.close()
      process.exit(0)
    })
  }
  process.on('SIGINT', shutdown)
  process.on('SIGTERM', shutdown)
}

start().catch((error) => {
  console.error('Não foi possível iniciar a API:', error.message)
  process.exitCode = 1
})
