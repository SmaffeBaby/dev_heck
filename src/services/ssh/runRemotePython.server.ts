import { timingSafeEqual } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import { StringDecoder } from 'node:string_decoder'
import { Client } from 'ssh2'
import type { Environment } from '../../types/shared/inventory'

const MAX_OUTPUT = 1024 * 1024

function shellQuote(value: string) {
  return `'${value.replaceAll("'", "'\"'\"'")}'`
}

export async function runRemotePython(
  id: Environment,
  file: 'server-inventory.py' | 'dev-projects.py' | 'dev-trash.py' | 'publish-project.py' | 'publish-public-project.py' | 'container-actions.py' | 'project-files.py' | 'machine-metrics.py' | 'project-git.py',
  args: string[],
  options: { timeout: number; passSudoPassword?: boolean; input?: string; onLine?: (line: string) => void },
): Promise<{ code: number; output: string }> {
  const prefix = `INVENTORY_${id.toUpperCase()}_`
  const host = process.env.INVENTORY_HOST
  const port = Number(process.env[`${prefix}PORT`])
  const username = process.env[`${prefix}USER`]
  const password = process.env[`${prefix}PASSWORD`]
  const key = Buffer.from(process.env[`${prefix}HOST_KEY`] ?? '', 'base64')
  if (!host || !Number.isInteger(port) || port < 1 || port > 65_535 || !username || !password || !key.length) {
    throw new Error('Missing inventory SSH configuration')
  }
  const files = file === 'server-inventory.py'
    ? ['machine-metrics.py', 'storage-inventory.py', 'project-containers.py', file]
    : file === 'dev-projects.py' ? ['project-containers.py', 'project-scaffold.py', file]
      : file === 'project-files.py' ? ['project-containers.py', file]
        : file === 'publish-public-project.py' ? ['project-scaffold.py', 'public-site-container.py', file]
          : file === 'container-actions.py' ? ['project-containers.py', 'public-site-container.py', file] : [file]
  const sources = await Promise.all(files.map(name => readFile(`scripts/${name}`, 'utf8')))
  const script = file === 'machine-metrics.py'
    ? `${sources[0]}\nimport json\nprint(json.dumps(machine_metrics()))`
    : sources.join('\n')
  const runner = file === 'publish-project.py' || file === 'publish-public-project.py' ? 'sudo -S -p \'\' -- python3' : 'python3'
  const command = `timeout ${options.timeout}s ${runner} -c ${shellQuote(script)} ${args.map(shellQuote).join(' ')}`

  return new Promise((resolve, reject) => {
    const client = new Client()
    const timer = setTimeout(fail, (options.timeout + 9) * 1000)
    const chunks: Buffer[] = []
    const decoder = options.onLine ? new StringDecoder('utf8') : null
    let partial = ''
    let size = 0
    let settled = false

    function close() {
      settled = true
      clearTimeout(timer)
      client.end()
    }

    function fail() {
      if (settled) return
      close()
      reject(new Error('SSH operation unavailable'))
    }

    client.once('error', fail).once('close', fail).once('ready', () => {
      client.exec(command, (error, stream) => {
        if (error) return fail()
        stream.on('data', (chunk: Buffer) => {
          if (settled) return
          size += chunk.length
          if (size > MAX_OUTPUT) return fail()
          chunks.push(chunk)
          if (decoder && options.onLine) {
            const lines = (partial + decoder.write(chunk)).split('\n')
            partial = lines.pop() ?? ''
            for (const line of lines) options.onLine(line)
          }
        })
        stream.stderr.resume()
        stream.once('error', fail).once('close', (code: number) => {
          if (settled) return
          if (!Number.isInteger(code)) return fail()
          if (decoder && options.onLine) {
            const finalLine = partial + decoder.end()
            if (finalLine) options.onLine(finalLine)
          }
          close()
          resolve({ code, output: Buffer.concat(chunks).toString('utf8') })
        })
      stream.end(options.passSudoPassword ? `${password}\n` : options.input)
      })
    }).connect({
      host, port, username, password,
      readyTimeout: 8000,
      algorithms: { serverHostKey: ['ssh-ed25519'] },
      hostVerifier: (presented: Buffer) => presented.length === key.length && timingSafeEqual(presented, key),
    })
  })
}
