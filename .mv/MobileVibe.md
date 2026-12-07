<!-- mobilevibe-bootstrap-context:v1 -->
# MobileVibe Context

This project is registered with MobileVibe Desktop Connector.

## MobileVibe Agent Context

- MobileVibe may start or resume Claude/Codex agent conversations in this project through the Desktop Connector and orchestration API.
- Conversation-to-conversation and agent-to-agent traffic must remain visible and inspectable; if it gets noisy, collapse or group it visually, but do not hide or swallow it.
- Treat the project folder as the source of truth for code and project-specific instructions.
- Preserve user-authored instructions in AGENTS.md, CLAUDE.md, and other project files.
- Do not store secrets, tokens, API keys, or private credentials in agent instruction files.
- When asked to report status to MobileVibe, include the concrete files changed, tests run, and any remaining blockers.

## Desktop Connector Runtime Port Discovery

Agents that call MobileVibe loopback APIs must discover the live Desktop Connector runtime port first. Do not assume port 3000; packaged tray/menu-bar runtimes normally bind a dynamic 127.0.0.1 port.

Primary source:
- Read `.dc-port` from the Desktop Connector state/runtime root. It contains the current loopback port as plain text and is rewritten every time the runtime starts listening.
- If you also need host/process metadata, read `desktop-connector-runtime.json` from the same root and use its `host` plus the `.dc-port` port.
- Source-mode dogfood path on Sam's Windows machine: `C:\dev\vibpt\desktop-connector\local-server\desktop-connector-runtime.json`.
- Packaged Windows state path is typically under `$env:LOCALAPPDATA\MobileVibe\state\desktop-connector-runtime.json`.

PowerShell example:
```powershell
$portPath = 'C:\dev\vibpt\desktop-connector\local-server\.dc-port'
$runtimePath = 'C:\dev\vibpt\desktop-connector\local-server\desktop-connector-runtime.json'
$port = (Get-Content -Raw -LiteralPath $portPath).Trim()
$runtime = Get-Content -Raw -LiteralPath $runtimePath | ConvertFrom-Json
$baseUrl = "http://$($runtime.host):$port"
```

Fallback when the port hint/runtime file is stale or unavailable: inspect the Desktop Connector tray log for `Discovered server port <port>`, then call `http://127.0.0.1:<port>/api/mv/status` to verify the runtime before sending messages.

## Chat-to-Chat / Send APIs

Use these APIs when one MobileVibe agent needs to message another conversation or project through the local Desktop Connector runtime:

- Project-level send: `POST /api/:projectId/send-message` with JSON such as `{ "message": "status?", "source": "orchestration", "sourceLabel": "MV-Control" }`. This compatibility route sends to the project's active agent surface or current CLI conversation. For C2C attribution, use a source value the route normalizes to orchestration: `orchestration`, `orch`, `controller`, or `mv-control`.
- Direct CLI conversation send: `POST /api/cli-agents/conversations/<conversationId>/messages` with JSON such as `{ "text": "status?", "source": "orchestration", "sourceConversationId": "cli_controller", "controllerConversationId": "cli_controller", "sourceLabel": "MV-Control" }`. Use this when you know the target `cli_...` conversation id; it is the preferred C2C route for CLI conversations. The C2C linkage is the sending/controller conversation id in `sourceConversationId` or `controllerConversationId`, not a project id.
- Orchestration API, when enabled, lives under `/api/orch/v1` and is conversation-keyed. Prefer the stable tunnel base URL `https://<workspaceId>.d.mobilevibe.com/api/orch/v1/...` plus the orch bearer token for controller-style automation. Keep orch tokens in process memory or mode-restricted temp files only; never print, persist, or commit them.
<!-- /mobilevibe-bootstrap-context:v1 -->
