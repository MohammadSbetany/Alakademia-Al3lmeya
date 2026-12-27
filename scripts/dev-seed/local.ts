const LOCAL_HOSTS = ['localhost', '127.0.0.1', '[::1]']
// A server can also have its real database on localhost, so the name counts too
const SAFE_NAME = /^\/(alakademia_dev|alakademia_test\w*)$/

/**
 * Why test data must not go into this database, or null. The test accounts are public and work without a password,
 * so they must never reach a database on another computer
 */
export function refusedDatabase(databaseUrl: string, what: string): string | null {
  const url = new URL(databaseUrl)
  if (!LOCAL_HOSTS.includes(url.hostname) || url.searchParams.has('host')) {
    return `${what} runs only on a database of this computer (localhost)`
  }
  if (!SAFE_NAME.test(url.pathname)) {
    return `${what} runs only on alakademia_dev or a database whose name starts with alakademia_test`
  }
  return null
}
