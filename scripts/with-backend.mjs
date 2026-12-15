import { spawn } from 'node:child_process'
import { dirname } from 'node:path'
import { mkdir } from 'node:fs/promises'

const [command, ...args] = process.argv.slice(2)
if (!command) throw new Error('Missing frontend server command')

const binary = process.env.DEV_CHECK_BACKEND_BIN ?? '/usr/local/bin/dev-check-backend'
const history = process.env.MACHINE_HISTORY_FILE ?? '.data/machine-history.json'
await mkdir(dirname(history), { recursive: true })
const children = []
let stopping = false
let result = 0
let killTimer

function stop(status) {
  if (stopping) return
  stopping = true
  result = status
  for (const child of children) child.kill('SIGTERM')
  killTimer = setTimeout(() => {
    for (const child of children) child.kill('SIGKILL')
  }, 8000)
  killTimer.unref()
}

process.on('SIGTERM', () => stop(0))
process.on('SIGINT', () => stop(0))

function start(program, parameters) {
  const child = spawn(program, parameters, { stdio: 'inherit' })
  children.push(child)
  return new Promise(resolve => {
    child.once('error', error => {
      console.error(`Could not start ${program}`, error)
      stop(1)
    })
    child.once('close', code => {
      stop(code ?? 1)
      resolve()
    })
  })
}

await Promise.all([start(binary, []), start(command, args)])
clearTimeout(killTimer)
process.exitCode = result
