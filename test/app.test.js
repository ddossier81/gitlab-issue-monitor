import assert from 'node:assert/strict'
import { once } from 'node:events'
import { createServer } from 'node:http'
import { after, before, describe, mock, test } from 'node:test'
import { WebSocket } from 'ws'
import { createApp } from '../src/app.js'
import { loadConfig } from '../src/config/env.js'
import { createGitLabClient } from '../src/services/gitlab.js'
import { createLiveUpdates } from '../src/services/live-updates.js'

const TOKEN = 'glpat-test-token'
const WEBHOOK_SECRET = 'webhook-secret'

const gitlabIssues = [
  { iid: 2, title: 'Dark mode', description: 'Add a <b>dark</b> theme', state: 'opened', created_at: '2025-03-02T10:00:00Z', author: { username: 'grace' } },
  { iid: 1, title: 'Fix login redirect', description: null, state: 'closed', created_at: '2025-03-01T10:00:00Z', author: { username: 'ada' } }
]
const gitlabNotes = [
  { body: 'changed the description', system: true, created_at: '2025-03-02T11:00:00Z', author: { name: 'Grace' } },
  { body: 'I can take this one', system: false, created_at: '2025-03-02T12:00:00Z', author: { name: 'Ada Lovelace' } }
]

/** Minimal stand-in for the GitLab REST API, serving one issue per page to exercise pagination. */
function fakeGitLab (req, res) {
  const url = new URL(req.url, 'http://gitlab.test')
  const json = (status, body, headers = {}) => {
    res.writeHead(status, { 'Content-Type': 'application/json', ...headers })
    res.end(JSON.stringify(body))
  }

  if (req.headers['private-token'] !== TOKEN) {
    return json(401, { message: '401 Unauthorized' })
  }

  const path = url.pathname.replace('/api/v4/projects/team%2Fapp', '')
  const page = Number(url.searchParams.get('page') || 1)

  if (path === '/issues') {
    return json(200, [gitlabIssues[page - 1]], { 'x-next-page': page < gitlabIssues.length ? String(page + 1) : '' })
  }
  if (path === '/issues/2') return json(200, gitlabIssues[0])
  if (path === '/issues/2/notes') return json(200, gitlabNotes, { 'x-next-page': '' })
  json(404, { message: '404 Not found' })
}

let gitlabServer
let appServer
let origin
let liveUpdates

before(async () => {
  gitlabServer = createServer(fakeGitLab)
  await new Promise(resolve => gitlabServer.listen(0, resolve))

  liveUpdates = createLiveUpdates()
  const app = createApp({
    gitlab: createGitLabClient({
      baseUrl: `http://localhost:${gitlabServer.address().port}`,
      projectId: 'team/app',
      token: TOKEN
    }),
    liveUpdates,
    webhookSecret: WEBHOOK_SECRET,
    isProduction: true
  })

  appServer = createServer(app)
  liveUpdates.attach(appServer)
  await new Promise(resolve => appServer.listen(0, resolve))
  origin = `http://localhost:${appServer.address().port}`
})

after(() => {
  appServer.closeAllConnections()
  appServer.close()
  gitlabServer.close()
})

const sendWebhook = (body, token = WEBHOOK_SECRET) => fetch(`${origin}/webhook`, {
  method: 'POST',
  headers: { 'Content-Type': 'application/json', ...(token && { 'X-Gitlab-Token': token }) },
  body: JSON.stringify(body)
})

const issueEvent = {
  object_kind: 'issue',
  object_attributes: { iid: 2, title: 'Dark mode', description: 'Now with tests', state: 'closed', action: 'close' }
}

describe('dashboard pages', () => {
  test('lists issues from every page of the GitLab API', async () => {
    const response = await fetch(origin)
    const html = await response.text()

    assert.equal(response.status, 200)
    assert.match(html, /Dark mode/)
    assert.match(html, /Fix login redirect/)
    assert.match(html, /href="\/issues\/2"/)
    assert.match(html, /March 1, 2025/)
  })

  test('escapes issue content', async () => {
    const html = await (await fetch(origin)).text()

    assert.match(html, /Add a &lt;b&gt;dark&lt;\/b&gt; theme/)
    assert.doesNotMatch(html, /<b>dark<\/b>/)
  })

  test('shows one issue with its comments but without system notes', async () => {
    const html = await (await fetch(`${origin}/issues/2`)).text()

    assert.match(html, /I can take this one/)
    assert.match(html, /Ada Lovelace/)
    assert.doesNotMatch(html, /changed the description/)
  })

  test('responds with 404 for missing issues and unknown pages', async () => {
    assert.equal((await fetch(`${origin}/issues/99`)).status, 404)
    assert.equal((await fetch(`${origin}/issues/abc`)).status, 404)
    assert.equal((await fetch(`${origin}/nope`)).status, 404)
  })
})

describe('webhook', () => {
  test('rejects requests without the secret token', async () => {
    assert.equal((await sendWebhook(issueEvent, null)).status, 401)
    assert.equal((await sendWebhook(issueEvent, 'wrong-secret!!')).status, 401)
  })

  test('rejects events that are not issue events', async () => {
    assert.equal((await sendWebhook({ object_kind: 'push' })).status, 400)
    assert.equal((await sendWebhook({ object_kind: 'issue', object_attributes: {} })).status, 400)
  })

  test('broadcasts issue events to connected WebSocket clients', async () => {
    const client = new WebSocket(origin.replace('http', 'ws'))
    await once(client, 'open')
    const message = once(client, 'message')

    const response = await sendWebhook(issueEvent)
    const [data] = await message
    client.close()

    assert.equal(response.status, 204)
    assert.deepEqual(JSON.parse(data.toString()), {
      type: 'issue_event',
      action: 'close',
      issue: { id: 2, title: 'Dark mode', description: 'Now with tests', state: 'Closed' }
    })
  })
})

describe('GitLab failures', () => {
  test('a rejected token becomes a 502 page without leaking details', async () => {
    const app = createApp({
      gitlab: createGitLabClient({
        baseUrl: `http://localhost:${gitlabServer.address().port}`,
        projectId: 'team/app',
        token: 'expired'
      }),
      liveUpdates: createLiveUpdates(),
      webhookSecret: WEBHOOK_SECRET,
      isProduction: true
    })
    const server = createServer(app)
    await new Promise(resolve => server.listen(0, resolve))

    const silenced = mock.method(console, 'error', () => {})
    const response = await fetch(`http://localhost:${server.address().port}/`)
    const html = await response.text()
    silenced.mock.restore()
    server.close()

    assert.equal(response.status, 502)
    assert.match(html, /could not be loaded from GitLab/)
    assert.doesNotMatch(html, /expired|at file:/)
  })
})

describe('configuration', () => {
  test('lists every missing variable', () => {
    assert.throws(() => loadConfig({ GITLAB_TOKEN: 'x' }), /GITLAB_BASE_URL, GITLAB_PROJECT_ID, GITLAB_WEBHOOK_SECRET/)
  })

  test('applies defaults and trims trailing slashes', () => {
    const config = loadConfig({
      GITLAB_BASE_URL: 'https://gitlab.example.com/',
      GITLAB_PROJECT_ID: '42',
      GITLAB_TOKEN: 't',
      GITLAB_WEBHOOK_SECRET: 's'
    })

    assert.equal(config.gitlab.baseUrl, 'https://gitlab.example.com')
    assert.equal(config.port, 3000)
    assert.equal(config.isProduction, false)
  })
})
