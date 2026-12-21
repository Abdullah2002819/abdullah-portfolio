// Local copy of the live setup: static files, the server function and a small stand-in for Redis.
// Run: npm run dev     Data is kept in .local/ and never deployed.
import {createServer} from 'node:http'
import {readFile, writeFile, mkdir, stat} from 'node:fs/promises'
import {existsSync, readFileSync, createReadStream} from 'node:fs'
import {randomBytes} from 'node:crypto'
import {join, normalize, extname, dirname} from 'node:path'
import {fileURLToPath} from 'node:url'
import {fakeRedis} from './fake-redis.mjs'

const root = dirname(dirname(fileURLToPath(import.meta.url)))
const local = join(root, '.local')
const port = Number(process.env.PORT) || 3000
await mkdir(local, {recursive: true})

const envFile = join(local, 'env')
if (!existsSync(envFile)) await writeFile(envFile, `ADMIN_PASSWORD=${randomBytes(12).toString('base64url')}\nSESSION_SECRET=${randomBytes(32).toString('hex')}\n`, {mode: 0o600})
for (const line of readFileSync(envFile, 'utf8').split('\n')) {
  const at = line.indexOf('=')
  if (at > 0) process.env[line.slice(0, at)] ??= line.slice(at + 1)
}
const dataFile = join(local, 'data.json')
const store = fakeRedis(existsSync(dataFile) ? JSON.parse(readFileSync(dataFile, 'utf8')) : {}, data => writeFile(dataFile, JSON.stringify(data)))
process.env.KV_REST_API_URL = `http://127.0.0.1:${port}/__redis`
process.env.KV_REST_API_TOKEN = randomBytes(16).toString('hex')

const {default: site} = await import('../api/site.mjs')
const {headers: rules} = JSON.parse(await readFile(join(root, 'vercel.json'), 'utf8'))
const types = {'.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.svg': 'image/svg+xml', '.webp': 'image/webp', '.jpg': 'image/jpeg', '.mp4': 'video/mp4', '.json': 'application/json', '.txt': 'text/plain', '.xml': 'application/xml'}
const read = async request => { const parts = []; for await (const part of request) parts.push(part); return Buffer.concat(parts) }

createServer(async (request, response) => {
  try {
    const url = new URL(request.url, `http://${request.headers.host}`)
    if (url.pathname === '/__redis') {
      if (request.headers.authorization !== 'Bearer ' + process.env.KV_REST_API_TOKEN) return response.writeHead(401).end('{}')
      return response.writeHead(200, {'content-type': 'application/json'}).end(JSON.stringify({result: store(JSON.parse(await read(request)))}))
    }
    for (const rule of rules) if (new RegExp('^' + rule.source + '$').test(url.pathname)) for (const {key, value} of rule.headers) if (key !== 'Strict-Transport-Security') response.setHeader(key, value.replace('; upgrade-insecure-requests', ''))
    if (url.pathname === '/api/site') {
      const body = ['GET', 'HEAD'].includes(request.method) ? undefined : await read(request)
      const answer = await site.fetch(new Request(url, {method: request.method, headers: request.headers, body}))
      return response.writeHead(answer.status, Object.fromEntries(answer.headers)).end(await answer.text())
    }
    let path = normalize(decodeURIComponent(url.pathname)).replace(/\/$/, '/index.html')
    if (!extname(path)) path += '.html'
    let file = join(root, path), status = 200
    if (!file.startsWith(root + '/') || path.includes('/.') || !existsSync(file)) { file = join(root, '404.html'); status = 404 }
    const {size} = await stat(file)
    const range = /^bytes=(\d+)-(\d*)$/.exec(request.headers.range || '')
    const base = {'content-type': types[extname(file)] || 'application/octet-stream', 'accept-ranges': 'bytes', 'cache-control': 'no-cache'}
    if (range && status === 200) {
      const start = Number(range[1]), end = Math.min(range[2] ? Number(range[2]) : size - 1, size - 1)
      response.writeHead(206, {...base, 'content-range': `bytes ${start}-${end}/${size}`, 'content-length': end - start + 1})
      return createReadStream(file, {start, end}).on('error', () => response.destroy()).pipe(response)
    }
    response.writeHead(status, {...base, 'content-length': size})
    createReadStream(file).on('error', () => response.destroy()).pipe(response)
  } catch (error) {
    console.error(error)
    if (!response.headersSent) response.writeHead(500)
    response.end()
  }
}).listen(port, '127.0.0.1', () => console.log(`Site:  http://localhost:${port}/\nAdmin: http://localhost:${port}/admin\nThe local admin password is in .local/env`))
