import { defineConfig } from 'prisma/config'
export default defineConfig({ schema: 'prisma/schema.prisma', migrations: { path: 'prisma/migrations' },
  datasource: { url: process.env.DATABASE_URL, shadowDatabaseUrl: 'postgresql://alakademia:alakademia_local@localhost:5432/alakademia_test_practice_shadow' } })
