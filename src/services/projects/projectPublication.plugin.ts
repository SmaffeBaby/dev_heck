import { definePlugin } from 'nitro'
import { startProjectPublicationWorker } from './projectPublicationWorker.server'

export default definePlugin(app => {
  app.hooks.hook('close', startProjectPublicationWorker())
})
