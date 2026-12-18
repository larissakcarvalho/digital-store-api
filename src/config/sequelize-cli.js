/**
 * Configuração do banco para o sequelize-cli (migrations e seeders).
 *
 * Separada de database.js porque o CLI espera um objeto por ambiente, não uma
 * instância do Sequelize. O ambiente de teste usa um banco próprio com
 * sufixo _test para migrations/seeders de teste nunca tocarem nos dados de
 * desenvolvimento ou produção. Os valores padrão só facilitam o uso local;
 * em produção tudo vem das variáveis de ambiente.
 */
require('dotenv').config()

const common = {
  username: process.env.DB_USER || 'root',
  password: process.env.DB_PASSWORD || '',
  database: process.env.DB_NAME || 'digital_store',
  host: process.env.DB_HOST || '127.0.0.1',
  port: Number(process.env.DB_PORT || 3306),
  dialect: 'mysql',
  logging: false,
  ...(process.env.DB_SSL === 'true'
    ? {
        dialectOptions: {
          ssl: { minVersion: 'TLSv1.2', rejectUnauthorized: true },
        },
      }
    : {}),
}

module.exports = {
  development: common,
  test: { ...common, database: `${common.database}_test` },
  production: common,
}
