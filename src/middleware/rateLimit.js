/**
 * Limite de requisições por IP (rate limit) para cadastro e login.
 *
 * Sem limite, essas rotas aceitavam tentativas infinitas: testar senhas em
 * massa (credential stuffing) e forçar o bcrypt de custo 12 até virar custo
 * de computação para o servidor. A janela é fixa e simples de propósito:
 * conta as requisições de cada IP e responde 429 quando passa do teto.
 *
 * A contagem fica na memória do processo. Na Vercel cada instância
 * serverless tem a sua, então o limite é por instância e não global: é uma
 * barreira de melhor esforço contra abuso óbvio, não uma garantia exata.
 * Para uma loja de verdade, o passo seguinte seria um contador
 * compartilhado (ex.: Redis); para esta API demonstrativa, isto fecha o
 * buraco sem adicionar dependência nem serviço novo.
 */
const AppError = require('../utils/AppError')

/**
 * Cria um middleware que aceita no máximo `max` requisições por IP a cada
 * `windowMs` milissegundos. `message` é o texto devolvido no 429.
 */
function rateLimit({ windowMs, max, message }) {
  // ip -> { count, resetAt }: quando a janela vence, a contagem recomeça.
  const hits = new Map()

  return function rateLimitMiddleware(req, res, next) {
    const now = Date.now()
    const ip = req.ip || req.socket?.remoteAddress || 'desconhecido'
    const entry = hits.get(ip)

    if (!entry || entry.resetAt <= now) {
      hits.set(ip, { count: 1, resetAt: now + windowMs })
      return next()
    }

    entry.count += 1
    if (entry.count > max) {
      // Retry-After diz ao cliente honesto quando tentar de novo, em
      // segundos, sem revelar mais nada sobre o limite.
      res.set('Retry-After', String(Math.ceil((entry.resetAt - now) / 1000)))
      return next(new AppError(message, 429))
    }
    return next()
  }
}

module.exports = rateLimit
