import { createReadStream } from 'node:fs'
import { readFile } from 'node:fs/promises'
import { Readable } from 'node:stream'
import { Decrypter } from 'age-encryption'
import { errorCode, Refusal } from '@/lib/operations/deploy-database'

/** The private key from a file, as `age-keygen` writes it. No error has the path: somebody can type the key itself there */
export async function readPrivateKey(file: string): Promise<Decrypter> {
  let text: string
  try {
    text = await readFile(file, 'utf8')
  } catch (error) {
    throw new Refusal(`the file of the private key cannot be read: ${errorCode(error)}`)
  }
  const keys = text.split('\n').map((line) => line.trim()).filter((line) => line && !line.startsWith('#'))
  const key = new Decrypter()
  try {
    if (keys.length === 0) throw new Error()
    for (const line of keys) key.addIdentity(line)
  } catch {
    throw new Refusal('the file of the private key has no key of age, which begins with AGE-SECRET-KEY-')
  }
  return key
}

/** Why a file could not be decrypted, without the text of the error */
export function decryptProblem(error: unknown): Refusal {
  if (error instanceof Refusal) return error
  const { code, message = '' } = error as { code?: string; message?: string }
  if (code) return new Refusal(`the encrypted file cannot be read: ${errorCode(error)}`)
  if (/no identity matched/.test(message)) return new Refusal('the file was encrypted for another key')
  return new Refusal('the file is damaged or cut off')
}

/** Every part of 64 KB is checked before it comes out. The end of a file that was cut off fails too, but only at the end */
export async function openEncrypted(file: string, key: Decrypter): Promise<ReadableStream<Uint8Array>> {
  const source = createReadStream(file)
  try {
    return await key.decrypt(Readable.toWeb(source) as ReadableStream<Uint8Array>)
  } catch (error) {
    source.destroy()
    throw decryptProblem(error)
  }
}

/** Reads the whole file once, and throws when anything is wrong with it */
export async function checkEncrypted(file: string, key: Decrypter): Promise<void> {
  const stream = await openEncrypted(file, key)
  try {
    for await (const _ of stream);
  } catch (error) {
    throw decryptProblem(error)
  }
}
