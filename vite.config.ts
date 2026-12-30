import { defineConfig } from 'vite'

export default defineConfig({
  server: {
    host: '127.0.0.1',
    fs: { deny: [
      '.env', '.env.*', '*.{crt,pem}', '**/.git/**', '**/private/**',
      '**/chatgpt/**', '**/AGENTS.override.md', '**/source-documents/raw/**', '**/assets/supplied/**',
    ] },
  },
})
