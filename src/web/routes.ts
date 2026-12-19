import type { Context } from '@deepseek-ai/cordis';
import { PaseoAdapter } from '../adapters/paseo.js';
import { normalizeConfig, secret } from '../config.js';
import { GatewayCheckError, runDoctor } from '../doctor.js';
import type { AgentManager } from '../manager.js';
import type { McpServer } from '../mcp/server.js';
import type { SessionControllerLike } from '../mcp/session-service.js';
import { redact, redactTextSegments } from '../policy/redact.js';
import { updateStoredState } from '../store.js';
import type { AgentConfig, AgentJob } from '../types.js';
import { createUpdateCheck, VERSION } from '../version.js';

interface ConnectionHostFace {
  fetch?: {
    register?(route: {
      path: string;
      methods: readonly string[];
      requestBody: 'buffered';
      fetch: (request: Request) => Response | Promise<Response>;
    }): () => void;
  };
}

export const WEB_ROUTES = {
  activity: '/api/dsh-knot/activity',
  state: '/api/dsh-knot/state',
  doctor: '/api/dsh-knot/doctor',
  ask: '/api/dsh-knot/ask',
  job: '/api/dsh-knot/job',
  respond: '/api/dsh-knot/respond',
  cancel: '/api/dsh-knot/cancel',
  sessions: '/api/dsh-knot/sessions',
  sessionMessages: '/api/dsh-knot/session-messages',
  mcpShare: '/api/dsh-knot/mcp-share',
  agentSave: '/api/dsh-knot/agent-save',
  paseoProviders: '/api/dsh-knot/paseo-providers',
  agentDelete: '/api/dsh-knot/agent-delete',
} as const;

function sameGateway(existing: AgentConfig | undefined, candidate: AgentConfig): existing is AgentConfig {
  return (
    !!existing &&
    existing.kind === candidate.kind &&
    (existing.transport ?? 'direct') === candidate.transport &&
    existing.host === candidate.host &&
    existing.port === candidate.port &&
    Boolean(existing.tls) === Boolean(candidate.tls) &&
    existing.basePath === candidate.basePath
  );
}

function jsonReply(value: unknown, status = 200): Response {
  return Response.json(value, { status, headers: { 'cache-control': 'no-store' } });
}

function errorReply(message: string, status = 400): Response {
  return jsonReply({ ok: false, error: message }, status);
}

function jobPriority(job: AgentJob): number {
  if (job.queued) return 1;
  return job.status === 'queued' ||
    job.status === 'running' ||
    job.remoteStop === 'pending' ||
    job.remoteStop === 'unconfirmed'
    ? 2
    : 0;
}

function redactJob(manager: AgentManager, job: AgentJob): AgentJob {
  const { text, thought, timeline: originalTimeline, ...fields } = job;
  const result: AgentJob = { ...redact(fields), text: '' };
  const timeline = originalTimeline?.map((entry) => ({ ...entry }));
  const textEntries = timeline?.filter((entry) => entry.kind !== 'tool') ?? [];
  for (const [kind, fullText] of [
    ['text', text],
    ['thought', thought],
    ['commentary', undefined],
  ] as const) {
    const context = manager.getOutputRedactionContext(job.id, kind);
    if (kind !== 'commentary' && fullText !== undefined) {
      result[kind] = redactTextSegments([fullText], undefined, context)[0]!;
    }
    const entries = textEntries.filter((entry) => entry.kind === kind);
    const segments = entries.map((entry) => entry.text);
    const texts = redactTextSegments(segments, fullText, context);
    entries.forEach((entry, index) => {
      entry.text = texts[index]!;
    });
  }
  if (timeline) result.timeline = redact(timeline);
  return result;
}

function dashboardJobs(manager: AgentManager): AgentJob[] {
  const jobs = manager.listJobs({ currentOnly: true }).sort((a, b) => jobPriority(b) - jobPriority(a));
  return jobs.filter((job, index) => index < 50 || jobPriority(job));
}

