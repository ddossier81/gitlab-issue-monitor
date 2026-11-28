/** An error that is rendered as an error page with a specific HTTP status. */
export class HttpError extends Error {
  /**
   * @param {number} status - HTTP status code.
   * @param {string} title - Short heading for the error page.
   * @param {string} message - Explanation that is safe to show to the user.
   */
  constructor (status, title, message) {
    super(message)
    this.status = status
    this.title = title
  }
}

/**
 * Turns unmatched requests into a 404 error.
 *
 * @type {import('express').RequestHandler}
 */
export function notFound (req, res, next) {
  next(new HttpError(404, 'Page not found', 'The page you requested could not be found.'))
}

/**
 * Creates the error page handler.
 *
 * @param {object} options - Options.
 * @param {boolean} options.showDetails - Whether to include stack traces (development only).
 * @returns {import('express').ErrorRequestHandler} error handler
 */
export function createErrorHandler ({ showDetails }) {
  return function errorHandler (error, req, res, next) {
    if (res.headersSent) {
      return next(error)
    }

    const isExpected = error instanceof HttpError

    if (!isExpected) {
      console.error(error)
    }

    res.status(isExpected ? error.status : 502).render('error', {
      statusCode: isExpected ? error.status : 502,
      title: isExpected ? error.title : 'GitLab is unavailable',
      message: isExpected ? error.message : 'The issues could not be loaded from GitLab. Please try again shortly.',
      details: showDetails && !isExpected ? error.stack : null
    })
  }
}
