<p align="center">
  <img src="docs/assets/banner.svg" alt="dsh-knot — Direct multi-agent bridge for DeepSeek Harness" width="100%" />
</p>

<p align="center">
  <a href="https://github.com/Weaxs/dsh-knot/actions/workflows/ci.yml">
    <img src="https://github.com/Weaxs/dsh-knot/actions/workflows/ci.yml/badge.svg" alt="CI" />
  </a>
  <a href="https://github.com/Weaxs/dsh-knot/actions/workflows/e2e.yml">
    <img src="https://github.com/Weaxs/dsh-knot/actions/workflows/e2e.yml/badge.svg" alt="Transport E2E" />
  </a>
  <a href="https://www.npmjs.com/package/@weaxs/dsh-knot">
    <img src="https://img.shields.io/npm/v/@weaxs/dsh-knot?color=4F7DF3&label=npm" alt="npm version" />
  </a>
  <img src="https://img.shields.io/badge/node-%3E%3D22.13-339933" alt="Node >= 22.13" />
  <img src="https://img.shields.io/badge/protocol-Paseo%20%2B%20MCP-6366F1" alt="Paseo + MCP" />
  <a href="LICENSE">
    <img src="https://img.shields.io/badge/license-MIT-blue" alt="MIT License" />
  </a>
</p>

<p align="center">
  Connect <strong>DeepSeek Harness (dsh)</strong> directly with <strong>Paseo agents</strong>, including Hermes, OpenClaw and remote <strong>dsh</strong>, on the same host or over a private network, with a built-in dsh Web UI and read-only MCP session sharing.
</p>

---

## Highlights

| Capability              | What you get                                                                                                  |
| ----------------------- | ------------------------------------------------------------------------------------------------------------- |
| **Paseo**               | Discover ready providers on a Paseo daemon. Paseo owns agent processes and provider compatibility.            |
| **Remote DSH**          | Run DeepSeek Harness as an ACP provider on the Paseo daemon.                                                  |
| **Built-in dsh Web UI** | Chat with remote agents, browse sessions, review approvals, cancel jobs, and manage read-only MCP sharing.    |
| **Read-only MCP**       | Share explicitly allow-listed local dsh sessions on a separate authenticated listener.                        |
| **Live E2E**            | Model-backed checks cover Hermes, OpenClaw and Remote DSH via Paseo. See the [transport matrix](docs/E2E.md). |

---

## Web UI Dashboard

When loaded in `dsh web`, **dsh-knot** registers the **Remote Agents / 远端助手** sidebar entry:

<p align="center">
  <img src="docs/assets/dashboard-preview.png" alt="DSH Knot Web UI inside DeepSeek Harness" width="100%" />
</p>

