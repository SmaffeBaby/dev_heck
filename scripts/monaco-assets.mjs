import { cp, mkdir, readdir, readFile, writeFile } from 'node:fs/promises'

const source = new URL('../node_modules/monaco-editor/', import.meta.url)
const target = new URL('../public/assets/monaco/', import.meta.url)
const distribution = new URL('vs/', target)

await mkdir(target, { recursive: true })
await Promise.all([
  cp(new URL('min/vs/', source), distribution, { recursive: true }),
  cp(new URL('LICENSE', source), new URL('LICENSE', target)),
  cp(new URL('ThirdPartyNotices.txt', source), new URL('ThirdPartyNotices.txt', target)),
])

for (const entry of await readdir(distribution, { recursive: true })) {
  if (!entry.endsWith('.js')) continue
  const file = new URL(entry, distribution)
  const contents = await readFile(file, 'utf8')
  // Monaco 0.53 AMD chunks declare minified helpers outside their factories.
  // Isolate those helpers so parallel script loads cannot overwrite them.
  if (/(?:^|;)define\("vs\//m.test(contents)) {
    await writeFile(file, `(function () {\n${contents}\n}).call(globalThis);\n`)
  }
}
