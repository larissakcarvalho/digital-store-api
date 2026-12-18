/**
 * Model ProductCategory (tabela descrita no init abaixo).
 *
 * Tabela de junção produto↔categoria (muitos-para-muitos).
 * A chave primária composta impede vincular o mesmo produto à mesma categoria
 * duas vezes. Sem timestamps: é só um vínculo, não um registro com histórico.
 * Cada model é uma fábrica que recebe a instância do Sequelize: assim
 * src/models/index.js monta todos sobre a mesma conexão e declara as
 * associações num lugar só.
 */
const { DataTypes, Model } = require('sequelize')

module.exports = (sequelize) => {
  class ProductCategory extends Model {}

  ProductCategory.init(
    {
      product_id: { type: DataTypes.INTEGER, allowNull: false, primaryKey: true },
      category_id: { type: DataTypes.INTEGER, allowNull: false, primaryKey: true },
    },
    {
      sequelize,
      modelName: 'ProductCategory',
      tableName: 'product_categories',
      timestamps: false,
    },
  )

  return ProductCategory
}
