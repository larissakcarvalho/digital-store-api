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
