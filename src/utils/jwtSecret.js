/**
 * Acesso validado ao segredo que assina os tokens JWT.
 *
 * Antes, a conferência do JWT_SECRET só rodava na subida do servidor
 * tradicional (src/server.js); no caminho serverless da Vercel
 * (api/index.js) ninguém validava, e um segredo curto ou o placeholder do
 * .env.example assinaria tokens de verdade. Centralizar aqui faz login e
 * verificação de token passarem pela mesma régua em qualquer ambiente:
 * segredo ausente, curto ou com cara de placeholder derruba a operação de
 * autenticação com erro 500 genérico, sem derrubar a leitura pública do
 * catálogo, que não depende de segredo nenhum.
 */
const AppError = require('./AppError')

// Palavras típicas de valor de exemplo. Um segredo aleatório de verdade não
// contém nenhuma delas; o placeholder copiado do .env.example, sim.
const PLACEHOLDER = /troque|placeholder|change[-_ ]?me|example|exemplo/i

/**
 * Devolve o JWT_SECRET se ele for utilizável; lança AppError 500 se não for.
 *
 * A mensagem não revela o valor nem o motivo exato para fora (o errorHandler
 * troca qualquer 500 por texto genérico); o detalhe fica só no log.
 */
function getJwtSecret() {
  const secret = process.env.JWT_SECRET
  if (!secret || secret.length < 32 || PLACEHOLDER.test(secret)) {
    throw new AppError('JWT_SECRET ausente, curto ou ainda com valor de exemplo.', 500)
  }
  return secret
}

module.exports = { getJwtSecret }
