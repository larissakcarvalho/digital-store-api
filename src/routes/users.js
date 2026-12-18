/**
 * Rotas de usuário (/v1/user).
 *
 * Cadastro e emissão de token são públicos (é assim que se entra); consultar
 * por id também, porque a loja demonstrativa expõe o perfil básico. Alterar
 * e remover exigem autenticação e, no controller, só a própria conta.
 */
const express = require('express')
const controller = require('../controllers/userController')
const authenticate = require('../middleware/authenticate')

const router = express.Router()

router.post('/', controller.create)
router.post('/token', controller.createToken)
router.get('/:id', controller.show)
router.put('/:id', authenticate, controller.update)
router.delete('/:id', authenticate, controller.remove)

module.exports = router
