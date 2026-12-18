/**
 * Rotas de produto (/v1/product).
 *
 * Busca e detalhe são públicos e só expõem produtos habilitados (regra no
 * controller); escrita exige token. /search vem antes de /:id para "search"
 * não ser tratado como id de produto.
 */
const express = require('express')
const controller = require('../controllers/productController')
const authenticate = require('../middleware/authenticate')

const router = express.Router()

router.get('/search', controller.search)
router.get('/:id', controller.show)
router.post('/', authenticate, controller.create)
router.put('/:id', authenticate, controller.update)
router.delete('/:id', authenticate, controller.remove)

module.exports = router
