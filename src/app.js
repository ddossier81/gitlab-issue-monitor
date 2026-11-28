import { fileURLToPath } from 'node:url'
import express from 'express'
import { rateLimit } from 'express-rate-limit'
import helmet from 'helmet'
import { createIssueController } from './controllers/issue-controller.js'
import { createWebhookController } from './controllers/webhook-controller.js'
import { createErrorHandler, notFound } from './errors.js'

/**
 * Builds the Express application.
 *
 * @param {object} options - Options.
 * @param {ReturnType<import('./services/gitlab.js').createGitLabClient>} options.gitlab - GitLab client.
 * @param {ReturnType<import('./services/live-updates.js').createLiveUpdates>} options.liveUpdates - WebSocket hub.
 * @param {string} options.webhookSecret - Secret token configured for the webhook in GitLab.
 * @param {boolean} [options.isProduction] - Hides error details and trusts the reverse proxy.
 * @returns {import('express').Express} the app
 */
export function createApp ({ gitlab, liveUpdates, webhookSecret, isProduction = false }) {
  const app = express()
  const issues = createIssueController({ gitlab })
  const webhook = createWebhookController({ secret: webhookSecret, liveUpdates })

  app.set('view engine', 'ejs')
  app.set('views', fileURLToPath(new URL('../views', import.meta.url)))

  if (isProduction) {
    // Behind a reverse proxy the client address is in X-Forwarded-For;
    // the rate limiter needs it to tell clients apart.
    app.set('trust proxy', 1)
  }

  app.use(helmet({
    contentSecurityPolicy: {
      directives: {
        // The dashboard opens a WebSocket back to its own host.
        'connect-src': ["'self'", 'ws:', 'wss:']
      }
    }
  }))
  app.use(express.static(fileURLToPath(new URL('../public', import.meta.url))))

  app.get('/', issues.index)
  app.get('/issues/:id', issues.show)

  app.post('/webhook',
    rateLimit({ windowMs: 60 * 1000, limit: 120, standardHeaders: 'draft-8', legacyHeaders: false }),
    express.json({ limit: '1mb' }),
    webhook.receive
  )

  app.use(notFound)
  app.use(createErrorHandler({ showDetails: !isProduction }))

  return app
}
