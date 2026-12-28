/**
 * Migration: revogação de token e recuperação de senha no usuário.
 *
 * token_version permite derrubar JWTs já emitidos ao trocar senha/e-mail
 * (o token carrega a versão de quando foi emitido). As colunas de reset
 * guardam só o hash do token de uso único e o prazo de validade.
 */
'use strict'

module.exports = {
  async up(queryInterface, Sequelize) {
    await queryInterface.addColumn('users', 'token_version', {
      allowNull: false,
      defaultValue: 0,
      type: Sequelize.INTEGER,
    })
    await queryInterface.addColumn('users', 'password_reset_token_hash', {
      allowNull: true,
      type: Sequelize.STRING(64),
    })
    await queryInterface.addColumn('users', 'password_reset_expires_at', {
      allowNull: true,
      type: Sequelize.DATE,
    })
  },

  async down(queryInterface) {
    await queryInterface.removeColumn('users', 'password_reset_expires_at')
    await queryInterface.removeColumn('users', 'password_reset_token_hash')
    await queryInterface.removeColumn('users', 'token_version')
  },
}
