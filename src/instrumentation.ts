// Next.js runs register() once when the server starts
export async function register() {
  // Separate file: process.exit does not exist in the Edge runtime
  if (process.env.NEXT_RUNTIME === 'nodejs') {
    const { validateEnvOrExit } = await import('./instrumentation-node')
    validateEnvOrExit()
  }
}
