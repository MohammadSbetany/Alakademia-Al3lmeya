import { existsSync } from 'node:fs'
import { defineConfig } from 'prisma/config'

// Prisma 7 does not load .env by itself. A DATABASE_URL that is already set always wins.
if (!process.env.DATABASE_URL && existsSync('.env')) process.loadEnvFile('.env')

export default defineConfig({
  schema: 'prisma/schema.prisma',
  migrations: { path: 'prisma/migrations' },
  // Not env('DATABASE_URL'): it throws when the variable is missing, and `prisma generate` runs without it
  datasource: { url: process.env.DATABASE_URL },
})
