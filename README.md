# dsh-more-windows

DeepSeek Harness 插件：把任意会话弹出到独立的系统窗口。

在会话行上右键（或悬停行尾的双窗按钮）选「在独立窗口打开」，会话就会在一个没有浏览器外壳的窗口里加载，并自动选中这条会话。可以同时挂好几个窗口，各看各的会话。

## 原理

- Host 端注册 `POST /api/multiwindow.open`，借 `webserver/entry-url` 事件拿到一次性登录 token，拼上 `#session=<id>`，用 Chrome 系浏览器的 `--app` 模式开无框窗口。
- Client 端注入右键菜单项和行按钮，并在新窗口加载时按 hash 恢复目标会话。
- 登录 cookie 按域名共享，所以每个新窗口都不用再登录；token 只负责第一次进门的握手。

## 安装

在 DSH 的插件管理里填仓库地址即可：

```
github:ashu0729will/dsh-more-windows
```

或者本地开发时直接装目录的绝对路径。

## 前提

- 机器上装着 Chrome、Edge、Chromium、Brave 或 Arc 之一（用 `--app` 开无框窗口）。都没有就降级用默认浏览器开普通窗口。
- macOS 第一次开窗可能弹屏幕录制/辅助功能的系统询问，那是系统弹窗，允许一次就好。

## 边界

- 所有窗口共享同一个 Host：审批/权限询问在所有窗口间先到先答；输入框没有焦点互斥，最后提交的算数。
- 会话选中存在同一份 localStorage 里，新窗口启动时的选中会覆盖全局值，别的窗口下次刷新可能跟进去。彻底隔离需要存储分片，超出插件机制的能力，这里没做。
- 没有图形界面的环境里插件会报 `BROWSER_NOT_FOUND`，属于预期。

## 文件

- `index.js` — Host 半边：remote 服务、token 借用、浏览器拉起。
- `client.js` — Client 半边：菜单项、行按钮、hash 路由恢复。
- `docs/DETAIL.md` — 设计取舍与失败模式。

## 更新记录

- 0.2.0 · 2026-11-30 · 抑制 Chrome 自动翻译：页面注入 notranslate 标记，spawn 加 --disable-features=Translate，独立窗口内容不再被谷歌翻译改写。
- 0.1.1 · 2026-11-28 · 修复 client.js 里硬编码的旧模块 id：批量脚本注册重复会让排在后面的模块（模型选择等）整块失效。
- 0.1.0 · 2026-11-28 · 首个可用版本：右键/行按钮弹出会话到独立无框窗口，端到端实测通过。

## 许可

MIT
