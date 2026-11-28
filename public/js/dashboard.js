const ACTIVITY_STORAGE_KEY = 'issue-radar-activity'
const MAX_ACTIVITY_ITEMS = 10
const MAX_RECONNECT_DELAY = 10000

let activeFilter = 'all'
let websocket = null
let reconnectAttempts = 0
let reconnectTimer = null

const searchInput = document.getElementById('issue-search')
const filterButtons = document.querySelectorAll('.filter-button')
const issueItems = document.querySelectorAll('.issue-list-item')
const issueCount = document.getElementById('issue-count')
const emptyState = document.getElementById('empty-state')
const connectionStatus = document.getElementById('connection-status')
const connectionText = document.getElementById('connection-text')
const toast = document.getElementById('toast')
const activityList = document.getElementById('live-activity')
const activityEmpty = document.getElementById('activity-empty')

let activityEvents = loadActivityEvents()

renderActivityFeed()
connectWebSocket()

if (searchInput) {
  searchInput.addEventListener('input', applyIssueFilters)
}

filterButtons.forEach(button => {
  button.addEventListener('click', () => {
    filterButtons.forEach(filterButton => filterButton.classList.remove('active'))
    button.classList.add('active')
    activeFilter = button.dataset.filter
    applyIssueFilters()
  })
})

/**
 * Opens the WebSocket connection to the server and wires up its event handlers.
 */
function connectWebSocket () {
  const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:'

  updateConnectionStatus('connecting', reconnectAttempts === 0 ? 'Connecting' : 'Reconnecting')

  websocket = new WebSocket(`${protocol}//${window.location.host}`)

  websocket.addEventListener('open', () => {
    reconnectAttempts = 0
    clearReconnectTimer()
    updateConnectionStatus('connected', 'Connected')
  })

  websocket.addEventListener('message', (event) => {
    try {
      const message = JSON.parse(event.data)

      if (message.type === 'issue_event') {
        addActivityEvent(message.issue, message.action)
        updateIssue(message.issue, message.action)
      }
    } catch (error) {
      console.error('Could not handle WebSocket message.', error)
    }
  })

  websocket.addEventListener('close', () => {
    updateConnectionStatus('disconnected', 'Disconnected')
    scheduleReconnect()
  })

  websocket.addEventListener('error', () => {
    updateConnectionStatus('disconnected', 'Connection error')
  })
}

/**
 * Schedules a reconnect attempt, waiting longer after each consecutive failure.
 */
function scheduleReconnect () {
  clearReconnectTimer()

  reconnectAttempts += 1

  const delay = Math.min(1000 * reconnectAttempts, MAX_RECONNECT_DELAY)

  updateConnectionStatus('connecting', `Reconnecting in ${Math.round(delay / 1000)}s`)

  reconnectTimer = window.setTimeout(() => {
    connectWebSocket()
  }, delay)
}

/**
 * Cancels a pending reconnect attempt.
 */
function clearReconnectTimer () {
  if (reconnectTimer) {
    window.clearTimeout(reconnectTimer)
    reconnectTimer = null
  }
}

/**
 * Updates the visible issue data after receiving a WebSocket issue event.
 * @param {object} issue - Issue data received from the server.
 * @param {number} issue.id - GitLab issue IID.
 * @param {string} issue.title - Current issue title.
 * @param {string} issue.description - Current issue description.
 * @param {string} issue.state - Current issue state.
 * @param {string} action - GitLab issue action, for example update, open, or close.
 */
function updateIssue (issue, action) {
  const issueElement = document.getElementById(`issue-${issue.id}`)

  if (!issueElement) {
    showToast('New issue event received. Reloading issue list...')

    window.setTimeout(() => {
      window.location.reload()
    }, 1200)

    return
  }

  updateIssueCard(issueElement, issue)
  updateIssueListItem(issueElement, issue)
  updateIssueDetail(issue)

  issueElement.classList.add('issue-updated')
  showToast(`Issue #${issue.id} ${action || 'updated'}: ${issue.title}`)
  applyIssueFilters()
}

/**
 * Updates the issue card title and state badge in the issue list.
 * @param {HTMLElement} issueElement - Issue card element in the sidebar list.
 * @param {object} issue - Issue data received from the server.
 * @param {string} issue.title - Current issue title.
 * @param {string} issue.state - Current issue state.
 */
function updateIssueCard (issueElement, issue) {
  const title = issueElement.querySelector('.issue-card-title')
  const state = issueElement.querySelector('.issue-state')

  if (title) {
    title.textContent = issue.title
  }

  if (state) {
    const stateClass = issue.state.toLowerCase()

    state.textContent = issue.state
    state.className = `issue-state issue-state-${stateClass}`
  }
}

/**
 * Updates dataset values used by client-side search and filtering.
 * @param {HTMLElement} issueElement - Issue card element in the sidebar list.
 * @param {object} issue - Issue data received from the server.
 * @param {string} issue.title - Current issue title.
 * @param {string} issue.description - Current issue description.
 * @param {string} issue.state - Current issue state.
 */
