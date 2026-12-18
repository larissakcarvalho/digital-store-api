/**
 * Model ProductOption (tabela descrita no init abaixo).
 *
 * Opção de variação do produto (ex.: Tamanho, Cor).
 * shape/type dizem ao frontend como desenhar o seletor (quadrado/círculo,
 * texto/cor) e radius o arredondamento. values guarda os valores separados
 * por vírgula por compatibilidade com o formato original do projeto; os
 * valores também vivem normalizados em ProductOptionValue, que é onde a
 * busca filtra.
 * Cada model é uma fábrica que recebe a instância do Sequelize: assim
 * src/models/index.js monta todos sobre a mesma conexão e declara as
 * associações num lugar só.
 */
const { DataTypes, Model } = require('sequelize')

module.exports = (sequelize) => {
  class ProductOption extends Model {}

  ProductOption.init(
    {
      title: { type: DataTypes.STRING(100), allowNull: false },
      shape: { type: DataTypes.ENUM('square', 'circle'), allowNull: false, defaultValue: 'square' },
      radius: { type: DataTypes.INTEGER, allowNull: false, defaultValue: 0 },
      type: { type: DataTypes.ENUM('text', 'color'), allowNull: false, defaultValue: 'text' },
      values: { type: DataTypes.TEXT, allowNull: false },
    },
    {
      sequelize,
      modelName: 'ProductOption',
      tableName: 'product_options',
      timestamps: false,
    },
  )

  return ProductOption
}
