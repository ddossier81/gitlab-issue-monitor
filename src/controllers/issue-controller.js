import { HttpError } from '../errors.js'

/**
 * @param {object} dependencies - Dependencies.
 * @param {ReturnType<import('../services/gitlab.js').createGitLabClient>} dependencies.gitlab - GitLab client.
 * @returns {Record<string, import('express').RequestHandler>} handlers for the dashboard pages
 */
export function createIssueController ({ gitlab }) {
  return {
    /** Dashboard with the list of all issues. */
    async index (req, res) {
      res.render('home', { issues: await gitlab.getIssues() })
    },

    /** Issue list next to the details and comments of one issue. */
    async show (req, res, next) {
      if (!/^\d+$/.test(req.params.id)) {
        return next()
      }

      const id = Number(req.params.id)
      const [issues, issue] = await Promise.all([gitlab.getIssues(), gitlab.getIssue(id)])

      if (!issue) {
        throw new HttpError(404, 'Issue not found', `There is no issue #${id} in this project.`)
      }

      res.render('view', { issues, issue })
    }
  }
}