- **Resume a conversation** by opening Remote Agents. Knot remembers the last agent and session in this browser for the same agent ID, endpoint, provider and workspace. Load additional sessions or older messages on demand. Search covers loaded sessions. The panel loads up to 2,000 entries per view. Select another agent to expand its conversations. Use the panel button to hide or show the list.
- **Keep your place** when switching conversations. Unsent drafts and scroll positions stay in memory for up to 100 recent conversations. Scroll up to pause automatic scrolling, then choose **New messages** to jump to the latest reply.
- **Organize conversations** with the **•••** button on a session row. Rename or pin conversations in this browser, or copy the remote session ID. Names and pins are scoped to the same connection and workspace and leave the remote session unchanged.
- **Send and retry**. The message appears immediately. If the host does not acknowledge it, retry the unchanged message to reuse its submission ID. The host deduplicates retries while it retains the job.
- **Follow background work** from the sidebar icon. Blue means work is running, amber means approval is needed, green means a result is ready, and red indicates failure. While the icon is mounted outside the panel, it checks the local host every five seconds for job IDs and statuses only. Click a completion notification to open its conversation. The unread count remains after the notification disappears. Open Remote Agents to jump to a pending approval or unread result. Inside the panel, select a task to open its conversation. Approvals always require an explicit choice. If the host restarted during a remote turn, review any outstanding approval directly in Paseo.
- **Agent settings** holds connection management, diagnostics and read-only sharing.
- **Update Knot** from the new version badge in chat or Agent settings. It opens the installed package in Plugins, where you can review and apply the update. Older hosts without plugin navigation open GitHub Releases. While the panel is open, Knot checks the installed package name on npm in the background and falls back to npmmirror. Successful checks are cached for one hour. Git checkouts skip this check.
- **Inspect connections**: Run `knot_doctor` across all configured agents or expand per-agent gateway checks.
- Expand **Thinking** or **Activity** when the agent reports reasoning or tool activity. Queue follow-up messages while a turn is running (queued turns execute in order after the current turn completes and can be removed before dispatch). Reopen a listed remote session to continue it. The panel reads the Paseo timeline and refreshes running sessions, including after a local restart. Recent tasks and unsent drafts are local and temporary. To display reasoning from OpenClaw, enable reasoning visibility for the session. [OpenClaw reasoning settings](https://docs.openclaw.ai/tools/thinking#reasoning-visibility-reasoning)
- Drag the divider beside the conversation history to resize it, or focus it and use the arrow keys. Double-click to reset.
- **Control local sharing**: Review all shared IDs even when local sessions cannot be listed. Grants require a successful save. Revocation takes effect immediately. If saving fails, retry before restarting the host to keep the session private after restart.

---

## Architecture

<p align="center">
  <img src="docs/assets/architecture.svg" alt="dsh-knot Architecture" width="100%" />
</p>

See [docs/DESIGN.md](docs/DESIGN.md) for protocol contracts, event normalization, and security boundaries.

---

## Install

Both npm package names ship identical builds: **`@weaxs/dsh-knot`** and **`dsh-knot`**.

Knot accepts all dsh versions, including prereleases. It still requires the host APIs it uses, such as `defineTool` and the Web client slots.

### From npm inside DeepSeek Harness

```text
Plugins → Add plugin → npm → @weaxs/dsh-knot
```

### From a local checkout

```bash
git clone https://github.com/Weaxs/dsh-knot.git
cd dsh-knot
npm ci
npm run build
```

Then add the absolute repository directory through **Plugins → Add plugin** and restart dsh.

---

## Quick Start

> **Fastest path:** Prefer to let your server agent and local `dsh` agent handle installation, private networking, and verification automatically? Use the **[Connect a Remote Agent with Two Prompts](docs/TWO_PROMPT_SETUP.md)** guide — pick a network, copy Prompt 1 to the target host, and forward its handoff block with Prompt 2 to your local `dsh` agent.

1. Open **Remote Agents / 远端助手** in the left sidebar of `dsh web`.
2. Click **Add Agent**. Choose a saved connection, try the local daemon at `127.0.0.1:6767`, or select a network and enter the daemon URL. You can also copy the setup prompt and import the returned [JSON handoff](docs/TWO_PROMPT_SETUP.md).
3. Enter the Paseo password separately and specify an existing workspace on the daemon host. Click **Find agents** and choose a ready provider. Refresh if a provider is still starting.
4. Review the ID and click **Connect and chat**. Knot checks the connection before saving. On failure, retry or copy the diagnostic information from settings.
5. A saved connection can serve multiple providers. Edits affect the selected assistant by default. To change the address or password for several assistants, review the listed names and opt into updating them together. A failed check keeps all original settings. Saving unchanged settings leaves active tasks alone. Confirm before interrupting active or queued tasks.

Settings are stored in `$DSH_KNOT_STATE_DIR/agents.json` when set, otherwise in `$DSH_HOME/knot/agents.json` (default `~/.dsh/knot/agents.json`). The file has `0600` permissions.

Only `kind: paseo` is supported. Recreate direct connections in Paseo. Knot skips retired saved entries and drops them on the next write. Replace any obsolete entries in declarative configuration before starting.

### Paseo

Run a Paseo daemon on the machine that runs the agents. For a same-host setup, use `ws://127.0.0.1:6767/ws`. For remote access, choose a [connection method](#transports). A Paseo address points to the daemon, not a harness HTTP API. Install, enable, and authenticate providers in Paseo before loading the list in Knot. [Paseo setup](https://github.com/getpaseo/paseo/blob/v0.22.1/README.md) · [Paseo provider setup](https://github.com/getpaseo/paseo/blob/v0.22.1/public-docs/providers.md)

For Hermes, activate Paseo's bundled Hermes provider. For OpenClaw, add a custom ACP provider to Paseo that runs the official `openclaw acp` command. For a remote Gateway, add `--url` and `--token-file` to that provider's command in Paseo. [Paseo custom providers](https://github.com/getpaseo/paseo/blob/v0.22.1/docs/custom-providers.md) · [OpenClaw ACP setup](https://docs.openclaw.ai/cli/acp)

#### DeepSeek Harness through Paseo

On the daemon host, check that `dsh --profile acp --help` works. Merge this entry into `agents.providers` in `$PASEO_HOME/config.json` (default `~/.paseo/config.json`), then restart the daemon.

```json
{
  "dsh": {
    "extends": "acp",
    "label": "DeepSeek Harness",
    "command": ["dsh", "--profile", "acp"]
  }
}
```

Use **Find agents** on the Paseo connection and select **DeepSeek Harness**. Paseo launches the ACP process on that machine. Only sessions created through this Paseo connection can be reopened. Existing `dsh web` conversations stay in dsh. For an explicit model, use the ACP model ID reported by dsh, for example `["openai","my-model"]`. See [Paseo ACP providers](https://github.com/getpaseo/paseo/blob/v0.22.1/docs/custom-providers.md#acp-providers).

### Declarative configuration

```yaml
- id: knot
  name: "@weaxs/dsh-knot"
  config:
    agents:
      - id: hermes-via-paseo
        kind: paseo
        transport: local
        paseoProvider: hermes
        dshCwd: /home/agent/work
      - id: dsh-remote
        kind: paseo
        paseoProvider: dsh
        dshCwd: /home/agent/work
        transport: direct
        host: wss://dsh-host.example-tailnet.ts.net/ws
        tokenEnv: DSH_KNOT_PASEO_PASSWORD
```

The Paseo configuration accepts a provider ID, an optional model override, and the daemon password via `token` or `tokenEnv` (default `DSH_KNOT_PASEO_PASSWORD`). The provider's own credentials and launch settings belong in Paseo.

### Verify with `knot_doctor`

Click **Test all connections** in the Web UI or ask dsh:

```text
Use knot_doctor to check every configured agent.
```

`knot_doctor` checks endpoint reachability and protocol health.

---

## Model Tools

| Tool             | Purpose                                                                           |
| ---------------- | --------------------------------------------------------------------------------- |
| `agent_list`     | List configured agents and optionally probe their health.                         |
| `agent_ask`      | Start a remote task and return a `jobId` immediately (or `wait: true`).           |
| `agent_continue` | Send a follow-up message to the same remote session.                              |
| `agent_status`   | Read streamed output, state, errors, and pending approvals.                       |
| `agent_cancel`   | Abort the local stream and cancel the remote run while preserving partial output. |
| `agent_respond`  | Answer a pending remote approval using one of its offered choices.                |
| `knot_doctor`    | Diagnose endpoint reachability and protocol health.                               |

Long tasks run in the background with bounded in-memory output and finished-job eviction. Tool cancellations (`exec.signal`) are forwarded into network calls, waits, doctor checks, and remote cancellations. When the originating dsh Agent supports `followup`, completion updates are posted back automatically.

---

## Reverse Read-Only MCP Sharing

Expose explicitly allow-listed local dsh sessions to remote agents over a **separate read-only HTTP listener** (never mounted on the dsh Web UI):

```bash
export DSH_KNOT_TOKEN='a-long-random-token'
```

```yaml
- id: knot
  name: "@weaxs/dsh-knot"
  config:
    mcp:
      enabled: true
      host: 127.0.0.1
      port: 19400
      allowSessions:
        - your-exact-dsh-session-id
```

- **Tools exposed**: `dsh_sessions_list`, `dsh_session_read`, `dsh_session_watch` (read-only).
- **Security**: Deny-by-default (`allowSessions: []` shares nothing), refuses wildcard hosts (`0.0.0.0` / `::`), constant-time Bearer verification, 1 MB body cap (`413` on overflow), 50-item JSON-RPC batch cap, and recursive circular-safe secret redaction.

For remote access, change `mcp.host` to the dsh host's Tailscale address and use its MagicDNS hostname in the remote client:

```yaml
mcp_servers:
  dsh:
    url: http://dsh-host.example-tailnet.ts.net:19400/mcp
    headers:
      Authorization: Bearer ${env:DSH_KNOT_TOKEN}
    trust: untrusted
```

---

## Transports

The picker guides setup over existing networks. It does not install VPN clients, open ports or change routes. Every harness uses the same Paseo client.

| Connection | Example Paseo address          | Setup                                                                                                                                                                   |
| ---------- | ------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Public     | `wss://paseo.example.com/ws`   | Use a trusted TLS certificate, WebSocket forwarding and a strong daemon password. Keep the daemon on loopback behind the proxy and restrict ingress to trusted clients. |
| Tailscale  | `wss://node.example.ts.net/ws` | Use the Tailscale Serve address reachable from the dsh host.                                                                                                            |
| Headscale  | `ws://node.internal:6767/ws`   | Use an enrolled node and verify the encrypted route. Keep the existing control server.                                                                                  |
| WireGuard  | `ws://10.0.0.2:6767/ws`        | Verify that the tunnel routes this IP and the daemon is reachable on it.                                                                                                |
| LAN        | `wss://server.lan/ws`          | Use a trusted TLS endpoint on the LAN.                                                                                                                                  |
| Local      | `ws://127.0.0.1:6767/ws`       | Use the machine running dsh. The port is optional.                                                                                                                      |

The first five choices use `transport: direct`. Local uses `transport: local`. Selecting a VPN never confirms encryption automatically.

Credentialed connections require HTTPS or WSS outside loopback. For a verified encrypted overlay, select the encrypted private network checkbox in Remote Agents or set `encryptedOverlay: true` for the endpoint in `cordis.patch.yml`. If a saved HTTP or WebSocket connection is blocked after upgrading, edit its URL to use HTTPS or WSS, or select the checkbox after verifying the encrypted route. Ordinary private LANs require HTTPS or WSS.

---

## Development & Release

```bash
npm ci
npm run lint
npm run typecheck
npm test
npm run build
npm run check
```

- Repository rules & lessons: [AGENTS.md](AGENTS.md)
- Two-prompt agent setup guide: [docs/TWO_PROMPT_SETUP.md](docs/TWO_PROMPT_SETUP.md)
- Protocol architecture: [docs/DESIGN.md](docs/DESIGN.md)
- Live E2E matrix: [docs/E2E.md](docs/E2E.md)

The repository uses `0.1.0` in the package manifest and lockfile. To release, push tag `v<semver>` on the intended commit. GitHub Actions applies the tag version to the package manifest and lockfile in its checkout, verifies the build, publishes both npm packages with provenance, and creates the GitHub Release. The plugin reads its runtime version from the installed package manifest. To retry an existing tag, run the **Release** workflow from `main` with that tag.

In npm, configure a GitHub Actions [trusted publisher](https://docs.npmjs.com/trusted-publishers/) for both `@weaxs/dsh-knot` and `dsh-knot`. Use owner `Weaxs`, repository `dsh-knot`, workflow `release.yml`, and enable `npm publish`.

## License

[MIT](LICENSE)
