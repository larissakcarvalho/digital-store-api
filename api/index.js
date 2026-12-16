// Entrada serverless para a Vercel: expõe o app Express sem abrir porta.
// Sem este arquivo (e o vercel.json), o deploy não executa o servidor e o
// domínio responde HTML em vez de JSON, quebrando o consumo pelo frontend.
module.exports = require('../src/app')
