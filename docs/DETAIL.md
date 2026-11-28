# Multi-window

Each session can live in its own OS-level window, the way Codex splits threads across windows.

## Usage

Right-click a session in the sidebar (or hover its row) and choose **在独立窗口打开 / Open in separate window**. A chromeless browser window opens with that session already selected.

## How it works

- The Host plugin exposes one authenticated route that builds the same launch-token login URL the remote-access flow uses, appends the session id in the URL fragment, and spawns a chromium browser with `--app=`.
- The client plugin reads the fragment after the login redirect, seeds the session selection, and contributes the menu action in every window.
- All windows are viewers of one Host: edits and approvals are visible everywhere; approval prompts are first-answer-wins across windows.

## Limitations

- Requires a chromium-family browser (Chrome, Edge, Brave, Arc, Chromium). Falls back to the default browser as a plain window if none is found. Set `browser` in the plugin config to a browser binary path or application name to override.
- Composer input is not focus-leased: two windows can type into the same session's composer. The last submit wins per turn.
