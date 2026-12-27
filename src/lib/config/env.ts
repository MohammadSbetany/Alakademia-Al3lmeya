import path from 'node:path'
import { z } from 'zod'

// A line like `NAME=` in .env gives an empty string, which counts as not set
const emptyAsUnset = (value: unknown) => (value === '' ? undefined : value)

const LOCAL_HOSTS = ['localhost', '127.0.0.1']

/** https, or http on this computer. A login in the address could end up in a log */
function isStorageAddress(value: string): boolean {
  const url = URL.parse(value)
  if (!url || url.username || url.password || url.search || url.hash) return false
  return url.protocol === 'https:' || (url.protocol === 'http:' && LOCAL_HOSTS.includes(url.hostname))
}

/** Next.js gives the files of these folders to everybody. Any such name counts, because a link can lead to the app */
const isPublicFolder = (dir: string): boolean =>
  path
    .resolve(/*turbopackIgnore: true*/ dir)
    .toLowerCase() // The disks of Mac and Windows do not see a difference
    .split(path.sep)
    .some((name) => name === 'public' || name === '.next')

const s3Key = z.string().regex(/^[!-~]+$/, { error: 'must have only a-z, 0-9 and signs, without a space or line end' })

/** The extra secrets, the oldest first. Each one is long and has no space, so a list that was typed wrong is refused */
const extraSecrets = z.preprocess(
  emptyAsUnset,
  z
    .string()
    .regex(/^[!-+\--~]{32,}(,[!-+\--~]{32,})*$/, {
      error: 'must be secrets of at least 32 characters without a space, with one comma between two of them',
    })
    .transform((list) => list.split(','))
    .default([])
)

/** Requests in a minute. A small number would lock out a whole exam, so the site does not start with it */
const requestLimit = (least: number, normal: number) =>
  z.preprocess(
    emptyAsUnset,
    z
      .string()
      .regex(/^[1-9]\d{0,6}$/, { error: `must be a whole number from ${least} to 9999999` })
      .transform(Number)
      .refine((value) => value >= least, { error: `must be a whole number from ${least} to 9999999` })
      .default(normal)
  )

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
  HMAC_SECRET_EXTRA: extraSecrets,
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
  STORAGE_DRIVER: z.preprocess(emptyAsUnset, z.enum(['local', 's3'], { error: 'must be local or s3' }).default('local')),
  STORAGE_LOCAL_DIR: z.preprocess(
    emptyAsUnset,
    z
      .string()
      .refine((value) => !isPublicFolder(value), { error: 'must not be inside public/ or .next/' })
      .default('.storage')
  ),
  S3_ENDPOINT: z.preprocess(
    emptyAsUnset,
    z
      .string()
      .refine(isStorageAddress, { error: 'must be an https:// address without a login, ? or #' })
      .transform((value) => value.replace(/\/+$/, ''))
      .optional()
  ),
  S3_REGION: z.preprocess(
    emptyAsUnset,
    z.string().regex(/^[\w-]+$/, { error: 'must have only letters, digits and -' }).optional()
  ),
  S3_BUCKET: z.preprocess(
    emptyAsUnset,
    z
      .string()
      .regex(/^[a-z0-9][a-z0-9.-]{1,61}[a-z0-9]$/, { error: 'must be the name of a bucket: a-z, 0-9, . and -' })
      .optional()
  ),
  S3_ACCESS_KEY_ID: z.preprocess(emptyAsUnset, s3Key.optional()),
  S3_SECRET_ACCESS_KEY: z.preprocess(emptyAsUnset, s3Key.optional()),
  PRACTICE_EXAMS_PER_DAY: z.preprocess(
    emptyAsUnset,
    z
      .string()
      .regex(/^([1-9]\d{0,2}|1000)$/, { error: 'must be a whole number from 1 to 1000' })
      .transform(Number)
      .default(50)
  ),
  LIMIT_SESSION_PER_MINUTE: requestLimit(300, 600),
  LIMIT_VISITORS_PER_MINUTE: requestLimit(1500, 3000),
})

const S3_VALUES = ['S3_ENDPOINT', 'S3_REGION', 'S3_BUCKET', 'S3_ACCESS_KEY_ID', 'S3_SECRET_ACCESS_KEY'] as const

