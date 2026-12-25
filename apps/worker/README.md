# 云端用户层 · Cloudflare Worker（接口占位）

用途：静态站（GitHub Pages）没有后端时，收藏与偏好回流先落在本机 `localStorage`（`apps/web/assets/js/pref.js`）；
要上云，把 `scripts/build-static.js` 的 `PUBLIC_API_BASE` 指到这个 Worker，前端不改代码。

| 接口 | 方法 | 说明 |
|---|---|---|
| `/api/health` | GET | 探活 |
| `/api/events` | POST | 行为回流，权重 clip 2 / highlight 3 / dwell 1 / read-end 1 / skip -1 |
| `/api/memory` | GET | 偏好权重 + 主编记忆 |
| `/api/clips` `/api/clips/:id` | GET / DELETE | 剪报夹 |
| `/api/clips/sync` | POST | 本机剪报同步（按 id 去重） |

未实现：注册/登录（需另加签名会话，`nd_session` cookie 由登录层签发）、刊首语与 TTS（仍在 Node 后端）。
