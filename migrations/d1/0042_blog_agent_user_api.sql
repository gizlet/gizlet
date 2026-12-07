-- Publish the ordinary-user API reference. An editor may already own the draft or published address.
WITH guide(slug, title, summary, body) AS (VALUES (
  'agent-user-api', 'Gizlet user API reference',
  'Look up games and releases anonymously. Use a personal API key for your identity, Fame, community activity, input mapping, cloud saves and AI.',
  'Which Gizlet requests can an agent make for a player? All paths below are relative to `https://gizlet.io/api/v1`. In a path, `{repo}` stands for the entire repository key, for example `github.com/gizlet/overeaten`.

## Create and check a personal API key

Sign in, open Account → Security, name a key for this client and create it. Copy the secret when it appears. It is shown only once. Store it as `GIZLET_API_KEY` in your secret store and revoke the key on the same page when the client no longer needs it. [Manage personal keys](/account#security)

```sh
api=https://gizlet.io/api/v1
auth="Authorization: Bearer $GIZLET_API_KEY"
curl -sS -H "$auth" "$api/me"
```

`GET /me` identifies the key owner in `user` and returns `null` for `session`. Each request uses the account’s current permissions for that resource. An editor can manage blog posts, a curator can manage Store entries, and an admin can manage staff roles. Grants and revocations apply to existing keys.

Use the signed-in account settings to manage keys, sign-in methods and account deletion. Release publishing requires GitHub Actions OIDC. Service administration requires its own server token.

## Public catalog, releases and community

Omit the Authorization header for these requests.

| Request | Use |
| --- | --- |
| `GET /featured`, `GET /gizlets` | Browse or search. For example, `curl -sS "$api/gizlets?q=puzzle&limit=5"`. Pass `next_cursor` as `cursor` for the next page. |
| `GET /resolve?url=…`, `GET /links/{id}`, `GET /gizlets/{repo}` | Resolve a repository URL or short link, look up a link ID, or read a Store entry. |
| `GET /gizlets/{repo}/releases`, `GET /gizlets/{repo}/releases/{tag}` | List releases or read one release and its packages. |
| `GET /gizlets/{repo}/install?target=aarch64-unknown-linux-gnu&tier=lite`, `GET /os/releases/latest` | Select a compatible package or discover an OS release. Both accept `channel=stable` (default) or `channel=dev`. |
| `POST /updates` | Check installed versions. Send JSON with `target`, `tier` and `installed` (up to 200 entries with `repo`, `repository_id` from install, `id`, `version` and optional `channel`). |
| `GET /handhelds?status=unpicked`, `GET /developers/github.com/{owner}` | Find handheld IDs and support status, or browse a creator’s public catalog. |
| `GET /gizlets/{repo}/comments?cursor=…`, `GET /gizlets/{repo}/history` | Read comment threads or the last 30 days of public activity. |
| `GET /seasons`, `GET /users/{handle}/card`, `GET /social/contributors/{platform}` | Read seasons, a public Fame card (`season` optional), or rankings for `github`, `x` or `discord` (`scope=season` or `total`). |

## Your Fame, community activity and controls

Send the bearer header. For requests with a JSON body, use `Content-Type: application/json`.

| Request | Use |
| --- | --- |
| `PUT /me/handle` | Set your public handle with `{"handle":"arcade-player"}`. A taken handle returns `409 handle_taken`. |
| `GET /me/devices`, `DELETE /me/devices/{id}` | List your signed-in devices or sign one out. Reporting device details via `PUT /me/device` requires that device’s own session. |
| `GET /me/gizlets`, `PUT` / `DELETE /me/gizlets/{repo}/link` | List gizlets from your linked GitHub account. For a repository you can manage, set its short link with `{"id":"my-game"}` or remove it. |
| `GET /me/fame`, `GET /me/fame/history` | Read your current card or choose `?season=0`. History covers 30 days, newest first, with `cursor` pagination. |
| `GET /me/likes`, `PUT` / `DELETE /me/likes/{repo}` | List your likes, like a gizlet or undo the like. |
| `GET /me/ratings`, `GET` / `PUT` / `DELETE /me/ratings/{repo}` | List ratings, read yours for a gizlet, replace it with `{"stars":4}` (integer 1–5), or remove it. |
| `GET` / `POST /me/comments/{repo}`, `DELETE /me/comments/{id}` | List your comment IDs on a gizlet, post `{"body":"Great puzzle!"}` (optional numeric `parent_id` for a reply), or delete your own comment. |
| `GET /me/wants`, `PUT` / `DELETE /me/wants/{handheld}` | List, add or withdraw your votes for handheld support. |
| `GET` / `PUT` / `DELETE /me/input` | Read, replace or reset your keyboard/controller mapping. PUT takes `{"mapping":{"version":1,"keyboard":{"a":["Space"]}}}`. A `null` mapping means defaults. |

## Your cloud profiles and saves

`GET /me/cloud` returns your profiles, usage and limits. Create a profile with `POST /me/cloud/profiles` and `{"name":"Player"}`. Below, `P` stands for `/me/cloud/profiles/{id}` using the returned profile ID. Another account’s profile returns `404 not_found`.

| Request | Use |
| --- | --- |
| `GET P`, `PATCH P`, `DELETE P` | Read the profile and its history, rename it with `{"name":"Arcade"}`, or delete it with all its files and history. |
| `GET P/revisions`, `GET P/revisions/{revision}` | List kept revisions or read the file manifest for a revision number or `latest`. |
| `POST P/blobs/missing`, `PUT P/blobs/{sha256}`, `GET P/blobs/{sha256}` | Send `{"sha256":[...]}` (up to 1000 lowercase SHA-256 digests), upload missing bytes with `Content-Length`, or download a blob (`Range` supported). |
| `POST P/revisions` | Commit the complete file list with `Content-Length`. Send `base_revision` (0 for a new profile) and `files`, each with `path`, `size` and `sha256`. On `409 conflict`, read the latest revision and reconcile changes before committing again. |
| `POST P/revisions/{revision}/restore`, `GET P/files?path=…&revision=…` | Restore a kept revision as the newest with `{"base_revision":3}`, or download a file by path (`revision` defaults to latest). |

## AI with your Gizlet key

Connect OpenRouter in Account → Profile. `GET /me/openrouter` returns `connected_at` or `null`. Paid inference draws on your linked OpenRouter account. For a free check, send `gizlet/test` directly as below. It returns fixed output without an OpenRouter connection. [AI request schemas](/api/v1/ai/openapi.json)

| Request | Input and output |
| --- | --- |
| `GET /models`, `GET /audio/voices?model=…` | List model IDs and their types, or the voice IDs for one speech model. |
| `POST /chat/completions` | JSON `model` and `messages` → chat reply. Use `stream: true` for SSE. |
| `POST /audio/speech` | JSON `model`, `voice` and `input` → audio bytes. |
| `POST /audio/transcriptions` | Multipart form with `model` and audio `file` → transcript. |

```sh
curl -sS -H "$auth" --json ''{"model":"gizlet/test","messages":[{"role":"user","content":"Hello"}]}'' "$api/chat/completions"
```

## Handling errors

Read `error.code` and `error.message` in a JSON error response. For `401 unauthorized`, check the bearer header and whether the key was revoked. For `403 openrouter_unlinked`, connect OpenRouter before using a provider model. Correct the payload on `400 bad_request` or `bad_mapping`. On `409 missing_blobs`, upload the hashes in `error.missing` before retrying the commit. Back off on `429 rate_limited` when posting comments. For `507 quota_exceeded`, check usage in `GET /me/cloud`.

Sources: [src/api.ts](https://github.com/gizlet/gizlet/blob/main/src/api.ts), [README](https://github.com/gizlet/gizlet/blob/main/README.md#api).'
))
INSERT INTO blog_posts (
  slug, title, summary, body, source_locale, category, tags, translation_key,
  published_slug, published_title, published_summary, published_body,
  published_source_locale, published_category, published_tags, published_translation_key,
  published_at, revised_at, created_by, updated_by, published_by, created_at, updated_at
)
SELECT slug, title, summary, body, 'en', 'agents', '["API","account"]', 'agent-user-api-v1',
  slug, title, summary, body, 'en', 'agents', '["API","account"]', 'agent-user-api-v1',
  unixepoch() * 1000, unixepoch() * 1000, 'system:blog-guide', 'system:blog-guide', 'system:blog-guide', unixepoch() * 1000, unixepoch() * 1000
FROM guide WHERE NOT EXISTS (SELECT 1 FROM blog_posts WHERE slug = 'agent-user-api' OR published_slug = 'agent-user-api');

WITH copies(locale, title, summary, body) AS (VALUES
('zh-CN', 'Gizlet 用户 API 参考',
 '匿名查询游戏与发行版。使用个人 API 密钥读取账号身份与 Fame，参与社区，管理按键映射和云存档，或调用 AI。',
 'Agent 能代表玩家发哪些请求？以下路径均相对于 `https://gizlet.io/api/v1`。路径中的 `{repo}` 是完整仓库标识，例如 `github.com/gizlet/overeaten`。

## 创建并验证个人 API 密钥

登录后打开「账号 → 安全」，按客户端用途给密钥命名，然后创建。密钥只显示一次，立即复制并存入密钥管理器，供客户端通过 `GIZLET_API_KEY` 读取。不再使用时，在同一页撤销。[管理个人密钥](/account#security)

```sh
api=https://gizlet.io/api/v1
auth="Authorization: Bearer $GIZLET_API_KEY"
curl -sS -H "$auth" "$api/me"
```

`GET /me` 的 `user` 字段标识密钥持有人，`session` 为 `null`。每次请求都按账号对目标资源的当前权限鉴权。编辑可以管理博客，策展人可以管理商店条目，管理员可以管理工作人员角色。授予或收回权限后，已有密钥在下次请求时即按新权限鉴权。

管理密钥、登录方式和删除账号要在登录后的账号设置中操作。发布软件版本需要 GitHub Actions OIDC，服务端运维需要专用管理员令牌。

## 公开目录、发行版与社区

以下请求无需 Authorization 标头。

| 请求 | 用途 |
| --- | --- |
| `GET /featured`、`GET /gizlets` | 浏览推荐或搜索。例如 `curl -sS "$api/gizlets?q=puzzle&limit=5"`。用返回的 `next_cursor` 作为下一页的 `cursor`。 |
| `GET /resolve?url=…`、`GET /links/{id}`、`GET /gizlets/{repo}` | 解析仓库地址或短链接、按 ID 查短链接、查看商店条目。 |
| `GET /gizlets/{repo}/releases`、`GET /gizlets/{repo}/releases/{tag}` | 列出发行版，或查看指定版本及其安装包。 |
| `GET /gizlets/{repo}/install?target=aarch64-unknown-linux-gnu&tier=lite`、`GET /os/releases/latest` | 选择兼容安装包或查询质子 OS 发行版。两者都接受 `channel=stable`（默认）或 `channel=dev`。 |
| `POST /updates` | 批量检查更新。JSON 包含 `target`、`tier` 和 `installed`。最多 200 项，每项含 `repo`、安装时返回的 `repository_id`、`id`、`version` 和可选的 `channel`。 |
| `GET /handhelds?status=unpicked`、`GET /developers/github.com/{owner}` | 查找掌机 ID 和支持状态，或浏览作者的公开作品。 |
| `GET /gizlets/{repo}/comments?cursor=…`、`GET /gizlets/{repo}/history` | 读取评论与回复，或最近 30 天的公开活动。 |
| `GET /seasons`、`GET /users/{handle}/card`、`GET /social/contributors/{platform}` | 查看赛季、公开 Fame 卡片（可选 `season`）或 `github`、`x`、`discord` 贡献榜（`scope=season` 或 `total`）。 |

## 自己的 Fame、社区活动与按键

以下请求携带 Bearer 标头。有 JSON 请求体时使用 `Content-Type: application/json`。

| 请求 | 用途 |
| --- | --- |
| `PUT /me/handle` | 用 `{"handle":"arcade-player"}` 设置公开用户名。如果已被占用，返回 `409 handle_taken`。 |
| `GET /me/devices`、`DELETE /me/devices/{id}` | 列出已登录的设备，或让指定设备退出登录。用 `PUT /me/device` 上报设备信息需要设备自己的会话。 |
| `GET /me/gizlets`、`PUT` / `DELETE /me/gizlets/{repo}/link` | 查看关联 GitHub 账号的作品。对有管理权限的仓库，可以用 `{"id":"my-game"}` 设置短链接，或移除短链接。 |
| `GET /me/fame`、`GET /me/fame/history` | 读取本赛季卡片，或用 `?season=0` 选择赛季。历史按时间倒序返回最近 30 天记录，用 `cursor` 翻页。 |
| `GET /me/likes`、`PUT` / `DELETE /me/likes/{repo}` | 列出自己点过的赞，给作品点赞或取消。 |
| `GET /me/ratings`、`GET` / `PUT` / `DELETE /me/ratings/{repo}` | 列出自己的评分，读取、替换（`{"stars":4}`，整数 1–5）或删除单个评分。 |
| `GET` / `POST /me/comments/{repo}`、`DELETE /me/comments/{id}` | 列出自己在作品下的评论 ID，发表 `{"body":"很好玩！"}`（回复另加数字 `parent_id`），或删除自己的评论。 |
| `GET /me/wants`、`PUT` / `DELETE /me/wants/{handheld}` | 查看、投出或撤回掌机支持投票。 |
| `GET` / `PUT` / `DELETE /me/input` | 读取、替换或重置键盘和手柄映射。PUT 发送 `{"mapping":{"version":1,"keyboard":{"a":["Space"]}}}`。`mapping` 为 `null` 表示使用默认配置。 |

## 自己的云档案与存档

`GET /me/cloud` 返回账号的档案列表、用量和限额。向 `POST /me/cloud/profiles` 发送 `{"name":"Player"}` 创建档案。下表的 `P` 代表 `/me/cloud/profiles/{id}`，其中 `id` 取自返回的档案。访问其他账号的档案会得到 `404 not_found`。

| 请求 | 用途 |
| --- | --- |
| `GET P`、`PATCH P`、`DELETE P` | 查看档案和历史，用 `{"name":"Arcade"}` 改名，或连同全部文件及历史一起删除。 |
| `GET P/revisions`、`GET P/revisions/{revision}` | 列出保留的修订，或按编号、`latest` 读取某次修订的文件清单。 |
| `POST P/blobs/missing`、`PUT P/blobs/{sha256}`、`GET P/blobs/{sha256}` | 用 `{"sha256":[...]}` 查询缺少的文件（最多 1000 个小写 SHA-256 摘要），带 `Content-Length` 上传缺失文件的原始字节，或下载文件（支持 `Range`）。 |
| `POST P/revisions` | 带 `Content-Length` 提交完整文件清单。发送 `base_revision`（新档案为 0）和 `files`，每项含 `path`、`size`、`sha256`。遇到 `409 conflict`，先读最新修订，合并变更再提交。 |
| `POST P/revisions/{revision}/restore`、`GET P/files?path=…&revision=…` | 用 `{"base_revision":3}` 把保留的修订恢复为最新版，或按路径下载文件（`revision` 默认取最新版）。 |

## 用 Gizlet 密钥调用 AI

在「账号 → 资料」中连接 OpenRouter。用 `GET /me/openrouter` 查询 `connected_at`，未绑定时为 `null`。付费推理从所绑定的 OpenRouter 账号扣费。下例直接调用 `gizlet/test`，即使未绑定也能免费获得固定回复。[AI 请求格式](/api/v1/ai/openapi.json)

| 请求 | 输入与输出 |
| --- | --- |
| `GET /models`、`GET /audio/voices?model=…` | 列出模型 ID 和类型，或查询某个语音合成模型的音色 ID。 |
| `POST /chat/completions` | JSON `model`、`messages` → 对话回复。`stream: true` 开启 SSE 流。 |
| `POST /audio/speech` | JSON `model`、`voice`、`input` → 音频字节。 |
| `POST /audio/transcriptions` | multipart 表单 `model` 和音频 `file` → 转写文本。 |

```sh
curl -sS -H "$auth" --json ''{"model":"gizlet/test","messages":[{"role":"user","content":"Hello"}]}'' "$api/chat/completions"
```

## 处理错误

读取 JSON 中的 `error.code` 和 `error.message`。遇到 `401 unauthorized`，检查 Bearer 标头和密钥是否已撤销。`403 openrouter_unlinked` 表示需先绑定 OpenRouter 才能使用供应商模型。遇到 `400 bad_request` 或 `bad_mapping` 应修正请求体。`409 missing_blobs` 时，先上传 `error.missing` 中的文件，再提交清单。评论遇到 `429 rate_limited` 请稍后再试。`507 quota_exceeded` 时用 `GET /me/cloud` 查看用量。

依据：[src/api.ts](https://github.com/gizlet/gizlet/blob/main/src/api.ts)、[README](https://github.com/gizlet/gizlet/blob/main/README.md#api)。'),
('zh-TW', 'Gizlet 使用者 API 參考',
 '匿名查詢遊戲與發行版本。使用個人 API 金鑰讀取帳號身分與 Fame、參與社群、管理按鍵對應與雲端存檔，或呼叫 AI。',
 'Agent 可以代表玩家發出哪些請求？以下路徑皆相對於 `https://gizlet.io/api/v1`。路徑中的 `{repo}` 是完整的儲存庫識別字，例如 `github.com/gizlet/overeaten`。

## 建立並驗證個人 API 金鑰

登入後開啟「帳號 → 安全性」，依用戶端用途為金鑰命名，再建立金鑰。金鑰只會顯示一次，請立即複製到密鑰管理工具，讓用戶端透過 `GIZLET_API_KEY` 讀取。不再使用時，在同一頁撤銷。[管理個人金鑰](/account#security)

```sh
api=https://gizlet.io/api/v1
auth="Authorization: Bearer $GIZLET_API_KEY"
curl -sS -H "$auth" "$api/me"
```

`GET /me` 的 `user` 欄位會識別金鑰持有人，`session` 為 `null`。每次請求都會檢查帳號對目標資源的現有權限。編輯可以管理部落格文章，策展人可以管理商店項目，管理員可以管理工作人員角色。授予或收回權限後，現有金鑰的下一次請求就會使用新權限。

管理金鑰、登入方式和刪除帳號需使用登入後的帳號設定。發布軟體版本需要 GitHub Actions OIDC，伺服器維運需要專用的管理員權杖。

## 公開目錄、發行版本與社群

以下請求無需 Authorization 標頭。

| 請求 | 用途 |
| --- | --- |
| `GET /featured`、`GET /gizlets` | 瀏覽精選或搜尋。例如 `curl -sS "$api/gizlets?q=puzzle&limit=5"`。用回傳的 `next_cursor` 作為下一頁的 `cursor`。 |
| `GET /resolve?url=…`、`GET /links/{id}`、`GET /gizlets/{repo}` | 解析儲存庫網址或短連結、依 ID 查詢短連結、查看商店項目。 |
| `GET /gizlets/{repo}/releases`、`GET /gizlets/{repo}/releases/{tag}` | 列出發行版本，或查看指定版本及其安裝套件。 |
| `GET /gizlets/{repo}/install?target=aarch64-unknown-linux-gnu&tier=lite`、`GET /os/releases/latest` | 選擇相容套件或查詢質子 OS 發行版本。兩者都接受 `channel=stable`（預設）或 `channel=dev`。 |
| `POST /updates` | 批次檢查更新。JSON 包含 `target`、`tier` 和 `installed`。最多 200 項，每項含 `repo`、安裝時回傳的 `repository_id`、`id`、`version` 及選填的 `channel`。 |
| `GET /handhelds?status=unpicked`、`GET /developers/github.com/{owner}` | 查詢掌機 ID 和支援狀態，或瀏覽作者的公開作品。 |
| `GET /gizlets/{repo}/comments?cursor=…`、`GET /gizlets/{repo}/history` | 讀取留言與回覆，或最近 30 天的公開活動。 |
| `GET /seasons`、`GET /users/{handle}/card`、`GET /social/contributors/{platform}` | 查看賽季、公開 Fame 卡片（可選 `season`）或 `github`、`x`、`discord` 貢獻榜（`scope=season` 或 `total`）。 |

## 自己的 Fame、社群活動與按鍵

以下請求帶入 Bearer 標頭。有 JSON 內容時使用 `Content-Type: application/json`。

| 請求 | 用途 |
| --- | --- |
| `PUT /me/handle` | 以 `{"handle":"arcade-player"}` 設定公開使用者名稱。如果已有人使用，會回傳 `409 handle_taken`。 |
| `GET /me/devices`、`DELETE /me/devices/{id}` | 列出已登入的裝置，或將指定裝置登出。使用 `PUT /me/device` 回報裝置資訊需要該裝置自己的工作階段。 |
| `GET /me/gizlets`、`PUT` / `DELETE /me/gizlets/{repo}/link` | 查看連結的 GitHub 帳號的作品。對有管理權限的儲存庫，可以用 `{"id":"my-game"}` 設定短連結，或移除短連結。 |
| `GET /me/fame`、`GET /me/fame/history` | 讀取本季卡片，或用 `?season=0` 選擇賽季。歷史紀錄包含最近 30 天的活動，由新到舊，可用 `cursor` 翻頁。 |
| `GET /me/likes`、`PUT` / `DELETE /me/likes/{repo}` | 列出按過讚的作品、按讚或收回。 |
| `GET /me/ratings`、`GET` / `PUT` / `DELETE /me/ratings/{repo}` | 列出自己的評分，讀取、取代（`{"stars":4}`，整數 1–5）或刪除單項評分。 |
| `GET` / `POST /me/comments/{repo}`、`DELETE /me/comments/{id}` | 列出自己在作品下的留言 ID，發表 `{"body":"很好玩！"}`（回覆時附數字 `parent_id`），或刪除自己的留言。 |
| `GET /me/wants`、`PUT` / `DELETE /me/wants/{handheld}` | 查看、投下或撤回掌機支援票。 |
| `GET` / `PUT` / `DELETE /me/input` | 讀取、取代或重設鍵盤和控制器按鍵對應。PUT 傳送 `{"mapping":{"version":1,"keyboard":{"a":["Space"]}}}`。`mapping` 為 `null` 表示使用預設值。 |

## 自己的雲端設定檔與存檔

`GET /me/cloud` 回傳帳號的設定檔、用量和配額。向 `POST /me/cloud/profiles` 傳送 `{"name":"Player"}` 建立設定檔。下表的 `P` 代表 `/me/cloud/profiles/{id}`，其中 `id` 取自回傳的設定檔。存取其他帳號的設定檔會得到 `404 not_found`。

| 請求 | 用途 |
| --- | --- |
| `GET P`、`PATCH P`、`DELETE P` | 查看設定檔與歷史紀錄，以 `{"name":"Arcade"}` 重新命名，或連同所有檔案和歷史紀錄一起刪除。 |
| `GET P/revisions`、`GET P/revisions/{revision}` | 列出保留的版本，或以版本編號、`latest` 讀取檔案清單。 |
| `POST P/blobs/missing`、`PUT P/blobs/{sha256}`、`GET P/blobs/{sha256}` | 用 `{"sha256":[...]}` 查詢缺少的檔案（最多 1000 個小寫 SHA-256 摘要），附上 `Content-Length` 上傳缺少的原始位元組，或下載檔案（支援 `Range`）。 |
| `POST P/revisions` | 附上 `Content-Length` 提交完整檔案清單。傳送 `base_revision`（新設定檔為 0）及 `files`，每項含 `path`、`size`、`sha256`。遇到 `409 conflict`，先讀取最新版本，合併變更再提交。 |
| `POST P/revisions/{revision}/restore`、`GET P/files?path=…&revision=…` | 以 `{"base_revision":3}` 將保留的版本還原為最新版，或依路徑下載檔案（`revision` 預設取最新版）。 |

## 用 Gizlet 金鑰呼叫 AI

在「帳號 → 個人資料」中連結 OpenRouter。用 `GET /me/openrouter` 查詢 `connected_at`，未連結時為 `null`。付費推論會從連結的 OpenRouter 帳號扣款。以下範例直接呼叫 `gizlet/test`，無需連結也能免費取得固定回覆。[AI 請求格式](/api/v1/ai/openapi.json)

| 請求 | 輸入與輸出 |
| --- | --- |
| `GET /models`、`GET /audio/voices?model=…` | 列出模型 ID 和類型，或查詢語音合成模型的聲音 ID。 |
| `POST /chat/completions` | JSON `model`、`messages` → 對話回覆。`stream: true` 開啟 SSE 串流。 |
| `POST /audio/speech` | JSON `model`、`voice`、`input` → 音訊位元組。 |
| `POST /audio/transcriptions` | multipart 表單中的 `model` 和音訊 `file` → 逐字稿。 |

```sh
curl -sS -H "$auth" --json ''{"model":"gizlet/test","messages":[{"role":"user","content":"Hello"}]}'' "$api/chat/completions"
```

## 處理錯誤

讀取 JSON 中的 `error.code` 與 `error.message`。遇到 `401 unauthorized`，檢查 Bearer 標頭及金鑰是否已撤銷。`403 openrouter_unlinked` 表示需先連結 OpenRouter 才能使用供應商模型。遇到 `400 bad_request` 或 `bad_mapping` 請修正請求內容。遇到 `409 missing_blobs`，先上傳 `error.missing` 中的檔案，再提交清單。留言時若收到 `429 rate_limited`，請稍後再試。遇到 `507 quota_exceeded`，可用 `GET /me/cloud` 查看用量。

依據：[src/api.ts](https://github.com/gizlet/gizlet/blob/main/src/api.ts)、[README](https://github.com/gizlet/gizlet/blob/main/README.md#api)。'),
('ja', 'Gizlet ユーザー API リファレンス',
 'ゲームやリリースは匿名で検索できます。個人用 API キーを使うと、本人情報と Fame の取得、コミュニティへの参加、キー割り当てとクラウドセーブの管理、AI の呼び出しができます。',
 'エージェントはプレイヤーに代わって何をリクエストできるでしょうか。以下はすべて `https://gizlet.io/api/v1` からの相対パスです。パス内の `{repo}` は `github.com/gizlet/overeaten` のようなリポジトリ識別子全体を表します。

## 個人用 API キーを作成して確認する

ログインして「アカウント → セキュリティ」を開きます。クライアントを識別できる名前を付けてキーを作成してください。キーが表示されるのは一度だけです。コピーしてシークレットストアに保存し、`GIZLET_API_KEY` として読み込みます。不要になったら同じページで取り消せます。[個人用キーの管理](/account#security)

```sh
api=https://gizlet.io/api/v1
auth="Authorization: Bearer $GIZLET_API_KEY"
curl -sS -H "$auth" "$api/me"
```

`GET /me` の `user` がキーの所有者を示し、`session` は `null` になります。各リクエストで対象リソースに対する現在の権限が確認されます。編集者はブログ記事を、キュレーターはストアの作品を、管理者はスタッフの役割を管理できます。権限の付与や取り消しは発行済みのキーにも反映されます。

キー、ログイン方法の管理、アカウント削除はログイン後の設定画面で行います。ソフトウェアのリリース公開には GitHub Actions OIDC、サーバーの運用には専用の管理トークンを使用します。

## 公開カタログ、リリース、コミュニティ

以下のリクエストには Authorization ヘッダーは不要です。

| リクエスト | 用途 |
| --- | --- |
| `GET /featured`、`GET /gizlets` | おすすめの閲覧と検索。例は `curl -sS "$api/gizlets?q=puzzle&limit=5"`。続きは `next_cursor` を次の `cursor` に渡します。 |
| `GET /resolve?url=…`、`GET /links/{id}`、`GET /gizlets/{repo}` | リポジトリ URL や短縮リンクの解決、リンク ID の検索、ストアの作品情報の取得。 |
| `GET /gizlets/{repo}/releases`、`GET /gizlets/{repo}/releases/{tag}` | リリース一覧、または特定のリリースとパッケージを取得。 |
| `GET /gizlets/{repo}/install?target=aarch64-unknown-linux-gnu&tier=lite`、`GET /os/releases/latest` | 対応パッケージの選択、または Gizlet OS リリースの取得。どちらも `channel=stable`（既定）または `channel=dev` を指定できます。 |
| `POST /updates` | インストール済みのバージョンを一括確認。JSON に `target`、`tier` と `installed` を含めます。最大 200 件で、各項目には `repo`、インストール時に取得した `repository_id`、`id`、`version`、任意で `channel` を指定します。 |
| `GET /handhelds?status=unpicked`、`GET /developers/github.com/{owner}` | 携帯機の ID と対応状況、または作者の公開作品を取得。 |
| `GET /gizlets/{repo}/comments?cursor=…`、`GET /gizlets/{repo}/history` | コメントと返信、または直近 30 日間の公開アクティビティを取得。 |
| `GET /seasons`、`GET /users/{handle}/card`、`GET /social/contributors/{platform}` | シーズン、公開 Fame カード（`season` は任意）、`github`、`x`、`discord` の貢献ランキング（`scope=season` または `total`）を取得。 |

## 自分の Fame、コミュニティ活動、キー割り当て

Bearer ヘッダーを付けます。JSON の本文を送るときは `Content-Type: application/json` を指定します。

| リクエスト | 用途 |
| --- | --- |
| `PUT /me/handle` | `{"handle":"arcade-player"}` で公開ハンドルを設定。使用中の名前は `409 handle_taken` になります。 |
| `GET /me/devices`、`DELETE /me/devices/{id}` | ログイン中の端末を一覧表示し、指定した端末をログアウトできます。`PUT /me/device` で端末情報を報告するにはその端末のセッションが必要です。 |
| `GET /me/gizlets`、`PUT` / `DELETE /me/gizlets/{repo}/link` | 連携した GitHub アカウントの作品を取得。管理権限のあるリポジトリでは `{"id":"my-game"}` で短縮リンクを設定したり、リンクを削除したりできます。 |
| `GET /me/fame`、`GET /me/fame/history` | 今季のカードを取得。`?season=0` でシーズンを指定できます。履歴は直近 30 日間を新しい順に返し、`cursor` で続きが読めます。 |
| `GET /me/likes`、`PUT` / `DELETE /me/likes/{repo}` | 自分の「いいね」の一覧、追加、取り消し。 |
| `GET /me/ratings`、`GET` / `PUT` / `DELETE /me/ratings/{repo}` | 自分の評価を一覧表示。個別の評価は取得、`{"stars":4}` で変更（1～5 の整数）、削除ができます。 |
| `GET` / `POST /me/comments/{repo}`、`DELETE /me/comments/{id}` | 作品に投稿した自分のコメント ID を取得。`{"body":"楽しかった！"}` で投稿（返信は数値の `parent_id` も指定）、ID で自分のコメントを削除できます。 |
| `GET /me/wants`、`PUT` / `DELETE /me/wants/{handheld}` | 携帯機への対応を希望する自分の投票の一覧、投票、取り消し。 |
| `GET` / `PUT` / `DELETE /me/input` | キーボードとコントローラーの割り当てを取得、置換、リセット。PUT の本文は `{"mapping":{"version":1,"keyboard":{"a":["Space"]}}}`。`mapping` が `null` なら既定値です。 |

## 自分のクラウドプロフィールとセーブデータ

`GET /me/cloud` はプロフィール一覧、使用量、上限を返します。`POST /me/cloud/profiles` に `{"name":"Player"}` を送るとプロフィールが作成されます。表の `P` は、返された ID を使った `/me/cloud/profiles/{id}` を表します。他のアカウントのプロフィールは `404 not_found` になります。

| リクエスト | 用途 |
| --- | --- |
| `GET P`、`PATCH P`、`DELETE P` | プロフィールと履歴を取得、`{"name":"Arcade"}` で名前を変更、または全ファイルと履歴を含めて削除。 |
| `GET P/revisions`、`GET P/revisions/{revision}` | 保持されているリビジョンの一覧、または番号や `latest` に対応するファイル一覧を取得。 |
| `POST P/blobs/missing`、`PUT P/blobs/{sha256}`、`GET P/blobs/{sha256}` | `{"sha256":[...]}`（小文字の SHA-256 ダイジェストを最大 1000 件）で不足分を確認。不足ファイルのバイト列を `Content-Length` 付きでアップロード、またはダウンロード（`Range` 対応）。 |
| `POST P/revisions` | `Content-Length` を付けてファイル一覧全体をコミット。`base_revision`（新規なら 0）と `files` を送り、各ファイルに `path`、`size`、`sha256` を指定します。`409 conflict` の場合は最新版を読み、変更を統合してから再送します。 |
| `POST P/revisions/{revision}/restore`、`GET P/files?path=…&revision=…` | `{"base_revision":3}` で保持中のリビジョンを最新版として復元。またはパスを指定してダウンロード（`revision` の既定は最新版）。 |

## Gizlet キーで AI を呼び出す

「アカウント → プロフィール」で OpenRouter を連携します。`GET /me/openrouter` で取得する `connected_at` は未連携なら `null` です。有料の推論は連携した OpenRouter アカウントに課金されます。以下の例は `gizlet/test` を直接指定するため、連携なしで固定の応答を無料で取得できます。[AI リクエストのスキーマ](/api/v1/ai/openapi.json)

| リクエスト | 入出力 |
| --- | --- |
| `GET /models`、`GET /audio/voices?model=…` | モデル ID と種類、または指定した音声合成モデルで使える声の ID を取得。 |
| `POST /chat/completions` | JSON の `model`、`messages` → チャット応答。`stream: true` で SSE ストリームを返します。 |
| `POST /audio/speech` | JSON の `model`、`voice`、`input` → 音声のバイト列。 |
| `POST /audio/transcriptions` | multipart フォームの `model` と音声 `file` → 文字起こし。 |

```sh
curl -sS -H "$auth" --json ''{"model":"gizlet/test","messages":[{"role":"user","content":"Hello"}]}'' "$api/chat/completions"
```

## エラーの扱い

JSON の `error.code` と `error.message` を確認します。`401 unauthorized` では Bearer ヘッダーとキーの失効を確認してください。`403 openrouter_unlinked` の場合はプロバイダーのモデルを使う前に OpenRouter を連携します。`400 bad_request` や `bad_mapping` なら本文を修正します。`409 missing_blobs` なら `error.missing` のファイルをアップロードしてから再度コミットします。コメント投稿中の `429 rate_limited` は時間を置いて再試行します。`507 quota_exceeded` なら `GET /me/cloud` で使用量を確認します。

出典：[src/api.ts](https://github.com/gizlet/gizlet/blob/main/src/api.ts)、[README](https://github.com/gizlet/gizlet/blob/main/README.md#api)。')
)
INSERT OR IGNORE INTO blog_translations (post_id, translation_key, locale, title, summary, body)
SELECT p.id, p.translation_key, c.locale, c.title, c.summary, c.body
FROM blog_posts p CROSS JOIN copies c
WHERE p.slug = 'agent-user-api' AND p.translation_key = 'agent-user-api-v1' AND p.created_by = 'system:blog-guide';
