window.__ModuleLoader__.load({
  id: 'dsh-more-windows',
  factory: function factory(require) {
    var module = { exports: {} }
    var exports = module.exports
    var React = require('react')

    var SELECTION_KEY = 'dsh.sessions.current'
    var ROUTE_OPEN = 'api/multiwindow.open'

    // Chrome's auto-translate treats the Chinese UI as a foreign page and rewrites
    // it in detached windows. notranslate opts the whole document out; it must land
    // before Chrome's translation heuristic reads the page, so inject it at module
    // evaluation time rather than inside a plugin effect.
    try {
      if (typeof document !== 'undefined' && document.head !== null
        && document.head.querySelector('meta[name="google"][content="notranslate"]') === null) {
        var meta = document.createElement('meta')
        meta.name = 'google'
        meta.content = 'notranslate'
        document.head.appendChild(meta)
      }
      if (typeof document !== 'undefined' && document.documentElement !== null) {
        document.documentElement.setAttribute('translate', 'no')
      }
    } catch (ignored) { /* translation opt-out is best-effort */ }

    function isZh() {
      var language = ''
      try {
        if (typeof document !== 'undefined' && document.documentElement) language = document.documentElement.lang || ''
        if (language === '' && globalThis.navigator) language = globalThis.navigator.language || ''
      } catch (ignored) { language = '' }
      return String(language).toLowerCase().indexOf('zh') === 0
    }

    function copy() {
      return isZh()
        ? {
          openInWindow: '在独立窗口打开',
          opening: '正在打开窗口…',
          failed: '打开失败',
          tokenMissing: '这台 Host 没有提供浏览器登录链接，无法开独立窗口',
        }
        : {
          openInWindow: 'Open in separate window',
          opening: 'Opening window…',
          failed: 'Open failed',
          tokenMissing: 'This Host provides no browser login link',
        }
    }

    /** Read `#session=<id>` from the initial URL. The fragment survives the token-exchange redirect. */
    function hashSessionId() {
      try {
        var raw = typeof location !== 'undefined' && location.hash ? location.hash.slice(1) : ''
        var params = new URLSearchParams(raw)
        var id = params.get('session')
        return typeof id === 'string' && id !== '' ? id : null
      } catch (ignored) {
        return null
      }
    }

    function clearHash() {
      try {
        if (typeof history !== 'undefined' && typeof location !== 'undefined') {
          history.replaceState(null, '', location.pathname + location.search)
        }
      } catch (ignored) { /* cosmetic only */ }
    }

    /**
     * Seed the persisted selection before the workspace plugin hydrates it, so the
     * startup restore opens this window's session directly instead of the last one
     * the desktop shell looked at. The write only counts when it happens before
     * hydration; later, the openSession retries below carry the intent.
     */
    function seedSelection(sessionId) {
      try {
        localStorage.setItem(SELECTION_KEY, JSON.stringify({ sessionId: sessionId }))
        return true
      } catch (ignored) {
        return false
      }
    }

    function openInWindow(sessionId, feedback) {
      feedback('opening')
      fetch(ROUTE_OPEN, {
        method: 'POST',
        headers: { 'content-type': 'application/json', accept: 'application/json' },
        body: JSON.stringify({ sessionId: sessionId }),
      }).then(function (response) {
        return response.json().catch(function () { return {} }).then(function (payload) {
          if (!response.ok || payload.ok !== true) {
            feedback(payload && payload.error === 'TOKEN_UNAVAILABLE' ? 'tokenMissing' : 'failed')
            return
          }
          feedback(null)
        })
      }).catch(function () { feedback('failed') })
    }

    var notices = new Map()
    var listeners = new Set()
    function notice(sessionId, kind) {
      var labels = copy()
      if (kind === null) { notices.delete(sessionId) } else { notices.set(sessionId, labels[kind] || labels.failed) }
      for (var listener of Array.from(listeners)) {
        try { listener() } catch (ignored) { /* one listener cannot break the others */ }
      }
      if (kind !== null && kind !== 'opening') {
        setTimeout(function () {
          if (notices.get(sessionId) === (labels[kind] || labels.failed)) {
            notices.delete(sessionId)
            for (var l of Array.from(listeners)) {
              try { l() } catch (ignored) {}
            }
          }
        }, 4000)
      }
    }
    function useNotice(sessionId) {
      return React.useSyncExternalStore(
        function (listener) { listeners.add(listener); return function () { listeners.delete(listener) } },
        function () { return notices.get(sessionId) || null },
      )
    }

    // ---- hash-driven session restore for the detached windows ----

    function applyHashSession(ctx) {
      var sessionId = hashSessionId()
      if (sessionId === null) return
      clearHash()
      seedSelection(sessionId)
      var attempts = 0
      var timer = setInterval(function () {
        attempts += 1
        var done = false
        try {
          var workspace = ctx.get('uiWorkspace')
          if (workspace !== undefined && typeof workspace.openSession === 'function') {
            var sessions = ctx.get('sessions')
            var known = true
            try {
              var list = sessions && sessions.list && sessions.list.getSnapshot()
              known = list !== undefined && list !== null && list.phase === 'ready'
            } catch (ignored) { known = false }
            if (known) {
              workspace.openSession(sessionId)
              done = true
            }
          }
        } catch (ignored) { done = false }
        if (done || attempts >= 40) clearInterval(timer)
      }, 500)
      ctx.effect(function () {
        return function () { clearInterval(timer) }
      }, 'multiwindow: hash session restore')
    }

    // ---- menu and row contributions (hidden inside the desktop shell) ----

    function registerMenu(ctx) {
      if (typeof ctx.inject !== 'function') return
      ctx.inject(['contextMenus'], function (scope) {
        try {
          scope.effect(function () {
            if (!scope.contextMenus || typeof scope.contextMenus.register !== 'function') return undefined
            return scope.contextMenus.register({
              id: 'multiwindow.open',
              target: 'session',
              order: 400,
              resolve: function (target) {
                return [{
                  id: 'open-in-window',
                  label: copy().openInWindow,
                  run: function () {
                    openInWindow(target.sessionId, function (kind) { notice(target.sessionId, kind) })
                  },
                }]
              },
            })
          }, 'multiwindow: session menu')
        } catch (error) {
          try { console.warn('[multiwindow] contextMenus unavailable', error) } catch (ignored) {}
        }
      })
    }

    function OpenInWindowRowButton(props) {
      var sessionId = props.sessionId
      var text = useNotice(sessionId)
      return React.createElement('button', {
        type: 'button',
        title: copy().openInWindow,
        'aria-label': copy().openInWindow,
        onClick: function (event) {
          event.stopPropagation()
          openInWindow(sessionId, function (kind) { notice(sessionId, kind) })
        },
        style: {
          border: 'none', background: 'none', cursor: 'pointer', padding: 0, margin: -4,
          width: 24, height: 24, borderRadius: 'var(--dsw-radius-xs, 4px)',
          color: 'var(--dsw-alias-label-tertiary, #888)',
          display: 'inline-flex', alignItems: 'center', justifyContent: 'center',
        },
      },
        React.createElement('svg', {
          viewBox: '0 0 16 16', width: 14, height: 14, 'aria-hidden': true,
          fill: 'none', stroke: 'currentColor', strokeWidth: 1.3, strokeLinecap: 'round', strokeLinejoin: 'round',
        },
          React.createElement('rect', { x: 1.5, y: 3.5, width: 9, height: 9, rx: 1.5 }),
          React.createElement('path', { d: 'M5.5 3.5v-1a1.5 1.5 0 0 1 1.5-1.5h6a1.5 1.5 0 0 1 1.5 1.5v6a1.5 1.5 0 0 1-1.5 1.5h-1' }),
        ),
        text !== null ? React.createElement('span', {
          style: {
            position: 'fixed', bottom: 16, left: '50%', transform: 'translateX(-50%)',
            background: 'var(--dsw-alias-bg-elevated, #333)', color: 'var(--dsw-alias-label-primary, #fff)',
            padding: '6px 12px', borderRadius: 8, fontSize: 12, zIndex: 9999,
          },
          role: 'status',
        }, text) : null,
      )
    }

    function registerRowButton(ctx) {
      try {
        ctx.slots.inject('sidebar.workspaces.session.row.action', function () {
          return ctx.slots.register({
            name: 'sidebar.workspaces.session.row.action',
            id: 'multiwindow-open',
            order: 50,
            label: function () { return copy().openInWindow },
          }, OpenInWindowRowButton)
        })
      } catch (error) {
        try { console.warn('[multiwindow] row action slot unavailable', error) } catch (ignored) {}
      }
    }

    function apply(ctx) {
      applyHashSession(ctx)
      registerMenu(ctx)
      registerRowButton(ctx)
    }

    exports.inject = ['slots']
    exports.apply = apply
    return module.exports
  },
})
