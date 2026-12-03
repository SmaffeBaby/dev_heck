import { useRef, useState } from 'react'

export function useDeleteProjectDialog(projectName: string) {
  const dialog = useRef<HTMLDialogElement>(null)
  const [confirmation, setConfirmation] = useState('')

  function open() {
    setConfirmation('')
    dialog.current?.showModal()
  }

  function close() {
    dialog.current?.close()
  }

  return { dialog, confirmation, setConfirmation, open, close, canDelete: confirmation === projectName }
}
