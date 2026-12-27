// Applies the migrations and sets the rights of the three database roles. The addresses come from the environment, never
// from an argument: the list of running processes shows arguments
import { deployDatabase } from '@/lib/operations/deploy-database'

const problem = await deployDatabase(process.env)
if (problem) {
  console.error(problem)
  process.exitCode = 1
}
