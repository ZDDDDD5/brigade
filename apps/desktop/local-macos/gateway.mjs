import http from 'node:http'
import net from 'node:net'
import { fileURLToPath } from 'node:url'
import { localPairing } from './local-pair.mjs'

const pairing = localPairing(
  fileURLToPath(new URL('../../../', import.meta.url)),
  'http://127.0.0.1:3000',
)

const host = '127.0.0.1'
function dest(url) {
  const part = url.split('?', 1)[0].split('/')[1]
  if (part === 'parties') return 8788
  if (
    [
      'api',
      'runner',
      'git',
      'github',
      'desktop',
      'collab',
      'events',
      'hooks',
      'health',
      'ws',
      'ops',
    ].includes(part)
  )
    return 3001
  return 3002
}
const server = http.createServer((req, res) => {
  if (req.headers.host !== host + ':3000') {
    res.writeHead(421)
    res.end()
    return
  }
  if ((req.method === 'GET' || req.method === 'HEAD') && req.url.split('?', 1)[0] === '/') {
    res.writeHead(302, { Location: '/app' })
    res.end()
    return
  }
  if (req.url === '/ddbot-local/computer') {
    void pairing.handle(req, res)
    return
  }
  const target = http.request(
    {
      hostname: host,
      port: dest(req.url),
      path: req.url,
      method: req.method,
      headers: req.headers,
    },
    (upstream) => {
      res.writeHead(upstream.statusCode, upstream.rawHeaders)
      upstream.pipe(res)
    },
  )
  target.on('error', () => {
    if (!res.headersSent) res.writeHead(502)
    res.end('DD Bot 正在启动')
  })
  req.pipe(target)
})
server.on('upgrade', (req, socket, head) => {
  if (req.headers.host !== host + ':3000') {
    socket.destroy()
    return
  }
  const upstream = net.connect(dest(req.url), host, () => {
    const lines = [req.method + ' ' + req.url + ' HTTP/1.1']
    for (let i = 0; i < req.rawHeaders.length; i += 2)
      lines.push(req.rawHeaders[i] + ': ' + req.rawHeaders[i + 1])
    upstream.write(lines.join('\r\n') + '\r\n\r\n')
    if (head.length) upstream.write(head)
    upstream.pipe(socket).pipe(upstream)
  })
  upstream.on('error', () => socket.destroy())
  socket.on('error', () => upstream.destroy())
  socket.on('close', () => upstream.destroy())
})
server.listen(3000, host, () => {
  pairing.resume().catch(() => console.error('DD Bot could not resume its workspace runners'))
})
