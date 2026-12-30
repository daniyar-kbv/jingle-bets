import { createReadStream } from 'node:fs'
import { resolve } from 'node:path'
import { defineConfig } from 'vite'
import { avatars } from './src/registration/avatars.ts'

export default defineConfig({
  server: {
    host: '127.0.0.1',
    fs: { deny: [
      '.env', '.env.*', '*.{crt,pem}', '**/.git/**', '**/private/**',
      '**/chatgpt/**', '**/AGENTS.override.md', '**/source-documents/raw/**', '**/assets/supplied/**',
    ] },
  },
  plugins: [{
    name: 'local-portraits',
    apply: 'serve',
    configureServer(server) {
      server.middlewares.use('/__local-avatars', (request, response, next) => {
        const name = /^\/([a-z]+)\.png$/.exec(request.url ?? '')?.[1]
        if (request.method !== 'GET' || !name || !Object.hasOwn(avatars, name)) return next()
        const file = createReadStream(resolve(server.config.root, 'private/local/avatars/collection', `${name}.png`))
        file.once('open', () => {
          response.setHeader('Content-Type', 'image/png')
          response.setHeader('Cache-Control', 'no-store')
          file.pipe(response)
        })
        file.once('error', () => {
          response.statusCode = 404
          response.end()
        })
      })
    },
  }],
})
