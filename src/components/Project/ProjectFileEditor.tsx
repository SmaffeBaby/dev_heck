import Editor, { loader, type OnMount } from '@monaco-editor/react'
import type { editor as MonacoEditor } from 'monaco-editor'
import { useEffect, useRef } from 'react'
import { installFileEditorLineEndings } from './fileterm/file-editor-line-endings'
import { loadFileEditorModel } from './fileterm/file-editor-model'
import { trackProjectFileChanges } from './projectFileChanges'
import { projectFileLanguage, registerProjectFileSyntax } from './projectFileSyntax'
import './project-file-changes.css'

loader.config({ paths: { vs: '/assets/monaco/vs' } })

interface Props {
  path: string
  content: string
  saving: boolean
  showWhitespace: boolean
  onChange: (content: string) => void
  onSave: () => void
}

export default function ProjectFileEditor({ path, content, saving, showWhitespace, onChange, onSave }: Props) {
  const instance = useRef<MonacoEditor.IStandaloneCodeEditor | null>(null)
  const textDefined = useRef<MonacoEditor.EndOfLinePreference>(0)
  const setBaseline = useRef<(savedContent: string) => void>(null)
  const save = useRef(onSave)
  save.current = onSave

  useEffect(() => { setBaseline.current?.(content) }, [content])

  const mount: OnMount = (editor, monaco) => {
    instance.current = editor
    textDefined.current = monaco.editor.EndOfLinePreference.TextDefined
    const model = editor.getModel()
    if (model) loadFileEditorModel(monaco.editor, model, { name: path, content, source: 'remote' }, 'linux')
    installFileEditorLineEndings(monaco.editor, editor)
    setBaseline.current = trackProjectFileChanges(monaco.editor, editor, content)
    editor.addCommand(monaco.KeyMod.CtrlCmd | monaco.KeyCode.KeyS, () => save.current())
  }

  return <Editor
    height="100%"
    path={`dev-check-project:///${path.split('/').map(encodeURIComponent).join('/')}`}
    defaultLanguage={projectFileLanguage(path)}
    defaultValue={content}
    loading={<p className="file-browser-message" role="status">Загружаем редактор…</p>}
    beforeMount={registerProjectFileSyntax}
    onMount={mount}
    onChange={value => onChange(instance.current?.getModel()?.getValue(textDefined.current, true) ?? value ?? '')}
    options={{
      accessibilitySupport: 'auto',
      ariaLabel: `Редактор файла ${path}`,
      automaticLayout: true,
      lineDecorationsWidth: 9,
      minimap: { enabled: false },
      readOnly: saving,
      renderWhitespace: showWhitespace ? 'all' : 'none',
      scrollBeyondLastLine: false,
      tabSize: 2,
    }}
  />
}
