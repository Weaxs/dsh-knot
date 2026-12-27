# Connect a Remote Agent with Two Prompts

Use the first prompt on the machine that runs the provider and the second in your local dsh. You can also copy a shorter setup prompt from **Add Agent**. All connections use [Paseo](../README.md#paseo), including [DeepSeek Harness](../README.md#deepseek-harness-through-paseo).

## 1. Prepare the provider host

Choose a [network](../README.md#transports) and specify the target assistant. For example, ask for DSH over Tailscale or Hermes on the same machine.

```text
Prepare this machine for DSH Knot.
Assistant: <DSH, Hermes, OpenClaw or another configured provider>
Network: <direct, tailscale, headscale, wireguard, lan or local>

Identify the account, supervisor and workspace that should run the provider.
Reuse an existing private route. Keep the daemon on loopback for local use
or behind an authenticated WSS proxy. Preserve existing Headscale enrollment.
Do not expose a new public port or enable relay. Use a strong Paseo password.
Keep credentials out of chat, logs and URLs. Tell me separately how to
retrieve the password securely, without printing it.

Install or reuse Paseo. Check the provider under the daemon's account.
For DSH register a provider named dsh extending acp with command
["dsh","--profile","acp"]. Verify the model is configured for this profile.
For Hermes use the bundled provider. For OpenClaw configure openclaw acp.
Ask me to perform any required login or device pairing. Verify the daemon,
provider readiness and existing working directory before reporting success.

Return a JSON object with exactly these fields: network, endpoint (ws://
or wss:// with no credentials, query or fragment), dshCwd (absolute path
on this host), paseoProvider (provider ID) and id (suggested assistant ID).
```

Example handoff for a private WSS endpoint

```json
{
  "network": "tailscale",
  "endpoint": "wss://node.example.ts.net/ws",
  "dshCwd": "/home/agent/work",
  "paseoProvider": "dsh",
  "id": "work-dsh"
}
```

## 2. Connect from local dsh

To use the dashboard directly, copy just the JSON, import it in **Remote Agents → Add Agent**, check the address, and enter the password separately. Otherwise append the JSON to this prompt.

```text
Connect my active local DeepSeek Harness profile to the Paseo assistant
in the JSON below. Check which dsh profile and plugin installation I use.
Install @weaxs/dsh-knot if needed. Preserve other assistants and MCP shares.
Confirm the endpoint and private route match my choice. For remote passwords
require WSS unless I have verified an encrypted overlay to that endpoint.
Never infer encryption from a network label or use plain WS over ordinary LAN.

Use the existing saved connection if it matches. Otherwise help me import
the JSON in Remote Agents or configure kind paseo with the provider ID and
workspace supplied. Use a matching local credential reference or ask me
to enter the password in the masked field. Never ask for a secret in chat.
Run knot_doctor, then ask the assistant to remember a fresh short marker.
Continue the same session, ask for the marker without repeating it and
check both replies. Report any failed check and the next concrete step.

Handoff JSON:
```
