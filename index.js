/**
 * Multi-window — host half.
 *
 * One authenticated Fetch surface inside the Connection auth fence:
 *   POST /api/multiwindow.open   open one session in a new chromeless browser window
 *
 * The window URL is the same process launch-token link the desktop shell and the
 * remote-access login page use: the token plugin contributes it through the
 * `webserver/entry-url` collect event, so this plugin never imports any
 * @deepseek-ai/* package and keeps working across DSH releases that keep the
 * public services. The target session travels in the URL fragment, which the
 * client half reads after the token exchange redirect.
 */
import { spawn } from 'node:child_process'
import { existsSync } from 'node:fs'

export const name = 'multiwindow'

export const inject = ['connection', 'webServer']

const ROUTE_OPEN = '/api/multiwindow.open'

/** macOS GUI browsers that support a chromeless --app window, in preference order. */
const CANDIDATES = [
  { app: 'Google Chrome', paths: ['/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'] },
  { app: 'Microsoft Edge', paths: ['/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge'] },
  { app: 'Chromium', paths: ['/Applications/Chromium.app/Contents/MacOS/Chromium'] },
  { app: 'Brave Browser', paths: ['/Applications/Brave Browser.app/Contents/MacOS/Brave Browser'] },
  { app: 'Arc', paths: ['/Applications/Arc.app/Contents/MacOS/Arc'] },
]

/** chromium forks accept --app; anything else falls back to `open <url>` as a normal tab/window. */
function resolveBrowser(config) {
  const choice = typeof config.browser === 'string' ? config.browser : 'auto'
  if (choice !== 'auto' && choice.trim() !== '') {
    if (choice.startsWith('/')) {
      if (!existsSync(choice)) return { error: `浏览器路径不存在: ${choice}` }
      return { binary: choice, mode: 'app' }
    }
    return { app: choice, mode: 'app' }
  }
  for (const candidate of CANDIDATES) {
    const binary = candidate.paths.find(p => existsSync(p))
    if (binary !== undefined) return { binary, mode: 'app' }
  }
  return { fallback: true }
}

function json(status, payload) {
  return new Response(JSON.stringify(payload), {
    status,
    headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' },
  })
}

/** Reproduce the token provider's collect event: ask contributors for login links and keep the token-bearing root one. */
function loginUrl(ctx) {
  const webServer = ctx.get('webServer')
  if (webServer === undefined || typeof webServer.getOrigin !== 'function') return undefined
  let base
  try { base = webServer.getOrigin() } catch { return undefined }
  const entries = []
  try { ctx.emit(webServer, 'webserver/entry-url', base, entries) } catch { return undefined }
  const root = new URL(base)
  for (const entry of entries) {
    try {
      const url = new URL(entry.url)
      if (url.origin === root.origin && url.pathname === root.pathname
        && url.searchParams.getAll('token').length === 1 && url.searchParams.get('token')) {
        return entry.url
      }
    } catch { /* a contributor's malformed entry is not ours to fix */ }
  }
  return undefined
}

// No existence check: ctx.sessions only knows live sessions, while the target
// usually lives on disk until a window opens it. A wrong id costs the user an
// empty restored window, which the retry-free restore path reports as a missing session.
export function apply(ctx, config = {}) {
  const width = Number.isSafeInteger(config.width) && config.width >= 400 ? config.width : 1280
  const height = Number.isSafeInteger(config.height) && config.height >= 400 ? config.height : 900

  ctx.effect(() => ctx.connection.fetch.register({
    path: ROUTE_OPEN,
    methods: ['POST'],
    requestBody: 'buffered',
    fetch: async (request) => {
      let body
      try { body = await request.json() } catch { return json(400, { error: 'INVALID_BODY' }) }
      const sessionId = body && typeof body.sessionId === 'string' ? body.sessionId.trim() : ''
      if (sessionId === '' || sessionId.length > 200 || /[\s#?]/.test(sessionId)) {
        return json(400, { error: 'INVALID_SESSION' })
      }
      const base = loginUrl(ctx)
      if (base === undefined) {
        return json(503, { error: 'TOKEN_UNAVAILABLE', message: '这台 Host 没有提供浏览器登录链接，无法开独立窗口' })
      }

      const url = new URL(base)
      url.hash = `session=${encodeURIComponent(sessionId)}`

      const browser = resolveBrowser(config)
      if (browser.error !== undefined) return json(500, { error: 'BROWSER_NOT_FOUND', message: browser.error })

      try {
        if (browser.fallback === true) {
          spawn('open', [url.href], { detached: true, stdio: 'ignore' }).unref()
          return json(200, { ok: true, mode: 'default-browser' })
        }
        if (browser.binary !== undefined) {
          // --disable-features=Translate keeps Chrome's page translator out of the
          // detached window entirely; the window exists only for DSH anyway.
          const child = spawn(browser.binary, [`--app=${url.href}`, `--window-size=${width},${height}`, '--new-window', '--disable-features=Translate'], { detached: true, stdio: 'ignore' })
          child.on('error', () => {})
          child.unref()
          return json(200, { ok: true, mode: 'app-window', browser: browser.binary })
        }
        spawn('open', ['-n', '-a', browser.app, url.href], { detached: true, stdio: 'ignore' }).unref()
        return json(200, { ok: true, mode: 'app-window', browser: browser.app })
      } catch (error) {
        return json(500, { error: 'OPEN_FAILED', message: error instanceof Error ? error.message : String(error) })
      }
    },
  }), 'multiwindow: open route')
}
