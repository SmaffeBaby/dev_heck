import type { editor } from 'monaco-editor'
// Adapted from FileTerm (fb2831f). See LICENSE in this directory.
type FileContentSnapshot = { name: string; content: string; source: 'local' | 'remote' }
type RemoteSystemPlatform = 'linux' | 'busybox' | 'darwin' | 'freebsd'

export function loadFileEditorModel(
  editor: typeof import('monaco-editor').editor,
  model: editor.ITextModel,
  file: FileContentSnapshot,
  remotePlatform?: RemoteSystemPlatform
) {
  // Loading through the React value prop can normalize LF to an empty Windows model's CRLF.
  if (model.getValue(editor.EndOfLinePreference.TextDefined, true) !== file.content) model.setValue(file.content)

  const posixRemote =
    file.source === 'remote' &&
    (remotePlatform === 'linux' ||
      remotePlatform === 'busybox' ||
      remotePlatform === 'darwin' ||
      remotePlatform === 'freebsd')
  const shellScript =
    /\.(?:sh|bash|zsh|ksh|fish)$/i.test(file.name) || /^#![^\r\n]*\b(?:sh|bash|dash|zsh|ksh|fish)\b/.test(file.content)
  if (!/[\r\n]/.test(file.content) && (posixRemote || shellScript)) {
    model.setEOL(editor.EndOfLineSequence.LF)
  }
}
