import { useState } from 'react'
import { getPublicationGuide } from '../../utils/Project/publication'

export function useProjectPublication(name: string) {
  const guide = getPublicationGuide(name)
  const [copyStatus, setCopyStatus] = useState<'idle' | 'copied' | 'manual'>('idle')

  async function copyPrompt() {
    try {
      await navigator.clipboard.writeText(guide.prompt)
      setCopyStatus('copied')
    } catch {
      setCopyStatus('manual')
    }
  }

  return { guide, copyStatus, copyPrompt }
}
