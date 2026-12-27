import { PaseoConnectionError } from './adapters/paseo.js';
import { raceAbort, secret, urlHost } from './config.js';
import type { AgentManager } from './manager.js';
import { redactText } from './policy/redact.js';
import type { AgentAdapter, AgentConfig, DoctorStep } from './types.js';

export type { DoctorStep } from './types.js';

export async function runDoctor(
  manager: AgentManager,
  only?: string,
  signal?: AbortSignal,
): Promise<{ agents: Array<{ id: string; steps: DoctorStep[] }> }> {
  signal?.throwIfAborted();
  const configs = manager.configs.filter((config) => !only || config.id === only);
  if (only && configs.length === 0) throw new Error(`Unknown agent "${only}"`);
  const agents = await Promise.all(
    configs.map(async (config) => {
      const { steps } = await probeAgent(manager, config, signal);
      return { id: config.id, steps };
    }),
  );
  return { agents };
}

export async function probeAgent(manager: AgentManager, config: AgentConfig, signal?: AbortSignal) {
  const result = await checkGateway(config, () => manager.adapter(config.id), signal);
  const connection = manager.recordDoctorResult(config, result.steps);
  return { ...result, connection };
}

function gatewayHint(detail: string): string {
  const value = detail.toLowerCase();
  if (value.includes('gateway credentials require https/wss')) {
    return 'Use an HTTPS/WSS endpoint, or enable the encrypted overlay setting after verifying the private network.';
  }
  if (/http 40[13]|unauthorized|password|authentication|token|api.key/.test(value)) {
    return 'Verify the Paseo daemon password in the agent settings.';
  }
  if (/certificate|self.signed|altname|wrong version number/.test(value)) {
    return 'Check the endpoint scheme and hostname, and verify the TLS certificate is trusted.';
  }
  if (/enotfound|eai_again|could not resolve/.test(value)) {
    return 'Verify the hostname and that this device can resolve it on the private network.';
  }
  if (
    /timed out|timeout|econnrefused|connection refused|socket hang up|transport closed|paseo connection closed/.test(
      value,
    )
  ) {
    return 'Verify the gateway is running and this device can reach the endpoint through the private network or proxy.';
  }
  return 'Verify that the endpoint serves this agent protocol.';
}

export class GatewayCheckError extends Error {
  constructor(readonly step: DoctorStep) {
    super(step.detail);
  }
}

export async function checkGateway(config: AgentConfig, getAdapter: () => AgentAdapter, signal?: AbortSignal) {
  signal?.throwIfAborted();
  const steps: DoctorStep[] = [];
  const scheme = config.tls ? 'wss' : 'ws';
  const host = urlHost(config.host ?? '127.0.0.1');
  const detail = `Connecting to ${scheme}://${host}:${config.port}${config.basePath ?? ''}.`;
  steps.push({ name: `${config.transport ?? 'direct'}-transport`, ok: true, detail });
  const timeout = AbortSignal.timeout(config.connectTimeoutMs ?? 15_000);
  const healthSignal = signal ? AbortSignal.any([signal, timeout]) : timeout;
  let health: Record<string, unknown>;
  let waitingForProvider = false;
  try {
    health = await raceAbort(
      getAdapter().health(healthSignal, () => {
        waitingForProvider = true;
      }),
      healthSignal,
    );
    if (health.ok === false) throw new Error('The gateway reported unhealthy status.');
    steps.push({ name: 'gateway-health', ok: true, detail: 'Gateway connection verified.' });
  } catch (error) {
    const pending = waitingForProvider && timeout.aborted;
    const message = pending
      ? 'The configured provider is still starting.'
      : error instanceof Error
        ? error.message
        : String(error);
    const token = secret(config);
    const detail = redactText(token ? message.replaceAll(token, '[REDACTED]') : message).slice(0, 2_048);
    health = { ok: false, error: detail };
    steps.push({
      name: 'gateway-health',
      ok: false,
      detail,
      hint: pending ? 'Wait for provider discovery and retry.' : gatewayHint(detail),
      ...(error instanceof PaseoConnectionError || (timeout.aborted && !pending) ? { transportFailure: true } : {}),
    });
  }
  signal?.throwIfAborted();
  return { steps, health };
}
