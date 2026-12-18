/**
 * Model Product (tabela descrita no init abaixo).
 *
 * Produto da loja.
 * enabled=false é o estado inicial e o produto só aparece nas buscas públicas
 * quando habilitado, permitindo cadastrar antes de publicar. price é o preço
 * cheio e price_with_discount o promocional (0 = sem promoção); DECIMAL evita
 * erro de arredondamento de ponto flutuante em dinheiro. As relações com
 * categorias, imagens e opções ficam em src/models/index.js.
 * Cada model é uma fábrica que recebe a instância do Sequelize: assim
 * src/models/index.js monta todos sobre a mesma conexão e declara as
 * associações num lugar só.
 */
const { DataTypes, Model } = require('sequelize')

module.exports = (sequelize) => {
  class Product extends Model {}

  Product.init(
    {
      enabled: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: false },
      name: { type: DataTypes.STRING(160), allowNull: false },
      slug: { type: DataTypes.STRING(180), allowNull: false, unique: true },
      use_in_menu: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: false },
      stock: { type: DataTypes.INTEGER, allowNull: false, defaultValue: 0, validate: { min: 0 } },
      description: { type: DataTypes.TEXT, allowNull: true },
      price: { type: DataTypes.DECIMAL(10, 2), allowNull: false, validate: { min: 0 } },
      price_with_discount: { type: DataTypes.DECIMAL(10, 2), allowNull: false, defaultValue: 0, validate: { min: 0 } },
    },
    { sequelize, modelName: 'Product', tableName: 'products' },
  )

  return Product
}
