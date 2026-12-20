/**
 * Rotas de categoria (/v1/category).
 *
 * Busca e detalhe são públicos (o frontend monta o menu e os filtros sem
 * login); escrita exige token de administrador (requireAdmin), porque
 * cadastro é público e estar logado não pode significar poder apagar a loja. /search vem antes de /:id para "search" não
 * ser tratado como id de categoria.
 */
const express = require('express')
const controller = require('../controllers/categoryController')
const authenticate = require('../middleware/authenticate')
const requireAdmin = require('../middleware/requireAdmin')

const router = express.Router()

router.get('/search', controller.search)
router.get('/:id', controller.show)
router.post('/', authenticate, requireAdmin, controller.create)
router.put('/:id', authenticate, requireAdmin, controller.update)
router.delete('/:id', authenticate, requireAdmin, controller.remove)

module.exports = router
