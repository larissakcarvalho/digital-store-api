/**
 * Model Category (tabela descrita no init abaixo).
 *
 * Categoria do catálogo (Tênis, Casual, Corrida...).
 * name e slug são únicos porque o slug identifica a categoria em URLs e
 * filtros; use_in_menu controla se ela aparece no menu da loja.
 * Cada model é uma fábrica que recebe a instância do Sequelize: assim
 * src/models/index.js monta todos sobre a mesma conexão e declara as
 * associações num lugar só.
 */
const { DataTypes, Model } = require('sequelize')

module.exports = (sequelize) => {
  class Category extends Model {
    // Expõe só os campos públicos, com datas em snake_case como o restante
    // da API (o Sequelize guarda createdAt/updatedAt em camelCase).
    toJSON() {
      const values = this.get()
      return {
        id: values.id,
        name: values.name,
        slug: values.slug,
        use_in_menu: values.use_in_menu,
        created_at: values.createdAt,
        updated_at: values.updatedAt,
      }
    }
  }

  Category.init(
    {
      name: { type: DataTypes.STRING(100), allowNull: false, unique: true },
      slug: { type: DataTypes.STRING(120), allowNull: false, unique: true },
      use_in_menu: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: false },
    },
    { sequelize, modelName: 'Category', tableName: 'categories' },
  )

  return Category
}
