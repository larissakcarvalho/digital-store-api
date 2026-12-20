/**
 * Quem é administrador da loja.
 *
 * A lista vem da variável de ambiente ADMIN_EMAILS (e-mails separados por
 * vírgula), e não de uma coluna no banco: assim a correção não exige
 * migration no banco de produção e revogar um admin é só editar a variável
 * e redeployar. A conferência é feita a cada requisição, a partir do
 * usuário já buscado pelo middleware authenticate, então a revogação vale
 * até para tokens já emitidos.
 *
 * Sem ADMIN_EMAILS configurada, ninguém é admin: a escrita do catálogo
 * fica fechada (falha fechada) em vez de aberta para qualquer cadastro,
 * que era o comportamento anterior.
 */
function adminEmails() {
  return (process.env.ADMIN_EMAILS || '')
    .split(',')
    .map((email) => email.trim().toLowerCase())
    .filter(Boolean)
}

/**
 * Diz se o e-mail informado está na lista de administradores.
 * A comparação ignora maiúsculas porque o cadastro já normaliza o e-mail
 * para minúsculas e a variável pode ser digitada de qualquer jeito.
 */
function isAdminEmail(email) {
  if (typeof email !== 'string' || !email) return false
  return adminEmails().includes(email.trim().toLowerCase())
}

module.exports = { isAdminEmail }
