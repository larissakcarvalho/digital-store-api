/**
 * Rotas de categoria (/v1/category).
 *
 * Busca e detalhe são públicos (o frontend monta o menu e os filtros sem
 * login); escrita exige token. /search vem antes de /:id para "search" não
 * ser tratado como id de categoria.
 */
const express = require('express')
const controller = require('../controllers/categoryController')
const authenticate = require('../middleware/authenticate')

const router = express.Router()

router.get('/search', controller.search)
router.get('/:id', controller.show)
router.post('/', authenticate, controller.create)
router.put('/:id', authenticate, controller.update)
router.delete('/:id', authenticate, controller.remove)

module.exports = router
