import { hash, verify } from '@node-rs/argon2'
import { convertArabicDigits } from '@/lib/security'

// Every stored hash starts with this. Changing OPTIONS also needs a plan for the old hashes.
const PREFIX = '$argon2id$v=19$m=19456,t=2,p=1$'
const OPTIONS = { algorithm: 2 /* argon2id */, memoryCost: 19456, timeCost: 2, parallelism: 1 }

// The hash of a random password that was never saved. It is fixed, because making it
// on the first use would make the first dummy check slower than a real one.
const DUMMY_HASH = `${PREFIX}lIv8+Ul3sC2BD/hx0pi43Q$/hdIjrm3cqWuXGmfJGlHGHMVbnjFi8KjBGIidGacLHY`

// The same password must work on an Arabic and an English keyboard.
// Changing this breaks the passwords that are already saved.
const normalize = convertArabicDigits

export function hashPassword(password: string): Promise<string> {
  return hash(normalize(password), OPTIONS)
}

/** A stored hash that cannot be used counts as a wrong password */
export async function verifyPassword(storedHash: string, password: string): Promise<boolean> {
  try {
    // verify() takes the cost from the hash: a damaged number there could use all the memory
    if (storedHash.startsWith(PREFIX)) return await verify(storedHash, normalize(password))
  } catch {
    // Handled below, without the details of the error
  }
  console.error('A stored password hash cannot be used, so the password counts as wrong')
  await runDummyPasswordCheck()
  return false
}

/** Takes as long as a real check, so the time does not show whether an account exists */
export async function runDummyPasswordCheck(): Promise<void> {
  await verify(DUMMY_HASH, 'dummy')
}