function updateIssueListItem (issueElement, issue) {
  const listItem = issueElement.closest('.issue-list-item')

  if (!listItem) {
    return
  }

  listItem.dataset.title = issue.title
  listItem.dataset.description = issue.description || ''
  listItem.dataset.state = issue.state.toLowerCase()
}

/**
 * Updates the selected issue detail view if the received event matches it.
 * @param {object} issue - Issue data received from the server.
 * @param {number} issue.id - GitLab issue IID.
 * @param {string} issue.title - Current issue title.
 * @param {string} issue.description - Current issue description.
 * @param {string} issue.state - Current issue state.
 */
function updateIssueDetail (issue) {
  const detail = document.getElementById('issue-detail')

  if (!detail || Number.parseInt(detail.dataset.issueId, 10) !== issue.id) {
    return
  }

  const title = document.getElementById('detail-title')
  const state = document.getElementById('detail-state')
  const description = document.getElementById('detail-description')

  if (title) {
    title.textContent = issue.title
  }

  if (state) {
    const stateClass = issue.state.toLowerCase()

    state.textContent = issue.state
    state.className = `issue-state issue-state-${stateClass}`
  }

  if (description) {
    description.textContent = issue.description || 'No description provided.'
  }

  detail.classList.add('issue-updated')
}

/**
 * Shows only the issues that match the search text and the selected state filter.
 */
function applyIssueFilters () {
  const query = searchInput ? searchInput.value.trim().toLowerCase() : ''
  let visibleIssues = 0

  issueItems.forEach(item => {
    const title = item.dataset.title.toLowerCase()
    const description = item.dataset.description.toLowerCase()
    const state = item.dataset.state
    const matchesSearch = title.includes(query) || description.includes(query)
    const matchesFilter = activeFilter === 'all' || state === activeFilter

    if (matchesSearch && matchesFilter) {
      item.hidden = false
      visibleIssues += 1
    } else {
      item.hidden = true
    }
  })

  if (issueCount) {
    issueCount.textContent = visibleIssues
  }

  if (emptyState) {
    emptyState.hidden = visibleIssues !== 0
  }
}

/**
 * Updates the WebSocket connection status indicator in the header.
 * @param {string} status - Status value used by CSS, such as connected, connecting, or disconnected.
 * @param {string} text - Human-readable status text shown in the page header.
 */
function updateConnectionStatus (status, text) {
  if (!connectionStatus || !connectionText) {
    return
  }

  connectionStatus.dataset.status = status
  connectionText.textContent = text
}

/**
 * Shows a temporary toast message to the user.
 * @param {string} message - Message to display in the toast element.
 */
function showToast (message) {
  if (!toast) {
    return
  }

  toast.textContent = message
  toast.classList.add('visible')

  window.setTimeout(() => {
    toast.classList.remove('visible')
  }, 3500)
}

/**
 * Adds a received issue event to the live activity feed.
 * @param {object} issue - Issue data received from the server.
 * @param {number} issue.id - GitLab issue IID.
 * @param {string} issue.title - Current issue title.
 * @param {string} issue.state - Current issue state.
 * @param {string} action - GitLab issue action, for example update, open, or close.
 */
function addActivityEvent (issue, action) {
  const activityEvent = {
    id: issue.id,
    title: issue.title,
    action: action || 'updated',
    state: issue.state,
    timestamp: new Date().toISOString()
  }

  activityEvents = [activityEvent, ...activityEvents].slice(0, MAX_ACTIVITY_ITEMS)
  window.sessionStorage.setItem(ACTIVITY_STORAGE_KEY, JSON.stringify(activityEvents))

  renderActivityFeed()
}

/**
 * Rebuilds the live activity list from the stored events.
 */
function renderActivityFeed () {
  if (!activityList || !activityEmpty) {
    return
  }

  activityList.replaceChildren()

  if (activityEvents.length === 0) {
    activityEmpty.hidden = false
    return
  }

  activityEmpty.hidden = true

  activityEvents.forEach(activityEvent => {
    const item = document.createElement('li')
    item.className = 'activity-item'

    const eventText = document.createElement('div')
    eventText.className = 'activity-text'

    const title = document.createElement('strong')
    title.textContent = `Issue #${activityEvent.id} ${activityEvent.action}`

    const description = document.createElement('span')
    description.textContent = activityEvent.title

    const time = document.createElement('time')
    time.dateTime = activityEvent.timestamp
    time.textContent = formatActivityTime(activityEvent.timestamp)

    eventText.append(title, description)
    item.append(eventText, time)
    activityList.append(item)
  })
}

/**
 * Loads previously received activity events from session storage.
 * @returns {Array<object>} Stored activity events, or an empty array if none exist.
 */
function loadActivityEvents () {
  try {
    const storedEvents = window.sessionStorage.getItem(ACTIVITY_STORAGE_KEY)

    return storedEvents ? JSON.parse(storedEvents) : []
  } catch {
    return []
  }
}

/**
 * Formats an ISO timestamp for display in the activity feed.
 * @param {string} timestamp - ISO timestamp to format.
 * @returns {string} Localized time string.
 */
function formatActivityTime (timestamp) {
  return new Intl.DateTimeFormat(undefined, {
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit'
  }).format(new Date(timestamp))
}
