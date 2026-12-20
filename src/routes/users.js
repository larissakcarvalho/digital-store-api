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

const router = express.Router()

router.post('/', cadastroLimit, controller.create)
router.post('/token', loginLimit, controller.createToken)
router.get('/:id', authenticate, controller.show)
router.put('/:id', authenticate, controller.update)
router.delete('/:id', authenticate, controller.remove)

module.exports = router
