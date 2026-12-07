import tailwindcss from '@tailwindcss/vite'
import { tanstackStart } from '@tanstack/react-start/plugin/vite'
import react from '@vitejs/plugin-react'
import { nitro } from 'nitro/vite'
import * as simpleIcons from 'simple-icons'
import { defineConfig } from 'vite'

export default defineConfig({
  server: { port: 3000 },
  define: {
    __SIMPLE_ICON_SLUGS__: JSON.stringify(Object.values(simpleIcons).map(icon => icon.slug)),
  },
  plugins: [tailwindcss(), tanstackStart(), nitro({
    features: { websocket: true },
    handlers: [{ route: '/api/console/:environment', handler: './src/services/ssh/console.server.ts' }],
    plugins: ['./src/services/inventory/machineHistory.plugin.ts'],
  }), react()],
})
