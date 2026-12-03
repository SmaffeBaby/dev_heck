import { useRef, useState } from 'react'
import { emptyTrashConfirmation, type TrashEntry } from '../../utils/Trash/trash'

export function useTrashDialog(entries: TrashEntry[]) {
  const dialog = useRef<HTMLDialogElement>(null)
  const [entry, setEntry] = useState<TrashEntry | null>(null)
  const [input, setInput] = useState('')

  function open(selected: TrashEntry | null) {
    setEntry(selected)
    setInput('')
    dialog.current?.showModal()
  }

  const expected = entry?.name ?? emptyTrashConfirmation
  return {
    dialog, entry, input, setInput, open, close: () => dialog.current?.close(), expected,
    selected: entry ? [entry] : entries,
    canSubmit: input === expected && entries.length > 0,
  }
}
