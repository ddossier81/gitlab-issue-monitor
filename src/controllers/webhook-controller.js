import { timingSafeEqual } from 'node:crypto'
import { toStateLabel } from '../services/gitlab.js'

/**
 * @param {object} dependencies - Dependencies.
 * @param {string} dependencies.secret - Secret token configured for the webhook in GitLab.
 * @param {ReturnType<import('../services/live-updates.js').createLiveUpdates>} dependencies.liveUpdates - WebSocket hub.
 * @returns {{receive: import('express').RequestHandler}} webhook handler
 */
export function createWebhookController ({ secret, liveUpdates }) {
  const expected = Buffer.from(secret)

  /**
   * GitLab sends the secret token verbatim in the X-Gitlab-Token header.
   *
   * @param {unknown} received - Header value.
   * @returns {boolean} whether the request really comes from the configured webhook
   */
  function isAuthentic (received) {
    if (typeof received !== 'string') {
      return false
    }

    const actual = Buffer.from(received)
    // timingSafeEqual needs equal lengths; comparing them first leaks only the length.
    return actual.length === expected.length && timingSafeEqual(actual, expected)
  }

  return {
    /** Receives a GitLab issue event and forwards it to all open dashboards. */
    receive (req, res) {
      if (!isAuthentic(req.get('X-Gitlab-Token'))) {
        return res.sendStatus(401)
      }

      const issue = req.body?.object_attributes

      if (req.body?.object_kind !== 'issue' || !Number.isInteger(issue?.iid)) {
        return res.status(400).json({ message: 'Only issue events are supported' })
      }

      liveUpdates.broadcast({
        type: 'issue_event',
        action: issue.action || 'update',
        issue: {
          id: issue.iid,
          title: String(issue.title ?? ''),
          description: String(issue.description ?? ''),
          state: toStateLabel(issue.state)
        }
      })

      res.sendStatus(204)
    }
  }
}
