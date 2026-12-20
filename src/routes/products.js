/**
 * Rotas de produto (/v1/product).
 *
 * Busca e detalhe são públicos e só expõem produtos habilitados (regra no
 * controller); escrita exige token de administrador (requireAdmin), porque
 * cadastro é público e estar logado não pode significar poder apagar a loja. /search vem antes de /:id para "search"
 * não ser tratado como id de produto.
 */
const express = require('express')
const controller = require('../controllers/productController')
const authenticate = require('../middleware/authenticate')
const requireAdmin = require('../middleware/requireAdmin')

const router = express.Router()

router.get('/search', controller.search)
router.get('/:id', controller.show)
router.post('/', authenticate, requireAdmin, controller.create)
router.put('/:id', authenticate, requireAdmin, controller.update)
router.delete('/:id', authenticate, requireAdmin, controller.remove)

module.exports = router
