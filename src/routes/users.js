/**
 * Rotas de usuário (/v1/user).
 *
 * Cadastro e emissão de token são públicos (é assim que se entra), mas com
 * limite de tentativas por IP: sem ele, dava para testar senhas em massa e
 * forçar o bcrypt sem parar. Consultar por id exige autenticação e, no
 * controller, só o próprio usuário ou um administrador: antes, qualquer
 * pessoa listava nome e e-mail de todo mundo variando o id na URL. Alterar
 * e remover exigem autenticação e só a própria conta.
 */
const express = require('express')
const controller = require('../controllers/userController')
const authenticate = require('../middleware/authenticate')
const rateLimit = require('../middleware/rateLimit')

// Tetos generosos para uso humano (errar a senha algumas vezes é normal) e
// baixos o bastante para inviabilizar força bruta a partir de um IP só.
const cadastroLimit = rateLimit({
  windowMs: 60 * 60 * 1000,
  max: 10,
  message: 'Muitos cadastros a partir deste endereço. Tente novamente mais tarde.',
})
const loginLimit = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 20,
  message: 'Muitas tentativas de login. Tente novamente mais tarde.',
})
// Teto por conta: credential stuffing distribuído (vários IPs, um e-mail)
// não passa só trocando de endereço. A chave usa o e-mail normalizado do
// corpo; sem e-mail legível, cai para o IP.
const loginAccountLimit = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 10,
  message: 'Muitas tentativas de login para esta conta. Tente novamente mais tarde.',
  keyGenerator: (req, ip) => {
    const email = typeof req.body?.email === 'string' ? req.body.email.trim().toLowerCase() : ''
    return email ? `conta:${email}` : ip
  },
})
const forgotLimit = rateLimit({
  windowMs: 60 * 60 * 1000,
  max: 5,
  message: 'Muitos pedidos de recuperação. Tente novamente mais tarde.',
  keyGenerator: (req, ip) => {
    const email = typeof req.body?.email === 'string' ? req.body.email.trim().toLowerCase() : ''
    return email ? `recuperacao:${email}` : ip
  },
})

// Troca de senha (e trocar e-mail/excluir, que conferem a senha atual):
// com um token roubado, sem teto dava para testar a senha atual sem
// parar. O teto é por conta autenticada, não só por IP.
const sensitiveAccountLimit = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 10,
  message: 'Muitas tentativas nesta conta. Tente novamente mais tarde.',
  keyGenerator: (req, ip) => (req.user?.id ? `conta-sensivel:${req.user.id}` : ip),
})

const router = express.Router()

router.post('/', cadastroLimit, controller.create)
router.post('/token', loginLimit, loginAccountLimit, controller.createToken)
router.post('/password/forgot', forgotLimit, controller.forgotPassword)
router.post('/password/reset', forgotLimit, controller.resetPassword)
router.post('/:id/password', authenticate, sensitiveAccountLimit, controller.changePassword)
router.get('/:id', authenticate, controller.show)
router.put('/:id', authenticate, sensitiveAccountLimit, controller.update)
router.delete('/:id', authenticate, sensitiveAccountLimit, controller.remove)

module.exports = router
