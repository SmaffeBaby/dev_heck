import { definePlugin } from 'nitro'
import { startMachineHistory } from './machineHistory.server'

export default definePlugin((app) => {
  app.hooks.hook('close', startMachineHistory())
})
