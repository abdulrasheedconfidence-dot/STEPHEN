import { createServer } from 'node:http'
import { handleRequest } from './api-handler.js'

try { process.loadEnvFile() } catch (error) { if (error.code !== 'ENOENT') throw error }

const port = Number(process.env.API_PORT || 8787)
const host = process.env.API_HOST || '127.0.0.1'

const server = createServer(async (incoming, outgoing) => {
  try {
    const chunks = []
    for await (const chunk of incoming) chunks.push(chunk)
    const method = incoming.method || 'GET'
    const body = ['GET', 'HEAD'].includes(method) ? undefined : Buffer.concat(chunks)
    const request = new Request(`http://${incoming.headers.host || 'localhost'}${incoming.url || '/'}`, {
      method,
      headers: incoming.headers,
      ...(body?.length ? { body, duplex: 'half' } : {}),
    })
    const result = await handleRequest(request)
    outgoing.writeHead(result.status, Object.fromEntries(result.headers.entries()))
    outgoing.end(Buffer.from(await result.arrayBuffer()))
  } catch {
    outgoing.writeHead(500, { 'content-type': 'application/json; charset=utf-8' })
    outgoing.end(JSON.stringify({ error: 'Something went wrong. Please try again.' }))
  }
})

server.listen(port, host, () => console.log(`Storefront API listening at http://${host}:${port}`))

for (const signal of ['SIGINT', 'SIGTERM']) process.on(signal, () => server.close(() => process.exit(0)))

export { server }