/** What depends on two variables. Separate from the schema, so that all bad variables are named at once */
function storageProblems(source: Record<string, string | undefined>): string[] {
  if (source.STORAGE_DRIVER === 's3') {
    return S3_VALUES.filter((name) => !source[name]).map((name) => `${name} is missing`)
  }
  if (source.NODE_ENV !== 'production') return []
  if (!source.STORAGE_DRIVER) return ['STORAGE_DRIVER is missing. It must be local or s3']
  const dir = source.STORAGE_LOCAL_DIR
  if (!dir) return ['STORAGE_LOCAL_DIR is missing']
  // The folder of the app is replaced at each deployment, and the books with it
  return path.isAbsolute(dir) ? [] : ['STORAGE_LOCAL_DIR must be a full path that starts with /']
}

/** A secret that is there twice was not changed */
function secretProblems(source: Record<string, string | undefined>): string[] {
  const secrets = [source.HMAC_SECRET, ...(source.HMAC_SECRET_EXTRA || '').split(',')].filter(Boolean)
  return new Set(secrets).size < secrets.length ? ['HMAC_SECRET_EXTRA must not have the same secret twice, and not HMAC_SECRET'] : []
}

export type AppEnv = z.infer<typeof appEnvSchema>

export type EnvResult = { success: true; data: AppEnv } | { success: false; error: string }

// The error names each bad variable and never includes a value
export function parseEnv(source: Record<string, string | undefined>): EnvResult {
  const parsed = appEnvSchema.safeParse(source)
  const problems = [...storageProblems(source), ...secretProblems(source)]
  if (parsed.success && problems.length === 0) return { success: true, data: parsed.data }

  const issues = parsed.error?.issues.map((issue) => `${issue.path.join('.')} ${issue.message}`) ?? []
  const lines = [...issues, ...problems].map((line) => `  ${line}`)
  return { success: false, error: ['Invalid environment variables:', ...lines].join('\n') }
}

const storageSchema = appEnvSchema.pick({
  STORAGE_DRIVER: true, STORAGE_LOCAL_DIR: true, S3_ENDPOINT: true, S3_REGION: true, S3_BUCKET: true,
  S3_ACCESS_KEY_ID: true, S3_SECRET_ACCESS_KEY: true,
})
export type StorageEnv = z.infer<typeof storageSchema>

/** The settings of a storage alone, for a command that does not get the secrets of the site. The problems never have a value */
export function parseStorageEnv(
  source: Record<string, string | undefined>
): { success: true; data: StorageEnv } | { success: false; problems: string[] } {
  const parsed = storageSchema.safeParse(source)
  const problems = storageProblems(source)
  if (parsed.success && problems.length === 0) return { success: true, data: parsed.data }
  const issues = parsed.error?.issues.map((issue) => `${issue.path.join('.')} ${issue.message}`) ?? []
  return { success: false, problems: [...issues, ...problems] }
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
  get HMAC_SECRET_EXTRA() {
    return loadEnv().HMAC_SECRET_EXTRA
  },
  get TRUSTED_IP_HEADER() {
    return loadEnv().TRUSTED_IP_HEADER
  },
  get NODE_ENV() {
    return loadEnv().NODE_ENV
  },
  get STORAGE_DRIVER() {
    return loadEnv().STORAGE_DRIVER
  },
  get STORAGE_LOCAL_DIR() {
    return loadEnv().STORAGE_LOCAL_DIR
  },
  get S3_ENDPOINT() {
    return loadEnv().S3_ENDPOINT
  },
  get S3_REGION() {
    return loadEnv().S3_REGION
  },
  get S3_BUCKET() {
    return loadEnv().S3_BUCKET
  },
  get S3_ACCESS_KEY_ID() {
    return loadEnv().S3_ACCESS_KEY_ID
  },
  get S3_SECRET_ACCESS_KEY() {
    return loadEnv().S3_SECRET_ACCESS_KEY
  },
  get PRACTICE_EXAMS_PER_DAY() {
    return loadEnv().PRACTICE_EXAMS_PER_DAY
  },
  get LIMIT_SESSION_PER_MINUTE() {
    return loadEnv().LIMIT_SESSION_PER_MINUTE
  },
  get LIMIT_VISITORS_PER_MINUTE() {
    return loadEnv().LIMIT_VISITORS_PER_MINUTE
  },
}
