import type { Monaco } from '@monaco-editor/react'

const dotenv = 'dev-check-dotenv'

export function projectFileLanguage(path: string) {
  const name = path.slice(path.lastIndexOf('/') + 1)
  if (/\.env(?:[._-].+)?$/i.test(name)) return dotenv
  if (/^(?:dockerfile|containerfile)(?:[._-].*)?$/i.test(name)) return 'dockerfile'
  return undefined
}

export function registerProjectFileSyntax(monaco: Monaco) {
  if (monaco.languages.getLanguages().some(language => language.id === dotenv)) return
  monaco.languages.register({ id: dotenv, aliases: ['Dotenv'] })
  monaco.languages.setLanguageConfiguration(dotenv, {
    comments: { lineComment: '#' },
    brackets: [['{', '}']],
    autoClosingPairs: [{ open: '"', close: '"' }, { open: "'", close: "'" }, { open: '{', close: '}' }],
  })
  monaco.languages.setMonarchTokensProvider(dotenv, {
    includeLF: true,
    tokenizer: {
      root: [
        [/^\s*#.*/, 'comment'],
        [/^(\s*)(export)(\s+)([\w.-]+)(\s*)(=)/, ['white', 'keyword', 'white', 'variable', 'white', { token: 'delimiter', next: '@value' }]],
        [/^(\s*)([\w.-]+)(\s*)(=)/, ['white', 'variable', 'white', { token: 'delimiter', next: '@value' }]],
      ],
      value: [
        [/#.*/, 'comment'],
        [/\$\{[^}]+\}|\$[A-Za-z_]\w*/, 'variable'],
        [/"(?:[^"\\]|\\.)*"|'[^']*'/, 'string'],
        [/[^$#'"\s]+/, 'string'],
        [/./, 'string'],
        [/\n/, { token: '', next: '@pop' }],
      ],
    },
  })
}
