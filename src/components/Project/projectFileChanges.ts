import { diffArrays } from 'diff'
import type { editor as MonacoEditor } from 'monaco-editor'

type ChangeKind = 'added' | 'modified' | 'deleted' | 'deleted-at-end'

interface ChangeRange {
  kind: ChangeKind
  start: number
  end: number
}

const descriptions: Record<ChangeKind, string> = {
  added: 'Добавленные строки',
  modified: 'Изменённые строки',
  deleted: 'Удалённые строки',
  'deleted-at-end': 'Удалённые строки',
}

function lines(text: string) {
  return text === '' ? [] : text.split('\n')
}

export function projectFileChangeRanges(original: string, modified: string): ChangeRange[] {
  if (original === modified) return []
  const before = lines(original)
  const after = lines(modified)
  const changes = diffArrays(before, after, { timeout: 40 })

  const ranges: ChangeRange[] = []
  let line = 1
  let added = 0
  let removed = 0

  function finishChange() {
    const paired = Math.min(added, removed)
    if (paired) ranges.push({ kind: 'modified', start: line, end: line + paired - 1 })
    if (added > paired) ranges.push({ kind: 'added', start: line + paired, end: line + added - 1 })
    if (removed > added) {
      const followingLine = line + added
      const atEnd = followingLine > Math.max(1, after.length)
      const markerLine = atEnd ? after.length : followingLine
      ranges.push({ kind: atEnd ? 'deleted-at-end' : 'deleted', start: markerLine, end: markerLine })
    }
    line += added
    added = 0
    removed = 0
  }

  if (!changes) {
    // Limit work on large rewrites while preserving the common prefix and suffix.
    let prefix = 0
    while (prefix < Math.min(before.length, after.length) && before[prefix] === after[prefix]) prefix++
    let suffix = 0
    while (suffix < Math.min(before.length, after.length) - prefix
        && before[before.length - 1 - suffix] === after[after.length - 1 - suffix]) suffix++
    line += prefix
    removed = before.length - prefix - suffix
    added = after.length - prefix - suffix
    finishChange()
    return ranges
  }

  for (const change of changes) {
    if (change.added) added += change.count
    else if (change.removed) removed += change.count
    else {
      finishChange()
      line += change.count
    }
  }
  finishChange()
  return ranges
}

export function trackProjectFileChanges(
  editor: typeof import('monaco-editor').editor,
  instance: MonacoEditor.IStandaloneCodeEditor,
  savedContent: string,
) {
  const decorations = instance.createDecorationsCollection()
  let baseline = ''
  let timer: ReturnType<typeof setTimeout> | undefined

  function update() {
    const model = instance.getModel()
    if (!model) return decorations.clear()
    const modified = model.getValue(editor.EndOfLinePreference.LF)
    decorations.set(projectFileChangeRanges(baseline, modified).map(({ kind, start, end }) => ({
      range: { startLineNumber: start, startColumn: 1, endLineNumber: end, endColumn: 1 },
      options: {
        isWholeLine: true,
        stickiness: editor.TrackedRangeStickiness.NeverGrowsWhenTypingAtEdges,
        linesDecorationsClassName: `project-file-change project-file-change--${kind}`,
        linesDecorationsTooltip: descriptions[kind],
      },
    })))
  }

  function setBaseline(content: string) {
    baseline = content.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n')
    clearTimeout(timer)
    update()
  }

  const listener = instance.onDidChangeModelContent(() => {
    clearTimeout(timer)
    timer = setTimeout(update, 100)
  })
  instance.onDidDispose(() => {
    clearTimeout(timer)
    listener.dispose()
  })

  setBaseline(savedContent)
  return setBaseline
}
