import { hmacWithSecrets, siteSecrets } from '@/lib/security'

/**
 * What the database remembers of the secret (design §7.1). Made like the value of an ID number, but no ID number has
 * letters, so it never belongs to a person. The secret cannot be found from it. Never log it.
 */
export const secretCheckValue = (secrets = siteSecrets()): string => hmacWithSecrets('check value', secrets)
