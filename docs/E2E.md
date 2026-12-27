# Real end-to-end testing

The `Transport Integration Tests` workflow starts official Hermes and OpenClaw images and DSH in ACP mode, then executes model-backed tasks through the plugin. These tests do not use protocol mocks and do not treat a successful gateway startup as a passing test.

## Jobs

The matrix runs seven cases when model and network secrets are available.

| Target     | Local                                                   | Tailscale                                       | Headscale                                         |
| ---------- | ------------------------------------------------------- | ----------------------------------------------- | ------------------------------------------------- |
| Hermes     | Paseo Hermes provider through Compose stdio             |                                                 |                                                   |
| OpenClaw   | Paseo custom provider to the loopback-published Gateway | Paseo custom provider to the Gateway tailnet IP | Paseo custom provider to the Gateway Headscale IP |
| Remote DSH | Paseo with DSH ACP on a loopback-published port         | Paseo over the tailnet                          | Paseo over Headscale                              |

Hermes and OpenClaw tests start an isolated local Paseo daemon. The Hermes case uses its bundled provider and the OpenClaw case registers `openclaw acp` as a custom provider. The Tailscale and Headscale cases use authenticated private overlays for the underlying Gateway connections.

Every job tests exactly one target:

1. Check protocol health.
2. Start a task that asks the model to remember and return a random token.
3. Require a completed result containing that token.
4. Reconnect and continue the same remote session, then ask the model to repeat it.
5. After two successful replies, reconnect with a fresh manager. Verify both prompts in order and the token in each reply before sending a distinct third prompt.
6. Continue the same session once more. Reconnect and require exactly three user turns, in order, each followed by a reply containing the token.

The second response verifies a real model invocation and remote session continuity. A manual `workflow_dispatch` without required credentials fails explicitly. Push, pull request, and scheduled runs emit a visible warning and skip only the missing E2E jobs (for example on fork pull requests without repository secrets); they never substitute mocks or report skipped jobs as passing.

## Required secrets

Configure these repository or organization Actions secrets:

| Secret              | Used for                                                                                                                          |
| ------------------- | --------------------------------------------------------------------------------------------------------------------------------- |
| `OPENAI_BASE_URL`   | OpenAI-compatible model API base URL, normally ending in `/v1`                                                                    |
| `OPENAI_API_KEY`    | Credential for that model API                                                                                                     |
| `OPENAI_MODEL_NAME` | Exact model ID used by all three targets                                                                                          |
| `TAILSCALE_AUTHKEY` | **Reusable and ephemeral** Tailscale pre-auth key (`tskey-auth-...`) for the runner and sidecar. Required only by Tailscale jobs. |

Enable both **Reusable** and **Ephemeral** when generating the [Tailscale auth key](https://tailscale.com/docs/features/access-control/auth-keys). The preflight can check the key prefix, which is the same for both persistent and ephemeral keys.

Headscale needs no external account or secret. Each job creates its own user and pre-auth keys. The runner generates a temporary Paseo password for each case.

`OPENCLAW_GATEWAY_TOKEN` is the ephemeral test Gateway password.

## Model configuration

- Hermes receives a generated `config.yaml` with `model.provider: custom`, `model.default`, `base_url`, and `key_env: OPENAI_API_KEY`.
- OpenClaw receives a generated `openclaw.json` using `models.providers.openai` with `openai-completions` and `agents.defaults.model.primary = openai/<model>`.
- DSH receives a profile patch targeting `llm-pi-ai`. It declares the exact model on an `openai-completions` route, lists `low`, `high` and `max` reasoning levels, disables the unsupported `developer` role for GLM compatibility, and passes the ACP model ID as the JSON string `["openai","<model>"]` through Paseo.

No tools are enabled for the test task. Containers use AliDNS (`223.5.5.5`) and DNSPod (`119.29.29.29`) because the configured model endpoint uses region-specific DNS answers. The runner also tries DoH providers and writes a returned IPv4 address into container `/etc/hosts`; a public regional-DNS fallback mapping in `.github/workflows/e2e.yml` is used only when those providers return NXDOMAIN. Tailscale sidecars do not replace those resolvers.

If `OPENAI_BASE_URL` points to `127.0.0.1` or `localhost`, the generated container configuration rewrites the host to `host.docker.internal`. On Linux, Compose maps that name through `host-gateway`.

Compose waits for s6 to write the default Hermes gateway status file before the harness installs the test configuration and runs `hermes gateway ensure`. Paseo launches Hermes ACP under the same user and profile. For OpenClaw, Paseo probes the provider from the configured working directory and refreshes that catalog after test-device approval.

## OpenClaw device approval

- Local connections use OpenClaw's trusted loopback auto-approval behavior.
- Tailscale and Headscale are remote connections. A sidecar watches `openclaw devices list --json` and calls `openclaw devices approve <requestId>` for new test devices.

The official OpenClaw ACP command uses a temporary client state directory for its device identity.

## Remote DSH

The DSH image runs a password-protected Paseo daemon with relay disabled. Its `dsh` provider extends ACP and launches `dsh --profile acp --patch /tmp/dsh-e2e/patch.yml`. Local publishes the daemon on loopback. The two overlay jobs reach that daemon inside their respective test networks.

## Running the workflow

Run **Transport Integration Tests** manually through `workflow_dispatch`. Select a supported transport and target from the matrix, or let it run automatically on pull requests targeting `main` and pushes to `main` when runtime, build, or E2E files change, as well as on its weekly schedule. The normal `CI` workflow separately runs version sync, Biome, TypeScript, unit/protocol tests, build, and package checks without model credentials.

To run one transport/target locally with Docker and the same credentials:

```bash
export OPENAI_BASE_URL='https://your-endpoint.example/v1'
export OPENAI_API_KEY='...'
export OPENAI_MODEL_NAME='your-model'
bash .github/e2e/scripts/run-compose.sh local dsh
bash .github/e2e/scripts/run-compose.sh local hermes
bash .github/e2e/scripts/run-compose.sh local openclaw
```

For Tailscale mode, also export `TAILSCALE_AUTHKEY` and connect the local machine to the same tailnet first. The Headscale script starts its own control plane and joins the local machine to it. All three modes use Docker to run the target agents. OpenClaw uses a local `openclaw` binary when present. The CI fallback launches the official image with Docker host networking. The runner installs the pinned Paseo CLI in a temporary directory. Set `KNOT_PASEO_CLI` to use a locally installed executable.

## Logs and cleanup

The script logs out the ephemeral Tailscale sidecar before stopping the container. The Tailscale GitHub Action logs out the runner in its post step. After an abrupt stop, Tailscale removes ephemeral devices after a period of inactivity. See [Tailscale ephemeral nodes](https://tailscale.com/docs/features/ephemeral-nodes).

Each script uses a unique Compose project and removes containers, networks, and volumes on exit. On failure, the workflow uploads container and adapter logs as artifacts. Logs should not contain model credentials, but hostnames, device IDs, session IDs, and model output are expected test data.

Model calls cost money and can take several minutes. Each job has a 35-minute timeout, and adapter tasks have their own timeout as well.
