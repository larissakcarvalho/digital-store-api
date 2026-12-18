/**
 * Configuração do Jest.
 *
 * Ambiente Node (sem DOM, é uma API), mocks limpos entre testes para um
 * teste não vazar estado para o outro, e descoberta restrita à pasta tests/
 * para nenhum arquivo de src ser tratado como teste por acidente.
 */
module.exports = {
  testEnvironment: 'node',
  clearMocks: true,
  testMatch: ['**/tests/**/*.test.js'],
}
