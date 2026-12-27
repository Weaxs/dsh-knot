import { randomUUID } from 'node:crypto';
import { DaemonClient } from '@getpaseo/client/internal/daemon-client';
import { raceAbort } from '../../dist/config.js';
import { AgentManager } from '../../dist/manager.js';
import { toolInputPreview } from '../../dist/policy/redact.js';

const mode = process.env.E2E_TRANSPORT ?? 'local';
const protocol = process.env.E2E_PROTOCOL ?? 'paseo';
const network = process.env.E2E_MODE_LABEL ?? mode;
const label = `${network}/${protocol}`;
const encryptedOverlay = mode === 'direct' && (network === 'tailscale' || network === 'headscale');
const timeoutMs = Number(process.env.E2E_TASK_TIMEOUT_MS ?? 180_000);

if (mode !== 'local' && mode !== 'direct') throw new Error(`Unsupported E2E transport: ${mode}`);

for (const name of ['OPENAI_BASE_URL', 'OPENAI_API_KEY', 'OPENAI_MODEL_NAME']) {
  if (!process.env[name]) throw new Error(`${name} is required for real model-backed E2E tests`);
}

function agentConfig(target) {
  if (!process.env.E2E_PASEO_PORT || !process.env.E2E_PASEO_PROVIDER || !process.env.E2E_PASEO_CWD) {
    throw new Error('A test Paseo daemon must be configured by run-compose.sh');
  }
  return {
    id: `${target}-${network}`,
    kind: 'paseo',
    transport: target === 'dsh' ? mode : 'local',
    host: target === 'dsh' ? process.env.DSH_HOST : undefined,
    encryptedOverlay: target === 'dsh' && encryptedOverlay,
    port: Number(process.env.E2E_PASEO_PORT),
    token: process.env.E2E_PASEO_PASSWORD,
    paseoProvider: process.env.E2E_PASEO_PROVIDER,
    dshCwd: process.env.E2E_PASEO_CWD,
    model:
      target === 'dsh' ? JSON.stringify(['openai', process.env.OPENAI_MODEL_NAME.replace(/^openai\//, '')]) : undefined,
    connectTimeoutMs: 30_000,
  };
}

async function verify(kind) {
  const config = agentConfig(kind);
  let manager = new AgentManager([config], timeoutMs);
  const marker = `AL-${randomUUID().slice(0, 8).toUpperCase()}`;
  const startedAt = Date.now();
  try {
    console.log(`[e2e] ${label}/${kind}: health check`);
    const deadline = AbortSignal.timeout(120_000);
    let waitingReason = '';
    const transientError =
      /ETIMEDOUT|ECONNREFUSED|ECONNRESET|EHOSTUNREACH|ENETUNREACH|socket hang up|failed to connect|transport closed|connection closed|configured provider is unavailable|timed out|timeout/i;
    while (true) {
      try {
        await manager.adapter(config.id).health(deadline);
        break;
      } catch (error) {
        const message = `${String(error?.message ?? error)} ${String(error?.data?.details ?? '')}`;
        const pairing = /pairing|not approved|not-paired/i.test(message);
        if ((!pairing && !transientError.test(message)) || deadline.aborted) throw error;
        const reason = pairing ? 'waiting for OpenClaw device approval' : 'waiting for the transport to become ready';
        if (waitingReason !== reason) console.log(`[e2e] ${label}/${kind}: ${reason}`);
        waitingReason = reason;
        if (/configured provider is unavailable/.test(message)) {
          // The first ACP probe can fail before the isolated OpenClaw approver runs.
          const daemon = new DaemonClient({
            url: `ws://${config.host ?? '127.0.0.1'}:${config.port}/ws`,
            password: config.token,
            clientId: `dsh-knot-e2e-${randomUUID()}`,
            clientType: 'cli',
            reconnect: { enabled: false },
          });
          try {
            await raceAbort(daemon.connect(), deadline);
            await raceAbort(
              daemon.refreshProvidersSnapshot({ providers: [config.paseoProvider], cwd: config.dshCwd }),
              deadline,
            );
          } catch (refreshError) {
            if (deadline.aborted || !transientError.test(String(refreshError))) throw refreshError;
          } finally {
            await daemon.close();
          }
        }
        await new Promise((resolve) => setTimeout(resolve, 2_000));
      }
    }
    console.log(`[e2e] ${label}/${kind}: health check passed; starting model task`);
    const prompts = [
      `Remember this exact token: ${marker}. Reply with only ${marker} and no other text. Do not call any tools.`,
      'Repeat the token I asked you to remember. Reply with only that token and no other text. Do not call any tools.',
      'Give me that same token one more time. Return only the token. Do not call any tools.',
    ];
    const runTurn = async (index, sessionId) => {
      const result = await manager.wait(manager.start(config.id, prompts[index], sessionId).id);
      assertCompleted(result, marker, `turn ${index + 1}`);
      if (!result.sessionId || (sessionId && result.sessionId !== sessionId))
        throw new Error('The turn did not use the expected Paseo session');
      return result.sessionId;
    };
    const session = await runTurn(0);
    const sessions = await manager.adapter(config.id).listSessions();
    if (!sessions.some((item) => item.id === session)) {
      throw new Error(`${kind} did not list the Paseo session created by the test`);
    }
    const reopen = async (count) => {
      await manager.close();
      manager = new AgentManager([config], timeoutMs);
      const history = await manager.adapter(config.id).getSessionMessages(session);
      const starts = history.flatMap((row, index) => (row.role === 'user' ? [index] : []));
      if (starts.length !== count) throw new Error(`Expected exactly ${count} user turns after reconnect`);
      for (const [i, start] of starts.entries()) {
        const answer = history
          .slice(start + 1, starts[i + 1])
          .filter((row) => row.role === 'assistant')
          .map((row) => row.text)
          .join('');
        if (history[start].text !== prompts[i] || !answer.includes(marker))
          throw new Error(`Missing or out-of-order prompt or reply for turn ${i + 1}`);
      }
    };
    await reopen(1);
    await runTurn(1, session);
    await reopen(2);
    await runTurn(2, session);
    await reopen(3);
    console.log(`[e2e] ${label}/${kind}: ${sessions.length} visible session(s) after the task`);
    console.log(`E2E_PASS ${label}/${kind} elapsedMs=${Date.now() - startedAt}`);
  } finally {
    await manager.close();
  }
}

function assertCompleted(job, marker, stage) {
  if (job.status !== 'completed') {
    let reason = job.error ?? '';
    for (const key of ['OPENAI_API_KEY', 'E2E_PASEO_PASSWORD', 'OPENCLAW_GATEWAY_TOKEN', 'TAILSCALE_AUTHKEY']) {
      if (process.env[key]) reason = reason.replaceAll(process.env[key], '[REDACTED]');
    }
    const detail = toolInputPreview(reason)?.replace(/\s+/g, ' ');
    throw new Error(`${stage} failed with status ${job.status}${detail ? ` (${detail})` : ''}`);
  }
  if (!job.text.includes(marker)) {
    throw new Error(`${stage} did not return the expected marker`);
  }
}

const failures = [];
const targets = (process.env.E2E_TARGET ?? 'dsh').split(',').filter(Boolean);
for (const kind of targets) {
  try {
    await verify(kind);
  } catch (error) {
    failures.push(kind);
    console.error(`[e2e] ${label}/${kind}: FAILED`, error);
  }
}
if (failures.length > 0) throw new Error(`${label}: transport tests failed for ${failures.join(', ')}`);
console.log(`E2E_PASS ${label}: ${targets.join(', ')} completed real model-backed tasks and continuations`);
