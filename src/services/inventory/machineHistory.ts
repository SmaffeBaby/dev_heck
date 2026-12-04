import { redirect } from '@tanstack/react-router'
import { createServerFn } from '@tanstack/react-start'
import { getCurrentUser } from '../auth/session'
import { readMachineHistory } from './machineHistory.server'

export const getMachineHistory = createServerFn({ method: 'GET' }).handler(async () => {
  if (!await getCurrentUser()) throw redirect({ to: '/login' })
  return readMachineHistory()
})
