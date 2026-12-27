import { homedir } from 'node:os';
import type { Context } from '@deepseek-ai/cordis';
import { PaseoAdapter, PaseoConnectionError } from '../adapters/paseo.js';
import { normalizeConfig, raceAbort, secret } from '../config.js';
import { GatewayCheckError, runDoctor } from '../doctor.js';
import { type AgentManager, sameEffectiveConfig } from '../manager.js';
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

function jobVersion(job: AgentJob): string {
  return [job.sequence, job.updatedAt, job.outputVersion, job.status, job.remoteStop, job.queued].join('/');
}

function listDashboardJobs(manager: AgentManager, options: Record<string, unknown>): AgentJob[] {
  const jobs = dashboardJobs(manager);
  return jobs.map((job) => {
    const version = jobVersion(job);
    const selected =
      job.sessionId &&
      job.agentId === options.agentId &&
      job.sessionId === options.session &&
      typeof options.revision === 'string' &&
      manager.matchesRevision(job.agentId, options.revision);
    if (selected && (options.known as Record<string, unknown> | undefined)?.[job.id] !== version)
      return { ...redactJob(manager, job), version };
    const { text: _text, thought: _thought, tools: _tools, timeline: _timeline, pendingApproval, ...summary } = job;
    const safe = redact(summary);
    return {
      ...safe,
      approval: Boolean(pendingApproval),
      pendingApproval: options.settings === true ? redact(pendingApproval) : undefined,
      prompt: safe.prompt?.slice(0, 120),
      error: safe.error?.slice(0, 240),
      text: '',
      summary: true,
      version,
    };
  });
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

  let pendingRevocation = false;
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
        const options = await parseBody(request);
        const localSessions: Array<{ sessionId: string; title?: string; cwd?: string; shared: boolean }> = [];
        const allowed = new Set(mcp?.listAllowed() ?? []);
        let listUnavailable = false;
        const currentSessions = mcp?.address && options.settings === true ? resolveSessions() : undefined;
        if (currentSessions) {
          try {
            const signal = AbortSignal.any([request.signal, AbortSignal.timeout(2000)]);
            const listed = await raceAbort(currentSessions.list({}, signal), signal);
            for (const item of listed.items) {
              const id = String(item.sessionId ?? '');
              if (!id || (localSessions.length >= 100 && !allowed.has(id))) continue;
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
            // Preserve the ability to revoke grants even if the host cannot list sessions.
            listUnavailable = true;
          }
        }
        if (options.settings === true) {
          const visible = new Set(localSessions.map((row) => row.sessionId));
          for (const sessionId of allowed) {
            if (!visible.has(sessionId)) localSessions.push({ sessionId, shared: true });
          }
          localSessions.sort((a, b) => Number(b.shared) - Number(a.shared));
        }
        return jsonReply({
          ok: true,
          value: {
            version: VERSION,
            localDirectory: homedir(),
            update: readUpdate(),
            agents: manager.list(),
            jobs: listDashboardJobs(manager, options),
            mcp: {
              enabled: Boolean(mcp?.address),
              address: mcp?.address ?? null,
              pendingRevocation,
              listUnavailable,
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

    const checkRevision = (body: Record<string, unknown>, id: string) => {
      if (
        (manager.getConfig(id) !== undefined || body.revision !== undefined) &&
        (typeof body.revision !== 'string' || !manager.matchesRevision(id, body.revision))
      )
        throw new Error('The gateway configuration changed. Reopen the editor.');
    };
    const guardActive = (body: Record<string, unknown>, id: string) => {
      const active = manager.listJobs({ currentOnly: true }).filter((job) => job.agentId === id && jobPriority(job));
      const confirmed = Array.isArray(body.confirmedJobIds) ? body.confirmedJobIds : [];
      if (active.some((job) => !confirmed.includes(job.id)))
        throw new Error('Active tasks would be interrupted. Confirm before replacing the connection.');
    };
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
        const { agentId, revision, jobId, known } = await parseBody(request);
        if (typeof agentId !== 'string' || typeof revision !== 'string' || typeof jobId !== 'string' || !jobId) {
          return errorReply('agentId, revision, and jobId are required', 400);
        }
        if (!manager.matchesRevision(agentId, revision)) return staleGateway();
        const job = manager.getCurrentJob(agentId, jobId);
        if (job && known === jobVersion(job)) return jsonReply({ ok: true, value: null });
        return job
          ? jsonReply({
              ok: true,
              value: { ...redactJob(manager, job), ...(known !== undefined ? { version: jobVersion(job) } : {}) },
            })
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

    async function readRemote<T>(
      adapter: ReturnType<AgentManager['adapter']>,
      request: Request,
      read: (signal: AbortSignal) => Promise<T>,
    ): Promise<T> {
      const timeout = AbortSignal.timeout(manager.getConfig(adapter.id)?.connectTimeoutMs ?? 15_000);
      const signal = AbortSignal.any([request.signal, timeout]);
      try {
        const result = await raceAbort(read(signal), signal);
        manager.recordConnection(adapter);
        return result;
      } catch (error) {
        if (!request.signal.aborted)
          manager.recordConnection(adapter, timeout.aborted ? new PaseoConnectionError('Gateway timed out') : error);
        throw error;
      }
    }

    register(WEB_ROUTES.sessions, async (request) => {
      try {
        const body = await parseBody(request);
        const agentId = typeof body.agentId === 'string' ? body.agentId : '';
        if (!agentId) return errorReply('agentId is required', 400);
        if (typeof body.revision !== 'string') return errorReply('revision is required', 400);
        if (!manager.matchesRevision(agentId, body.revision)) return staleGateway();
        const adapter = manager.adapter(agentId);
        const cursor = body.cursor;
        if (cursor !== undefined && (typeof cursor !== 'string' || cursor.length > 2048))
          return errorReply('Invalid session cursor');
        const page = await readRemote(adapter, request, async (signal) => {
          if (adapter.listSessionPage) return adapter.listSessionPage(cursor, signal);
          if (cursor !== undefined) throw new Error('This gateway does not support pagination');
          return { sessions: (await adapter.listSessions(signal)).slice(0, 100), next: undefined };
        });
        if (!manager.matchesRevision(agentId, body.revision)) return staleGateway();
        return jsonReply({ ok: true, value: { agentId, sessions: redact(page.sessions), next: page.next } });
      } catch (error) {
        return errorReply(error instanceof Error ? error.message : String(error), 400);
      }
    });

    register(WEB_ROUTES.sessionMessages, async (request) => {
      try {
        const { agentId, revision, sessionId, before } = await parseBody(request);
        if (before !== undefined && (typeof before !== 'string' || before.length > 2048))
          return errorReply('Invalid history cursor');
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
        const page = await readRemote(adapter, request, async (signal) =>
          adapter.getMessagePage
            ? adapter.getMessagePage(sessionId, before, signal)
            : { messages: await adapter.getSessionMessages!(sessionId, signal) },
        );
        if (!manager.matchesRevision(agentId, revision)) return staleGateway();
        const messages = page.messages.map((message) => ({ ...message }));
        for (const field of ['text', 'thought'] as const) {
          const parts = messages.filter((message) => message.role === 'assistant' && message[field]);
          const safe = redactTextSegments(parts.map((message) => message[field]!));
          parts.forEach((message, index) => {
            message[field] = safe[index]!;
          });
        }
        return jsonReply({ ok: true, value: { ...page, messages: redact(messages) } });
      } catch (error) {
        return errorReply(redact(error instanceof Error ? error.message : String(error)), 400);
      }
    });

    register(WEB_ROUTES.mcpShare, async (request) => {
      try {
        if (!mcp?.address) return errorReply('MCP sharing is not enabled in plugin configuration', 400);
        const body = await parseBody(request);
        if (body.retry === true && pendingRevocation) {
          const allowSessions = mcp.listAllowed();
          updateStoredState((state) => ({ ...state, allowSessions }));
          pendingRevocation = false;
          return jsonReply({ ok: true, value: { allowSessions } });
        }
        const sessionId = typeof body.sessionId === 'string' ? body.sessionId : '';
        const allow = body.allow;
        if (typeof allow !== 'boolean' || !sessionId.trim())
          return errorReply('sessionId and a boolean allow are required');
        // Revocations must stop watches immediately. Grants take effect only after the write succeeds.
        if (!allow && mcp.listAllowed().includes(sessionId)) {
          mcp.setAllowed(sessionId, false);
          pendingRevocation = true;
        }
        const allowed = new Set(mcp.listAllowed());
        if (allow) allowed.add(sessionId);
        const allowSessions = [...allowed];
        updateStoredState((state) => ({ ...state, allowSessions }));
        pendingRevocation = false;
        if (allow) mcp.setAllowed(sessionId, true);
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
        return jsonReply({
          ok: true,
          value: { providers: await adapter.listProviders(request.signal, cwd, { includePending: true }) },
        });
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
          checkRevision(body, id);
          const existing = manager.getConfig(id);
          if (body.create === true && existing) throw new Error('Agent ID already exists');
          const source = savedPaseo(body);
          if (source && (existing || (body.kind !== undefined && body.kind !== 'paseo')))
            throw new Error('Select a new Paseo agent ID');
          const incomingToken = typeof body.token === 'string' ? body.token.trim() : '';
          const clearToken = body.clearToken === true;
          if (body.kind !== undefined && body.kind !== 'paseo') throw new Error('Only Paseo connections are supported');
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
            kind: 'paseo',
            transport,
            host: hostInput || undefined,
            port: resolvedPort,
            tls: resolvedTls,
            encryptedOverlay,
            basePath: resolvedBasePath,
            model: typeof body.model === 'string' ? body.model.trim() || undefined : existing?.model,
            dshCwd: typeof body.dshCwd === 'string' ? body.dshCwd.trim() || undefined : existing?.dshCwd,
            paseoProvider: typeof body.paseoProvider === 'string' ? body.paseoProvider.trim() : existing?.paseoProvider,
          };
          if (typeof body.model !== 'string' && existing?.paseoProvider !== candidate.paseoProvider)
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
          const changes = [normalized];
          const peers = body.peers;
          if (peers !== undefined) {
            if (!existing || !Array.isArray(peers) || peers.length > 32 || typeof body.revision !== 'string')
              throw new Error('Invalid machine selection');
            for (const peer of peers) {
              const other = typeof peer?.id === 'string' ? manager.getConfig(peer.id) : undefined;
              if (!other || !sameGateway(other, existing) || typeof peer.revision !== 'string')
                throw new Error('Select assistants from the same machine');
              checkRevision(peer, other.id);
              // Keep the provider, model and workspace of each assistant. Never forward an old password to a new endpoint.
              const next = {
                ...normalized,
                id: other.id,
                paseoProvider: other.paseoProvider,
                dshCwd: other.dshCwd,
                model: other.model,
                connectTimeoutMs: other.connectTimeoutMs,
              };
              if (unchanged && !clearToken && !incomingToken) {
                next.token = other.token;
                next.tokenEnv = other.tokenEnv;
              }
              changes.push(normalizeConfig({ agents: [next] }).agents[0]!);
            }
          }
          await manager.upsertMany(
            changes,
            () => {
              if (source) savedPaseo(body);
              checkRevision(body, id);
              if (Array.isArray(peers)) for (const peer of peers) checkRevision(peer, peer.id);
              const ids = new Set(changes.map((item) => item.id));
              for (const item of changes) {
                const current = manager.getConfig(item.id);
                if (current && !sameEffectiveConfig(current, item)) guardActive(body, item.id);
              }
              updateStoredState((state) => ({
                ...state,
                agents: [...state.agents.filter((item) => !ids.has(item.id)), ...changes],
                deletedIds: state.deletedIds.filter((item) => !ids.has(item)),
              }));
            },
            body.verify === true || peers !== undefined ? request.signal : undefined,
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
          checkRevision(body, id);
          await manager.remove(id, () => {
            checkRevision(body, id);
            guardActive(body, id);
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
