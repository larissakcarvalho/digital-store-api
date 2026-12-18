/**
 * Model ProductImage (tabela descrita no init abaixo).
 *
 * Imagem de um produto.
 * path guarda URL externa, caminho do frontend ou /media/... de imagem
 * enviada em base64; TEXT longo comporta também data URIs extensos.
 * enabled permite esconder uma imagem sem apagá-la.
 * Cada model é uma fábrica que recebe a instância do Sequelize: assim
 * src/models/index.js monta todos sobre a mesma conexão e declara as
 * associações num lugar só.
 */
const { DataTypes, Model } = require('sequelize')

module.exports = (sequelize) => {
  class ProductImage extends Model {}

  ProductImage.init(
    {
      enabled: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: true },
      path: { type: DataTypes.TEXT('long'), allowNull: false },
    },
    {
      sequelize,
      modelName: 'ProductImage',
      tableName: 'product_images',
      timestamps: false,
    },
  )

  return ProductImage
}
