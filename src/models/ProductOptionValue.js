/**
 * Model ProductOptionValue (tabela descrita no init abaixo).
 *
 * Um valor de uma opção (ex.: "42" da opção Tamanho).
 * Existe separado de ProductOption.values para a busca conseguir filtrar por
 * opção/valor com JOIN indexado, em vez de procurar dentro de texto com
 * vírgulas. É mantido em sincronia pelo productController a cada escrita.
 * Cada model é uma fábrica que recebe a instância do Sequelize: assim
 * src/models/index.js monta todos sobre a mesma conexão e declara as
 * associações num lugar só.
 */
const { DataTypes, Model } = require('sequelize')

module.exports = (sequelize) => {
  class ProductOptionValue extends Model {}

  ProductOptionValue.init(
    {
      value: { type: DataTypes.STRING(255), allowNull: false },
    },
    {
      sequelize,
      modelName: 'ProductOptionValue',
      tableName: 'product_option_values',
      timestamps: false,
    },
  )

  return ProductOptionValue
}
