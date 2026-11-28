import { WebSocket, WebSocketServer } from 'ws'

const PING_INTERVAL_MS = 30_000

/**
 * Creates the WebSocket hub that pushes issue events to open dashboards.
 *
 * @returns {{attach: (server: import('node:http').Server) => void, broadcast: (message: object) => number, clientCount: () => number}} hub
 */
export function createLiveUpdates () {
  const wss = new WebSocketServer({ noServer: true })

  wss.on('connection', (client) => {
    client.isAlive = true
    client.on('pong', () => { client.isAlive = true })
    client.on('error', console.error)
  })

  return {
    /**
     * Starts accepting WebSocket connections on an HTTP server.
     *
     * @param {import('node:http').Server} server - HTTP server to attach to.
     */
    attach (server) {
      server.on('upgrade', (request, socket, head) => {
        wss.handleUpgrade(request, socket, head, (client) => wss.emit('connection', client, request))
      })

      // Browsers that vanish without closing (sleep, lost network) never answer
      // pings; terminating them keeps the client list accurate.
      const pingTimer = setInterval(() => {
        for (const client of wss.clients) {
          if (!client.isAlive) {
            client.terminate()
            continue
          }
          client.isAlive = false
          client.ping()
        }
      }, PING_INTERVAL_MS)

      server.on('close', () => {
        clearInterval(pingTimer)
        wss.close()
      })
    },

    /**
     * Sends a message to every connected dashboard.
     *
     * @param {object} message - JSON-serializable message.
     * @returns {number} number of clients the message was sent to
     */
    broadcast (message) {
      const payload = JSON.stringify(message)
      let sent = 0

      for (const client of wss.clients) {
        if (client.readyState === WebSocket.OPEN) {
          client.send(payload)
          sent++
        }
      }
      return sent
    },

    clientCount: () => wss.clients.size
  }
}
