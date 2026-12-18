/**
 * Entrada serverless da API na Vercel.
 *
 * A Vercel procura funções em /api; este arquivo apenas reexporta o app
 * Express (src/app.js) sem abrir porta, porque quem recebe a requisição é a
 * plataforma. O servidor tradicional (com listen) fica em src/server.js para
 * desenvolvimento local. Manter os dois separados evita duplicar a
 * configuração do app entre os ambientes.
 */
// Entrada serverless para a Vercel: expõe o app Express sem abrir porta.
// Sem este arquivo (e o vercel.json), o deploy não executa o servidor e o
// domínio responde HTML em vez de JSON, quebrando o consumo pelo frontend.
module.exports = require('../src/app')
