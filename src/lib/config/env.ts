import { z } from 'zod'

// A line like `NAME=` in .env gives an empty string, which counts as not set
const emptyAsUnset = (value: unknown) => (value === '' ? undefined : value)

const appEnvSchema = z.object({
  DATABASE_URL: z.preprocess(
    emptyAsUnset,
    z
      .string({ error: 'is missing' })
      .regex(/^postgres(ql)?:\/\//, { error: 'must start with postgresql://' })
      // Without this check, the site starts and then fails on every page
      .refine((value) => URL.parse(value)?.hostname, {
        error: 'is not a valid URL. In the password, write special characters as %23 for #, %2F for / and %40 for @',
      })
  ),
  HMAC_SECRET: z.preprocess(
    emptyAsUnset,
    z.string({ error: 'is missing' }).min(32, { error: 'must be at least 32 characters' })
  ),
  TRUSTED_IP_HEADER: z.preprocess(
    emptyAsUnset,
    // Reading a header with any other character throws, so nobody could log in
    z.string().regex(/^[\w-]+$/, { error: 'must be the name of one header, for example x-real-ip' }).optional()
  ),
  NODE_ENV: z.preprocess(
    emptyAsUnset,
    z
      .enum(['development', 'test', 'production'], {
        error: 'must be development, test or production',
      })
      .default('development')
  ),
})

export type AppEnv = z.infer<typeof appEnvSchema>

export type EnvResult = { success: true; data: AppEnv } | { success: false; error: string }

// The error names each bad variable and never includes a value
export function parseEnv(source: Record<string, string | undefined>): EnvResult {
  const parsed = appEnvSchema.safeParse(source)
  if (parsed.success) return { success: true, data: parsed.data }

  const lines = parsed.error.issues.map((issue) => `  ${issue.path.join('.')} ${issue.message}`)
  return { success: false, error: ['Invalid environment variables:', ...lines].join('\n') }
}

function loadEnv(): AppEnv {
  const result = parseEnv(process.env)
  if (!result.success) throw new Error(result.error)
  return result.data
}

// Read when used, not on import, so the build does not need the variables
export const env: Readonly<AppEnv> = {
  get DATABASE_URL() {
    return loadEnv().DATABASE_URL
  },
  get HMAC_SECRET() {
    return loadEnv().HMAC_SECRET
  },
  get TRUSTED_IP_HEADER() {
    return loadEnv().TRUSTED_IP_HEADER
  },
  get NODE_ENV() {
    return loadEnv().NODE_ENV
  },
}