function listDashboardJobs(manager: AgentManager): AgentJob[] {
  const jobs = dashboardJobs(manager);
  const recent = jobs.slice(0, 50).map((job) => redactJob(manager, job));
  const overflow = jobs.slice(50);
  for (const { thought: _thought, timeline: _timeline, tools: _tools, ...job } of overflow) {
    recent.push(redact({ ...job, text: '' }));
  }
  return recent;
}

async function parseBody(request: Request): Promise<Record<string, unknown>> {
  const raw = await request.text();
  if (!raw.trim()) return {};
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    throw new Error('Request body must be valid JSON');
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new Error('Request body must be a JSON object');
  }
  return parsed as Record<string, unknown>;
}

export function registerWebRoutes(
  ctx: Context,
  manager: AgentManager,
  mcp: McpServer | undefined,
  sessions: SessionControllerLike | (() => SessionControllerLike | undefined) | undefined,
): void {
  const resolveSessions = (): SessionControllerLike | undefined =>
    typeof sessions === 'function' ? sessions() : sessions;
  const agentRouteLocks = new Map<string, Promise<void>>();
  const withAgentRouteLock = async <T>(id: string, fn: () => Promise<T>): Promise<T> => {
    const prev = agentRouteLocks.get(id) ?? Promise.resolve();
    let release!: () => void;
    const next = new Promise<void>((resolve) => {
      release = resolve;
    });
    const chained = prev.then(() => next);
    agentRouteLocks.set(id, chained);
    await prev;
    try {
      return await fn();
    } finally {
      release();
      if (agentRouteLocks.get(id) === chained) agentRouteLocks.delete(id);
    }
  };

  const mountAll = (targetCtx: Context) => {
    const conn =
      typeof (targetCtx as unknown as { get?: (name: string) => unknown }).get === 'function'
        ? ((targetCtx as unknown as { get: (name: string) => unknown }).get('connection') as
            | ConnectionHostFace
            | undefined)
        : (targetCtx as unknown as { connection?: ConnectionHostFace }).connection;
    if (typeof conn?.fetch?.register !== 'function') return;

    const lifetime = new AbortController();
    const readUpdate = createUpdateCheck(lifetime.signal);
    targetCtx.effect(() => () => lifetime.abort());
    const register = (path: string, handler: (request: Request) => Promise<Response>) => {
      const dispose = conn.fetch!.register!({
        path,
        methods: ['POST'],
        requestBody: 'buffered',
        fetch: handler,
      });
      targetCtx.effect(() => dispose);
    };

    register(WEB_ROUTES.activity, async () => {
      const jobs = dashboardJobs(manager);
      return jsonReply({
        ok: true,
        value: jobs.map(({ id, status, pendingApproval, remoteStop }) => ({
          id,
          status,
          approval: status === 'running' && Boolean(pendingApproval),
          remoteStop,
        })),
      });
    });

    register(WEB_ROUTES.state, async (request) => {
      try {
        const localSessions: Array<{ sessionId: string; title?: string; cwd?: string; shared: boolean }> = [];
        const allowed = new Set(mcp?.listAllowed() ?? []);
        const currentSessions = resolveSessions();
        if (currentSessions) {
          try {
            const listed = await currentSessions.list({}, request.signal);
            for (const item of listed.items.slice(0, 100)) {
              const id = String(item.sessionId ?? '');
              if (!id) continue;
              localSessions.push(
                redact({
                  sessionId: id,
                  title: item.title ? String(item.title) : undefined,
                  cwd: item.cwd ? String(item.cwd) : undefined,
                  shared: allowed.has(id),
                }),
              );
            }
          } catch {
            /* session list failure should not break the control panel state */
          }
        }
        return jsonReply({
          ok: true,
          value: {
            version: VERSION,
            update: readUpdate(),
            agents: manager.list(),
            jobs: listDashboardJobs(manager),
            mcp: {
              enabled: Boolean(mcp?.address),
              address: mcp?.address ?? null,
              allowSessions: [...allowed],
              localSessions,
            },
          },
        });
      } catch (error) {
        return errorReply(error instanceof Error ? error.message : String(error), 500);
      }
    });

    register(WEB_ROUTES.doctor, async (request) => {
      try {
        const body = await parseBody(request);
        const agent = typeof body.agent === 'string' && body.agent.trim() ? body.agent.trim() : undefined;
        const result = await runDoctor(manager, agent, request.signal);
        return jsonReply({ ok: true, value: redact(result) });
      } catch (error) {
        return errorReply(error instanceof Error ? error.message : String(error), 400);
      }
    });

    const staleGateway = () => errorReply('The gateway configuration changed. Select the conversation again.', 409);

    register(WEB_ROUTES.ask, async (request) => {
      try {
        const body = await parseBody(request);
        const agentId = typeof body.agentId === 'string' ? body.agentId.trim() : '';
        const message = typeof body.message === 'string' ? body.message.trim() : '';
        const sessionId =
          typeof body.sessionId === 'string' && body.sessionId.trim() ? body.sessionId.trim() : undefined;
        if (!agentId) return errorReply('agentId is required', 400);
        if (!message) return errorReply('message is required', 400);
        if (typeof body.revision !== 'string') return errorReply('revision is required', 400);
        if (!manager.matchesRevision(agentId, body.revision)) return staleGateway();
        const clientMessageId = body.clientMessageId;
        if (
          clientMessageId !== undefined &&
          (typeof clientMessageId !== 'string' || !/^[A-Za-z0-9_-]{16,100}$/.test(clientMessageId))
        ) {
          return errorReply('Invalid clientMessageId', 400);
        }
        if (body.queue !== undefined && typeof body.queue !== 'boolean') {
          return errorReply('queue must be a boolean', 400);
        }
        const job = manager.start(agentId, message, sessionId, undefined, true, clientMessageId, body.queue === true);
        return jsonReply({ ok: true, value: redactJob(manager, job) });
      } catch (error) {
        return errorReply(error instanceof Error ? error.message : String(error), 400);
      }
    });

    register(WEB_ROUTES.job, async (request) => {
      try {
        const { agentId, revision, jobId } = await parseBody(request);
        if (typeof agentId !== 'string' || typeof revision !== 'string' || typeof jobId !== 'string' || !jobId) {
          return errorReply('agentId, revision, and jobId are required', 400);
        }
        if (!manager.matchesRevision(agentId, revision)) return staleGateway();
        const job = manager.getCurrentJob(agentId, jobId);
        return job
          ? jsonReply({ ok: true, value: redactJob(manager, job) })
          : errorReply('Job not found for this gateway', 404);
      } catch (error) {
        return errorReply(error instanceof Error ? error.message : String(error), 400);
      }
    });

    register(WEB_ROUTES.respond, async (request) => {
      try {
        const body = await parseBody(request);
        const jobId = typeof body.jobId === 'string' ? body.jobId : '';
        const requestId = typeof body.requestId === 'string' ? body.requestId : '';
        const choice = typeof body.choice === 'string' ? body.choice : '';
        if (!jobId || !requestId || !choice) return errorReply('jobId, requestId, and choice are required', 400);
        const job = await manager.respond(jobId, choice, request.signal, requestId);
        return jsonReply({ ok: true, value: redactJob(manager, job) });
      } catch (error) {
        return errorReply(error instanceof Error ? error.message : String(error), 400);
      }
    });

    register(WEB_ROUTES.cancel, async (request) => {
      try {
        const body = await parseBody(request);
        const jobId = typeof body.jobId === 'string' ? body.jobId : '';
        if (!jobId) return errorReply('jobId is required', 400);
        if (body.releaseUnconfirmed !== undefined && typeof body.releaseUnconfirmed !== 'boolean') {
          return errorReply('releaseUnconfirmed must be a boolean', 400);
        }
        if (body.queuedOnly !== undefined && typeof body.queuedOnly !== 'boolean') {
          return errorReply('queuedOnly must be a boolean', 400);
        }
        if (body.queuedOnly) {
          if (body.releaseUnconfirmed) return errorReply('Cannot remove and release a job in the same request', 400);
          const removed = manager.removeQueued(jobId, request.signal);
          return removed
            ? jsonReply({ ok: true, value: redactJob(manager, removed) })
            : errorReply('The message is no longer queued', 409);
        }
        const job = body.releaseUnconfirmed
          ? manager.releaseUnconfirmedStop(jobId, request.signal)
          : await manager.cancel(jobId, request.signal);
        return jsonReply({ ok: true, value: redactJob(manager, job) });
      } catch (error) {
        return errorReply(error instanceof Error ? error.message : String(error), 400);
      }
    });

    register(WEB_ROUTES.sessions, async (request) => {
      try {
        const body = await parseBody(request);
        const agentId = typeof body.agentId === 'string' ? body.agentId : '';
        if (!agentId) return errorReply('agentId is required', 400);
        if (typeof body.revision !== 'string') return errorReply('revision is required', 400);
        if (!manager.matchesRevision(agentId, body.revision)) return staleGateway();
        const timeoutMs = manager.getConfig(agentId)?.connectTimeoutMs ?? 15_000;
        const boundedSignal = AbortSignal.any([request.signal, AbortSignal.timeout(timeoutMs)]);
        const items = await manager.adapter(agentId).listSessions(boundedSignal);
        if (!manager.matchesRevision(agentId, body.revision)) return staleGateway();
        return jsonReply({ ok: true, value: { agentId, sessions: redact(items.slice(0, 100)) } });
      } catch (error) {
        return errorReply(error instanceof Error ? error.message : String(error), 400);
      }
    });

    register(WEB_ROUTES.sessionMessages, async (request) => {
      try {
        const { agentId, revision, sessionId } = await parseBody(request);
        if (
          typeof agentId !== 'string' ||
          typeof revision !== 'string' ||
          typeof sessionId !== 'string' ||
          !sessionId.trim() ||
          sessionId.length > 512
        ) {
          return errorReply('agentId, revision, and a valid sessionId are required', 400);
        }
        if (!manager.matchesRevision(agentId, revision)) return staleGateway();
        const adapter = manager.adapter(agentId);
        if (!adapter.getSessionMessages) return errorReply('This gateway does not provide message history', 501);
        const timeoutMs = manager.getConfig(agentId)?.connectTimeoutMs ?? 15_000;
        const signal = AbortSignal.any([request.signal, AbortSignal.timeout(timeoutMs)]);
        const messages = await adapter.getSessionMessages(sessionId, signal);
        if (!manager.matchesRevision(agentId, revision)) return staleGateway();
        return jsonReply({ ok: true, value: { messages: redact(messages) } });
      } catch (error) {
        return errorReply(redact(error instanceof Error ? error.message : String(error)), 400);
      }
    });

    register(WEB_ROUTES.mcpShare, async (request) => {
      try {
        if (!mcp?.address) return errorReply('MCP sharing is not enabled in plugin configuration', 400);
        const body = await parseBody(request);
        const sessionId = typeof body.sessionId === 'string' ? body.sessionId : '';
        const allow = Boolean(body.allow);
        if (!sessionId) return errorReply('sessionId is required', 400);
        mcp.setAllowed(sessionId, allow);
        const allowSessions = mcp.listAllowed();
        updateStoredState((state) => ({ ...state, allowSessions }));
        return jsonReply({ ok: true, value: { allowSessions } });
      } catch (error) {
        return errorReply(error instanceof Error ? error.message : String(error), 400);
      }
    });

    function savedPaseo(body: Record<string, unknown>) {
      if (body.sourceId === undefined) return;
      const source = typeof body.sourceId === 'string' ? manager.getConfig(body.sourceId) : undefined;
      if (
        source?.kind !== 'paseo' ||
        typeof body.sourceRevision !== 'string' ||
        !manager.matchesRevision(source.id, body.sourceRevision)
      )
        throw new Error('Refresh the saved Paseo connection and try again.');
      return source;
    }

    register(WEB_ROUTES.paseoProviders, async (request) => {
      let adapter: PaseoAdapter | undefined;
      try {
        const body = await parseBody(request);
        const cwd = typeof body.dshCwd === 'string' ? body.dshCwd.trim() || undefined : undefined;
        const existing = typeof body.id === 'string' ? manager.getConfig(body.id) : undefined;
        const candidate =
          savedPaseo(body) ??
          normalizeConfig({
            agents: [
              {
                id: 'paseo-catalog',
                kind: 'paseo',
                transport: body.transport === 'local' ? 'local' : 'direct',
                host:
                  typeof body.endpoint === 'string'
                    ? body.endpoint
                    : typeof body.host === 'string'
                      ? body.host
                      : undefined,
                port: body.port === undefined || body.port === '' ? undefined : Number(body.port),
                encryptedOverlay: body.encryptedOverlay === true,
                paseoProvider: 'catalog',
                dshCwd: cwd ?? '/',
              },
            ],
          }).agents[0]!;
        if (body.sourceId === undefined) {
          const suppliedToken = typeof body.token === 'string' ? body.token.trim() : '';
          if (body.clearToken === true) {
            candidate.token = '';
          } else if (suppliedToken || !sameGateway(existing, candidate)) {
            candidate.token = suppliedToken;
          } else {
            candidate.token = secret(existing) ?? '';
            candidate.encryptedOverlay = existing.encryptedOverlay;
          }
        }
        adapter = new PaseoAdapter(candidate.id, candidate);
        return jsonReply({ ok: true, value: { providers: await adapter.listProviders(request.signal, cwd) } });
      } catch (error) {
        return errorReply(error instanceof Error ? error.message : String(error));
      } finally {
        await adapter?.close();
      }
    });

    register(WEB_ROUTES.agentSave, async (request) => {
      try {
        const body = await parseBody(request);
        const id = typeof body.id === 'string' ? body.id.trim() : '';
        if (!id) return errorReply('id is required', 400);
        const encryptedOverlay = body.encryptedOverlay;
        if (encryptedOverlay !== undefined && typeof encryptedOverlay !== 'boolean') {
          return errorReply('encryptedOverlay must be a boolean', 400);
        }
        await withAgentRouteLock(id, async () => {
          const existing = manager.getConfig(id);
          if (body.create === true && existing) throw new Error('Agent ID already exists');
          const source = savedPaseo(body);
          if (source && (existing || body.kind !== 'paseo')) throw new Error('Select a new Paseo agent ID');
          const incomingToken = typeof body.token === 'string' ? body.token.trim() : '';
          const clearToken = body.clearToken === true;
          const kind = (body.kind ?? existing?.kind) as AgentConfig['kind'];
          const transport = (body.transport ?? existing?.transport ?? 'direct') as AgentConfig['transport'];
          const sameTransport = existing?.transport === transport;
          const endpointInput = typeof body.endpoint === 'string' ? body.endpoint.trim() : undefined;
          const hostInput =
            endpointInput ??
            (typeof body.host === 'string' ? body.host.trim() : sameTransport ? existing?.host : undefined);
          const resolvedPort =
            body.port !== undefined
              ? body.port === ''
                ? undefined
                : Number(body.port)
              : endpointInput === undefined && sameTransport
                ? existing?.port
                : undefined;
          const resolvedTls =
            typeof body.tls === 'boolean'
              ? body.tls
              : endpointInput === undefined && sameTransport
                ? existing?.tls
                : undefined;
          const resolvedBasePath =
            typeof body.basePath === 'string'
              ? body.basePath.trim() || undefined
              : endpointInput === undefined && sameTransport
                ? existing?.basePath
                : undefined;
          const candidate: AgentConfig = {
            ...existing,
            network: (body.network ?? existing?.network) as AgentConfig['network'],
            id,
            kind,
            transport,
            host: hostInput || undefined,
            port: resolvedPort,
            tls: resolvedTls,
            encryptedOverlay,
            basePath: resolvedBasePath,
            model: typeof body.model === 'string' ? body.model.trim() || undefined : existing?.model,
            dshCwd: typeof body.dshCwd === 'string' ? body.dshCwd.trim() || undefined : existing?.dshCwd,
            paseoProvider:
              kind === 'paseo'
                ? typeof body.paseoProvider === 'string'
                  ? body.paseoProvider.trim()
                  : existing?.paseoProvider
                : undefined,
          };
          if (
            typeof body.model !== 'string' &&
            (existing?.kind !== kind || existing?.paseoProvider !== candidate.paseoProvider)
          )
            delete candidate.model;
          for (const key of Object.keys(candidate) as Array<keyof AgentConfig>) {
            if (candidate[key] === undefined) delete candidate[key];
          }
          const normalized = normalizeConfig({
            agents: [
              source
                ? {
                    ...source,
                    id,
                    paseoProvider: candidate.paseoProvider,
                    dshCwd: candidate.dshCwd,
                    model: candidate.model,
                  }
                : candidate,
            ],
          }).agents[0]!;
          const unchanged = sameGateway(existing, normalized);
          if (unchanged && encryptedOverlay === undefined && existing.encryptedOverlay !== undefined) {
            normalized.encryptedOverlay = existing.encryptedOverlay;
          }
          if (!source && (clearToken || incomingToken || !unchanged)) {
            // An empty token prevents falling back to the previous or ambient gateway credential.
            normalized.token = clearToken ? '' : incomingToken;
            delete normalized.tokenEnv;
          }
          await manager.upsert(
            normalized,
            () => {
              if (source) savedPaseo(body);
              updateStoredState((state) => ({
                ...state,
                agents: [...state.agents.filter((item) => item.id !== id), normalized],
                deletedIds: state.deletedIds.filter((item) => item !== id),
              }));
            },
            body.verify === true ? request.signal : undefined,
          );
        });
        return jsonReply({ ok: true, value: { agents: manager.list() } });
      } catch (error) {
        if (error instanceof GatewayCheckError)
          return jsonReply({ ok: false, error: error.message, step: error.step }, 400);
        return errorReply(error instanceof Error ? error.message : String(error), 400);
      }
    });

    register(WEB_ROUTES.agentDelete, async (request) => {
      try {
        const body = await parseBody(request);
        const id = typeof body.id === 'string' ? body.id.trim() : '';
        if (!id) return errorReply('id is required', 400);
        await withAgentRouteLock(id, async () => {
          await manager.remove(id, () => {
            updateStoredState((state) => ({
              ...state,
              agents: state.agents.filter((item) => item.id !== id),
              deletedIds: [...new Set([...state.deletedIds, id])],
            }));
          });
        });
        return jsonReply({ ok: true, value: { agents: manager.list() } });
      } catch (error) {
        return errorReply(error instanceof Error ? error.message : String(error), 400);
      }
    });
  };

  if (
    typeof (ctx as unknown as { inject?: (deps: string[], cb: (subCtx: Context) => void) => void }).inject ===
    'function'
  ) {
    (ctx as unknown as { inject: (deps: string[], cb: (subCtx: Context) => void) => void }).inject(
      ['connection'],
      (connCtx) => mountAll(connCtx),
    );
  } else {
    mountAll(ctx);
  }
}
