import http from 'node:http'

/**
 * A tiny pass-through server in front of the production build, for the update tests. It serves everything as is, except
 * that `sw.js` can be given another version string, which is exactly what a new deployment looks like to the browser.
 * (Playwright cannot intercept the browser's own service-worker update check, so the change has to come from the server.)
 */
export async function startVersionProxy(targetPort: number, port: number) {
  let version: string | null = null
  const server = http.createServer((req, res) => {
    const upstream = http.request({ host: 'localhost', port: targetPort, path: req.url, method: req.method, headers: { ...req.headers, host: `localhost:${targetPort}`, 'accept-encoding': 'identity' } }, (up) => {
      if (req.url?.startsWith('/sw.js') && version) {
        const chunks: Buffer[] = []
        up.on('data', (c: Buffer) => chunks.push(c))
        up.on('end', () => {
          const body = Buffer.concat(chunks).toString('utf8').replace(/const VERSION = '[0-9a-f]{12}'/, `const VERSION = '${version}'`)
          res.writeHead(200, { 'content-type': 'text/javascript', 'cache-control': 'no-cache' })
          res.end(body)
        })
        return
      }
      res.writeHead(up.statusCode ?? 502, up.headers)
      up.pipe(res)
    })
    upstream.on('error', () => {
      res.writeHead(502)
      res.end()
    })
    req.pipe(upstream)
  })
  await new Promise<void>((resolve) => server.listen(port, resolve))
  return {
    origin: `http://localhost:${port}`,
    setVersion: (v: string | null) => void (version = v),
    close: () => new Promise<void>((resolve) => server.close(() => resolve())),
  }
}
