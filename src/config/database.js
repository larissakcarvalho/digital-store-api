/**
 * Conexão Sequelize com o MySQL usada pela aplicação.
 *
 * As credenciais vêm só de variáveis de ambiente (nunca do código). O pool é
 * pequeno de propósito: a API roda também como função serverless na Vercel,
 * onde muitas instâncias simultâneas com pools grandes estourariam o limite
 * de conexões do banco gerenciado. underscored faz as colunas nascerem em
 * snake_case (created_at, use_in_menu), o formato que a API expõe.
 */
const { Sequelize } = require('sequelize')
const mysql2 = require('mysql2')

// Bancos gerenciados na nuvem (ex.: TiDB Cloud) exigem TLS na conexão
// pública. Ative com DB_SSL=true no ambiente de produção; localmente,
// sem a variável, a conexão continua sem SSL.
const useSsl = process.env.DB_SSL === 'true'

const sequelize = new Sequelize(
  process.env.DB_NAME,
  process.env.DB_USER,
  process.env.DB_PASSWORD,
  {
    host: process.env.DB_HOST,
    port: Number(process.env.DB_PORT || 3306),
    dialect: 'mysql',
    dialectModule: mysql2,
    logging: process.env.NODE_ENV === 'development' ? console.log : false,
    define: {
      underscored: true,
      timestamps: true,
    },
    pool: {
      max: 5,
      min: 0,
      acquire: 30000,
      idle: 10000,
    },
    ...(useSsl
      ? {
          dialectOptions: {
            ssl: {
              minVersion: 'TLSv1.2',
              rejectUnauthorized: true,
            },
          },
        }
      : {}),
  },
)

module.exports = sequelize
