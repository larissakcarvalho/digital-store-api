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
const rateLimit = require('../middleware/rateLimit')

// Leitura pública com teto por IP e cache compartilhado curto: sem isso,
// repetir a busca em loop forçava varredura + joins no banco a cada
// chamada. O cache é só da leitura pública (dado igual para todo mundo);
// escrita e lista admin nunca são cacheadas.
const publicReadLimit = rateLimit({
  windowMs: 60 * 1000,
  max: 300,
  message: 'Muitas consultas seguidas. Tente novamente em instantes.',
})
function publicCache(req, res, next) {
  res.set('Cache-Control', 'public, max-age=30, s-maxage=60, stale-while-revalidate=120')
  next()
}

const router = express.Router()

router.get('/search', publicReadLimit, publicCache, controller.search)
router.get('/:id', publicReadLimit, publicCache, controller.show)
router.post('/', authenticate, requireAdmin, controller.create)
router.put('/:id', authenticate, requireAdmin, controller.update)
router.delete('/:id', authenticate, requireAdmin, controller.remove)

module.exports = router
