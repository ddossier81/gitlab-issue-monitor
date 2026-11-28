import { createApp } from './app.js'
import { loadConfig } from './config/env.js'
import { createGitLabClient } from './services/gitlab.js'
import { createLiveUpdates } from './services/live-updates.js'

const config = loadConfig()
const liveUpdates = createLiveUpdates()

const app = createApp({
  gitlab: createGitLabClient(config.gitlab),
  liveUpdates,
  webhookSecret: config.webhookSecret,
  isProduction: config.isProduction
})

const server = app.listen(config.port, config.host, () => {
  console.log(`Issue Radar listening on http://${config.host}:${config.port}`)
})

liveUpdates.attach(server)

for (const signal of ['SIGINT', 'SIGTERM']) {
  process.on(signal, () => {
    server.closeAllConnections()
    server.close(() => process.exit(0))
  })
}
