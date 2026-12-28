/**
 * Model User (tabela descrita no init abaixo).
 *
 * Usuário que pode se cadastrar e autenticar para escrever na API.
 * A senha nunca é guardada em texto puro nem devolvida nas respostas:
 * os hooks abaixo geram o hash com bcrypt e o toJSON remove o campo.
 * Cada model é uma fábrica que recebe a instância do Sequelize: assim
 * src/models/index.js monta todos sobre a mesma conexão e declara as
 * associações num lugar só.
 */
const bcrypt = require('bcryptjs')
const { DataTypes, Model } = require('sequelize')

module.exports = (sequelize) => {
  class User extends Model {
    // Confere a senha digitada contra o hash salvo, sem nunca descriptografar
    // (bcrypt é de mão única; compare refaz o hash e compara).
    async checkPassword(password) {
      return bcrypt.compare(password, this.password)
    }

    // Forma pública do usuário: sem a senha (nem o hash) e com as datas em
    // snake_case, no mesmo padrão do restante da API.
    toJSON() {
      const values = { ...this.get() }
      delete values.password
      return {
        id: values.id,
        firstname: values.firstname,
        surname: values.surname,
        email: values.email,
        created_at: values.createdAt,
        updated_at: values.updatedAt,
      }
    }
  }

  User.init(
    {
      firstname: { type: DataTypes.STRING(100), allowNull: false },
      surname: { type: DataTypes.STRING(100), allowNull: false },
      email: { type: DataTypes.STRING(255), allowNull: false, unique: true, validate: { isEmail: true } },
      password: { type: DataTypes.STRING(255), allowNull: false },
      // Versão do token: incrementa ao trocar senha/e-mail e revoga os
      // JWTs emitidos antes (conferido no middleware authenticate).
      token_version: { type: DataTypes.INTEGER, allowNull: false, defaultValue: 0 },
      // Recuperação de senha: só o hash do token de uso único e o prazo
      // ficam no banco; o token em si nunca é guardado nem devolvido.
      password_reset_token_hash: { type: DataTypes.STRING(64), allowNull: true },
      password_reset_expires_at: { type: DataTypes.DATE, allowNull: true },
    },
    {
      sequelize,
      modelName: 'User',
      tableName: 'users',
      // Hash automático ao criar e ao trocar a senha: nenhum caminho de
      // escrita consegue salvar senha em texto puro por esquecimento. O custo
      // 12 equilibra segurança e tempo de resposta do login/cadastro.
      hooks: {
        async beforeCreate(user) {
          user.password = await bcrypt.hash(user.password, 12)
        },
        async beforeUpdate(user) {
          if (user.changed('password')) user.password = await bcrypt.hash(user.password, 12)
        },
      },
    },
  )

  return User
}
