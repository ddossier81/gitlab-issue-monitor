# Issue Radar

> A real-time dashboard for the issues of a GitLab project. When someone opens, edits or closes an
> issue in GitLab, every open dashboard updates within a moment, without a reload.

![Dashboard with the issue list, a selected issue and the live activity feed](docs/screenshot.png)

Issue Radar reads issues and comments through the GitLab REST API and listens for GitLab
webhooks. Incoming webhook events are verified and pushed to all connected browsers over
WebSocket.

## Features

- Issue list with client-side search and Open/Closed filters
- Issue detail view with description and comments
- Live updates: titles, descriptions and states change in place, with a toast and a highlight
- Activity feed of the latest events, kept across page navigation
- Connection indicator with automatic reconnect and back-off
- Works with gitlab.com and self-hosted GitLab instances; the project is set by configuration

## How it works

```text
                 REST API (issues, comments)
        ┌───────────────────────────────────────────┐
        ▼                                           │
   ┌─────────┐   webhook: issue event   ┌───────────────────┐   WebSocket    ┌──────────┐
   │ GitLab  │ ───────────────────────► │    Issue Radar    │ ─────────────► │ Browsers │
   └─────────┘   X-Gitlab-Token         │ Express + ws      │   issue_event  └──────────┘
                                        └───────────────────┘
```

1. A page request fetches the current issues from GitLab and renders them on the server (EJS).
2. The page opens a WebSocket to the server it was loaded from.
3. GitLab calls `POST /webhook` whenever an issue changes. The server checks the secret token,
   reduces the payload to the fields the UI needs and broadcasts it.
4. The browser patches the affected card and detail view and adds an entry to the activity feed.

## Tech stack

| Area | Tools |
| --- | --- |
| Server | Node.js, Express 5, EJS, [`ws`](https://github.com/websockets/ws) |
| Client | Vanilla JavaScript, CSS |
| Security | Helmet, express-rate-limit |
| Tooling | Node test runner, ESLint (neostandard), Stylelint |

## Getting started

Requires Node.js 22.22 or newer and a GitLab project you can create access tokens and webhooks for.

```bash
npm install
cp .env.example .env    # then fill in the values below
npm run dev
```

Open <http://127.0.0.1:3000>.

| Variable | Description |
| --- | --- |
| `GITLAB_BASE_URL` | GitLab instance, for example `https://gitlab.com` |
| `GITLAB_PROJECT_ID` | Numeric project id or path (`group/project`) |
| `GITLAB_TOKEN` | Access token with the `read_api` scope |
| `GITLAB_WEBHOOK_SECRET` | Secret token you choose for the webhook |
| `HOST`, `PORT` | Address to listen on (default `127.0.0.1:3000`) |
| `NODE_ENV` | `production` hides error details and trusts one reverse proxy |

### Connecting the webhook

In the GitLab project, go to **Settings → Webhooks** and add a hook:

- **URL**: `https://<your-host>/webhook`
- **Secret token**: the value of `GITLAB_WEBHOOK_SECRET`
- **Trigger**: Issues events

GitLab must be able to reach the URL. For local development a tunnel such as
`ngrok http 3000` works; without a webhook the dashboard still shows issues, it just does not
update live.

You can also simulate an event:

```bash
curl -X POST http://127.0.0.1:3000/webhook \
  -H "Content-Type: application/json" \
  -H "X-Gitlab-Token: $GITLAB_WEBHOOK_SECRET" \
  -d '{"object_kind":"issue","object_attributes":{"iid":1,"title":"Hello","state":"opened","action":"update"}}'
```

## Tests

```bash
npm test
```

The tests start the app together with a small stand-in for the GitLab API and cover page
rendering across paginated API responses, output escaping, comment filtering, webhook
authentication, WebSocket broadcasting and error handling when GitLab rejects a request.

## Deployment

The app is a single Node process and keeps no state. In production it is meant to run behind a
TLS-terminating reverse proxy that forwards WebSocket upgrades. `ecosystem.config.cjs` contains a
[PM2](https://pm2.keymetrics.io/) process definition:

```bash
pm2 start ecosystem.config.cjs
```

Minimal nginx location block:

```nginx
location / {
    proxy_pass http://127.0.0.1:3000;
    proxy_http_version 1.1;
    proxy_set_header Upgrade $http_upgrade;
    proxy_set_header Connection "upgrade";
    proxy_set_header Host $host;
    proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
    proxy_set_header X-Forwarded-Proto $scheme;
}
```

## Project structure

```text
src/
├── server.js                  # entry point: config, HTTP server, WebSocket hub
├── app.js                     # Express app factory (used by the server and the tests)
├── errors.js                  # HttpError, 404 and error page handlers
├── config/env.js              # environment validation
├── controllers/
│   ├── issue-controller.js    # dashboard and issue pages
│   └── webhook-controller.js  # webhook verification and broadcast
└── services/
    ├── gitlab.js              # GitLab REST client with pagination
    └── live-updates.js        # WebSocket hub with heartbeat
views/                         # EJS templates
public/                        # stylesheet and dashboard script
test/
```

## Security notes

- The webhook secret is compared in constant time, and the endpoint is rate limited.
- The GitLab token never leaves the server; browsers only receive rendered HTML and events.
- Issue content is escaped on the server (EJS) and inserted with `textContent` on the client.
- Helmet sets security headers, including a Content Security Policy.

## Limitations

- The dashboard is read-only and has no login; anyone who can reach it can see the project's
  issues. Put it behind your proxy's authentication if the project is private.
- New issues trigger a page reload instead of being inserted in place.
- Comments are not updated live.
