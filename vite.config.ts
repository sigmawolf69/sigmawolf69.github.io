import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import { fileURLToPath, URL } from 'node:url'

export default defineConfig(({ mode }) => ({
  base: '/',
  plugins: [
    react(),
    tailwindcss(),
    {
      name: 'fictional-ui-preview',
      apply: 'serve',
      transformIndexHtml: mode === 'ui-demo' ? {
        order: 'pre',
        handler: (html) => html.replace(
          /<head>[\s\S]*?<\/head>/i,
          '<head><meta charset="UTF-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta name="robots" content="noindex"><title>Framefield · UI preview</title></head>',
        ).replace('Loading video library…', 'Loading film library…'),
      } : undefined,
    },
  ],
  resolve: { alias: { '@': fileURLToPath(new URL('./src', import.meta.url)) } },
  build: { target: 'esnext', assetsInlineLimit: 0 },
}))
