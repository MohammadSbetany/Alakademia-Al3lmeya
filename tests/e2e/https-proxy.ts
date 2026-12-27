import { execFileSync } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { request as httpRequest } from 'node:http'
import { createServer } from 'node:https'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

// HTTPS in front of the site, as the host would have it, so that WebKit keeps the Secure session cookie. The key and
// the certificate are made for this run only

export async function startHttpsProxy(port: number, sitePort: number) {
  const dir = mkdtempSync(join(tmpdir(), 'e2e-certificate-'))
  const [key, cert] = [join(dir, 'key.pem'), join(dir, 'cert.pem')]
  execFileSync('openssl', [
    'req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-days', '2', '-subj', '/CN=localhost',
    '-addext', 'subjectAltName=DNS:localhost', '-keyout', key, '-out', cert,
  ], { stdio: 'pipe' })
  const options = { key: readFileSync(key), cert: readFileSync(cert) }
  rmSync(dir, { recursive: true })

  const server = createServer(options, (request, response) => {
    // The headers stay as they are: the site compares Host with Origin
    const { url: path, method, headers } = request
    const forward = httpRequest({ host: 'localhost', port: sitePort, path, method, headers }, (answer) => {
      response.writeHead(answer.statusCode!, answer.rawHeaders)
      answer.on('error', () => response.destroy()).pipe(response)
    })
    forward.on('error', () => response.destroy())
    response.on('close', () => forward.destroy())
    request.pipe(forward)
  })
  await new Promise<void>((resolve, reject) => server.once('error', reject).listen(port, resolve))
  return () => {
    server.closeAllConnections()
    return new Promise<void>((resolve) => server.close(() => resolve()))
  }
}
