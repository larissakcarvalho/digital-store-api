/**
 * Migration que normaliza os valores das opções de produto.
 *
 * Antes, os valores viviam só como texto separado por vírgula em
 * product_options.values, o que impedia filtrar a busca por opção/valor de
 * forma indexada. Esta migration cria product_option_values, copia os valores
 * existentes já deduplicados e indexa (option_id, value) para o filtro da
 * busca. A coluna de texto é mantida por compatibilidade e continua sendo
 * atualizada pelo controller junto com a tabela nova.
 */
'use strict'

module.exports = {
  async up(queryInterface, Sequelize) {
    await queryInterface.createTable('product_option_values', {
      id: { allowNull: false, autoIncrement: true, primaryKey: true, type: Sequelize.INTEGER },
      option_id: {
        allowNull: false,
        type: Sequelize.INTEGER,
        references: { model: 'product_options', key: 'id' },
        onUpdate: 'CASCADE',
        onDelete: 'CASCADE',
      },
      value: { allowNull: false, type: Sequelize.STRING(255) },
    })
    await queryInterface.addIndex('product_option_values', ['option_id', 'value'])

    // Copia os valores já cadastrados: separa por vírgula, apara espaços,
    // descarta vazios e duplicados antes de inserir na tabela nova.
    const [options] = await queryInterface.sequelize.query(
      'SELECT id, `values` AS option_values FROM `product_options`',
    )
    const optionValues = options.flatMap((option) => {
      const values = [...new Set(String(option.option_values ?? '').split(',').map((value) => value.trim()).filter(Boolean))]
      return values.map((value) => ({ option_id: option.id, value }))
    })
    if (optionValues.length) await queryInterface.bulkInsert('product_option_values', optionValues)

  },

  async down(queryInterface) {
    await queryInterface.dropTable('product_option_values')
  },
}
