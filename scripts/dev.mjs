import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { watch } from 'node:fs'
import './monaco-assets.mjs'

let backend
let building = false
let pending = false
let timer

async function rebuild() {
  pending = true
  if (building) return
  building = true
  while (pending) {
    pending = false
    const cargo = spawn('cargo', [
      'build', '--locked', '--manifest-path', 'backend/Cargo.toml', '--bin', 'dev-check-backend',
    ], { stdio: 'inherit' })
    const [code] = await once(cargo, 'exit')
    if (code !== 0 || pending) continue

    // Keep serving the last successful build until its replacement is ready.
    if (backend?.exitCode === null && !backend.signalCode) {
      backend.kill('SIGTERM')
      const force = setTimeout(() => backend.kill('SIGKILL'), 5000)
      await once(backend, 'exit')
      clearTimeout(force)
    }
    backend = spawn('./target/debug/dev-check-backend', { stdio: 'inherit' })
  }
  building = false
}

for (const path of ['backend/src', 'backend/Cargo.toml', 'backend/Cargo.lock', 'backend/magnat-ca.crt']) {
  watch(path, { recursive: true }, () => {
    clearTimeout(timer)
    timer = setTimeout(rebuild, 250)
  })
}
await rebuild()

// Keep Vite's dependency optimizer out of the initial Cargo build.
const { createServer } = await import('vite')
const vite = await createServer({ server: { host: '0.0.0.0', strictPort: true } })
await vite.listen()
vite.printUrls()
