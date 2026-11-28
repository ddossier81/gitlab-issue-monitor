// Reads and validates configuration once, so the rest of the app never touches process.env.

const REQUIRED = ['GITLAB_BASE_URL', 'GITLAB_PROJECT_ID', 'GITLAB_TOKEN', 'GITLAB_WEBHOOK_SECRET']

/**
 * @param {NodeJS.ProcessEnv} [source] - Environment to read from.
 * @returns {Readonly<object>} validated configuration
 * @throws {Error} if a required variable is missing
 */
export function loadConfig (source = process.env) {
  const missing = REQUIRED.filter(name => !source[name])

  if (missing.length > 0) {
    throw new Error(`Missing environment variables: ${missing.join(', ')}. See .env.example.`)
  }

  const nodeEnv = source.NODE_ENV || 'development'

  return Object.freeze({
    isProduction: nodeEnv === 'production',
    host: source.HOST || '127.0.0.1',
    port: Number.parseInt(source.PORT || '3000', 10),
    gitlab: Object.freeze({
      baseUrl: source.GITLAB_BASE_URL.replace(/\/+$/, ''),
      projectId: source.GITLAB_PROJECT_ID,
      token: source.GITLAB_TOKEN
    }),
    webhookSecret: source.GITLAB_WEBHOOK_SECRET
  })
}
