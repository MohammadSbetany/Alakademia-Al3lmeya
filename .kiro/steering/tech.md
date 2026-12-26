---
inclusion: always
---

# Technology Stack

## Core

- **Node.js 24+**
- **Next.js 16+** with App Router
- **TypeScript** in strict mode
- **PostgreSQL 16+** as the database
- **Prisma** as the ORM
- **Tailwind CSS** for styling
- **Zod** for validation
- **Vitest** for unit and integration tests
- **Playwright** for E2E tests
- **S3-compatible storage** for PDFs (books, generated answer sheets)

## Principles

- Server Components by default; Client Components only when needed for interactivity
- Server Actions for mutations
- API routes only when Server Actions don't fit (file uploads, webhooks)
- No client-side secrets or sensitive business logic
- Environment variables for configuration (database, storage, timezone)

## Project Structure

Organize by feature/domain, not by technical layer:

```
src/
├── app/           # Next.js app router pages
├── lib/
│   ├── auth/      # Authentication logic
│   ├── db/        # Prisma client, queries
│   ├── exams/     # Exam business logic
│   ├── grades/    # Grade calculation
│   ├── storage/   # S3 file operations
│   └── ...
├── components/    # Shared UI components
└── types/         # Shared TypeScript types

prisma/
├── schema.prisma
└── migrations/

tests/
├── unit/
├── integration/
└── e2e/
```

## Dependencies

Keep dependencies minimal and audited. Prefer standard library or built-in Next.js features over third-party packages.

For Arabic date/time formatting, use `Intl.DateTimeFormat` with `ar-PS` locale (Palestine) for Hebron timezone.

Before using a library feature you are not sure about, read its docs for the installed version: `node_modules/next/dist/docs/` for Next.js, or the Context7 MCP server for other libraries. Ask Context7 only about public libraries, never with project code, names or data.
