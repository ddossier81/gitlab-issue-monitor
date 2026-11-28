const REQUEST_TIMEOUT_MS = 10_000
const PAGE_SIZE = 100
const DATE_FORMAT = new Intl.DateTimeFormat('en-US', { month: 'long', day: 'numeric', year: 'numeric' })

/**
 * @typedef {object} Issue
 * @property {number} id - Issue number within the project (GitLab's "iid").
 * @property {string} title - Issue title.
 * @property {string} description - Issue body, may be empty.
 * @property {string} author - Username of the creator.
 * @property {string} createdOn - Creation date, formatted for display.
 * @property {'Open'|'Closed'} state - Issue state.
 * @property {Comment[]} [comments] - User comments, only present on a single issue.
 */

/**
 * @typedef {object} Comment
 * @property {string} author - Display name of the commenter.
 * @property {string} createdOn - Creation date, formatted for display.
 * @property {string} text - Comment body.
 */

/** Error for a GitLab API response with a non-2xx status. */
export class GitLabError extends Error {
  /**
   * @param {number} status - HTTP status returned by GitLab.
   * @param {string} statusText - HTTP status text returned by GitLab.
   */
  constructor (status, statusText) {
    super(`GitLab request failed: ${status} ${statusText}`)
    this.status = status
  }
}

/**
 * Creates a client for the issues of one GitLab project.
 *
 * @param {object} options - Options.
 * @param {string} options.baseUrl - GitLab instance, for example https://gitlab.com.
 * @param {string} options.projectId - Numeric project id or "group/project" path.
 * @param {string} options.token - Access token with the read_api scope.
 * @returns {{getIssues: () => Promise<Issue[]>, getIssue: (id: number) => Promise<Issue|null>}} client
 */
export function createGitLabClient ({ baseUrl, projectId, token }) {
  const issuesUrl = `${baseUrl}/api/v4/projects/${encodeURIComponent(projectId)}/issues`

  /**
   * @param {string} url - API URL.
   * @returns {Promise<Response>} successful response
   */
  async function request (url) {
    const response = await fetch(url, {
      headers: { 'PRIVATE-TOKEN': token },
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS)
    })

    if (!response.ok) {
      throw new GitLabError(response.status, response.statusText)
    }
    return response
  }

  /**
   * Fetches every page of a paginated collection.
   *
   * @param {string} url - URL of the first page.
   * @returns {Promise<object[]>} all items
   */
  async function requestAll (url) {
    const items = []
    let page = '1'

    while (page) {
      const separator = url.includes('?') ? '&' : '?'
      const response = await request(`${url}${separator}per_page=${PAGE_SIZE}&page=${page}`)

      items.push(...await response.json())
      page = response.headers.get('x-next-page')
    }
    return items
  }

  return {
    /** Lists all issues of the project, open and closed. */
    async getIssues () {
      const issues = await requestAll(`${issuesUrl}?state=all`)

      return issues.map(toIssue)
    },

    /** Fetches one issue with its comments, or null if it does not exist. */
    async getIssue (id) {
      try {
        const [issue, notes] = await Promise.all([
          request(`${issuesUrl}/${id}`).then(response => response.json()),
          requestAll(`${issuesUrl}/${id}/notes?sort=asc`)
        ])

        return {
          ...toIssue(issue),
          // System notes ("changed the description", "closed") are not comments.
          comments: notes.filter(note => !note.system).map(toComment)
        }
      } catch (error) {
        if (error instanceof GitLabError && error.status === 404) {
          return null
        }
        throw error
      }
    }
  }
}

/**
 * Maps the state used by the GitLab API to the label shown in the UI.
 *
 * @param {string} state - "opened" or "closed".
 * @returns {'Open'|'Closed'} label
 */
export function toStateLabel (state) {
  return state === 'opened' ? 'Open' : 'Closed'
}

/**
 * @param {object} issue - Issue as returned by the GitLab API.
 * @returns {Issue} the fields the views need
 */
function toIssue (issue) {
  return {
    id: issue.iid,
    title: issue.title,
    description: issue.description || '',
    author: issue.author?.username || 'unknown',
    createdOn: DATE_FORMAT.format(new Date(issue.created_at)),
    state: toStateLabel(issue.state)
  }
}

/**
 * @param {object} note - Note as returned by the GitLab API.
 * @returns {Comment} the fields the views need
 */
function toComment (note) {
  return {
    author: note.author?.name || 'unknown',
    createdOn: DATE_FORMAT.format(new Date(note.created_at)),
    text: note.body
  }
}
