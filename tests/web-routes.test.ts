import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Context } from '@deepseek-ai/cordis';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { PaseoAdapter } from '../src/adapters/paseo.js';
import { mergeTranscript } from '../src/client/chat.js';
import * as plugin from '../src/index.js';

import { apply, Config } from '../src/index.js';
import { AgentManager } from '../src/manager.js';
import { McpServer } from '../src/mcp/server.js';
import type { SessionControllerLike } from '../src/mcp/session-service.js';
import { loadStoredState } from '../src/store.js';
import type {
  AgentAdapter,
  AgentConfig,
  AgentEvent,
  AgentJob,
  AgentTimelineEntry,
  AgentToolActivity,
  AgentTranscriptMessage,
  SessionHistoryBaseline,
} from '../src/types.js';
import { NETWORKS } from '../src/types.js';
import { registerWebRoutes, WEB_ROUTES } from '../src/web/routes.js';

class StubAdapter implements AgentAdapter {
  responded?: string;
  cancelled = false;
  constructor(readonly id: string) {}
  async health() {
    return { ok: true };
  }
  async listSessions() {
    return [{ id: 'remote-1', title: 'Remote Task', updatedAt: '2026-11-20T00:00:00Z' }];
  }
  async getSessionMessages(sessionId: string): Promise<AgentTranscriptMessage[]> {
    return [{ id: 'message-1', role: 'assistant' as const, text: `${sessionId}: Bearer very-secret-value` }];
  }
  async *prompt(): AsyncIterable<AgentEvent> {
    yield { type: 'thought', text: 'Checking Bearer very-secret-value' };
    yield { type: 'approval', requestId: 'req-1', choices: ['approve', 'deny'], text: 'Run pytest?' };
    await new Promise((resolve) => setTimeout(resolve, 200));
    yield { type: 'final', text: 'done' };
  }
  async cancel() {
    this.cancelled = true;
  }
  async respond(_sessionId: string, _requestId: string, choice: string) {
    this.responded = choice;
  }
  async close() {}
}

const sessionsController: SessionControllerLike = {
  async list() {
    return { items: [{ sessionId: 'local-1', title: 'Local Session', cwd: '/work' }] };
  },
  async events() {
    return { records: [] };
  },
  async *follow() {},
};

let mcp: McpServer | undefined;
let stateDir: string;
beforeEach(() => {
  stateDir = mkdtempSync(join(tmpdir(), 'dsh-knot-web-'));
  vi.stubEnv('DSH_KNOT_STATE_DIR', stateDir);
});
afterEach(async () => {
  await mcp?.close();
  mcp = undefined;
  vi.unstubAllEnvs();
  rmSync(stateDir, { recursive: true, force: true });
});

describe('web UI host routes & schemastery Config', () => {
  it('exports a valid schemastery Config schema', () => {
    expect(Config).toBeDefined();
    const parsed = Config({});
    expect(parsed.agents).toEqual([]);
    expect(parsed.jobTimeoutMs).toBe(1_800_000);
    expect(parsed.mcp?.enabled).toBe(false);
    expect(
      Config({
        agents: [{ id: 'overlay', kind: 'paseo', paseoProvider: 'dsh', dshCwd: '/work', encryptedOverlay: true }],
      }).agents?.[0],
    ).toMatchObject({
      encryptedOverlay: true,
    });
  });

  it('keeps the loaded prefix as the live timeline moves and ignores stale pages', () => {
    const row = (id: string) => ({ id, role: 'assistant' as const, text: id });
    const tail = { messages: [row('b'), row('c')], before: 'b' };
    const loaded = mergeTranscript(tail, { messages: [row('a'), row('b')], before: 'a' }, 'b');
    const latest = mergeTranscript(loaded, { messages: [row('c'), row('d')], before: 'c' });
    expect(latest.messages.map((item) => item.id)).toEqual(['a', 'b', 'c', 'd']);
    expect(latest.before).toBe('a');
    const full = { messages: Array.from({ length: 2000 }, (_, i) => row(String(i))), before: '0' };
    const advanced = mergeTranscript(full, { messages: [row('1999'), row('2000')], before: '1999' });
    expect(advanced.messages).toHaveLength(2000);
    expect(advanced.messages[0]?.id).toBe('1');
    expect(advanced.messages.at(-1)?.id).toBe('2000');
    expect(
      mergeTranscript(
        { ...full, messages: full.messages.slice(1) },
        { messages: [row('a'), row('b')], before: 'a' },
        '0',
      ).messages,
    ).toHaveLength(2000);
    const reset = { messages: [row('other')], before: 'new' };
    expect(mergeTranscript(latest, reset)).toEqual(reset);
    expect(mergeTranscript(reset, tail, 'a')).toEqual(reset);
  });

  it('serves state, doctor, sessions, respond, cancel, and live mcp-share toggles', async () => {
    const config: AgentConfig = {
      id: 'hermes-local',
      kind: 'paseo',
      paseoProvider: 'dsh',
      dshCwd: '/work',
      transport: 'local',
      port: 8642,
    };
    const adapter = new StubAdapter('hermes-local');
    const manager = new AgentManager([config], 10_000, () => adapter);
    mcp = new McpServer({ port: 0, token: 'secret-tok', allowSessions: [] }, sessionsController);
    await mcp.start();

    const routes = new Map<string, (req: Request) => Promise<Response>>();
    const ctx = {
      connection: {
        fetch: {
          register(route: { path: string; fetch: (req: Request) => Promise<Response> }) {
            routes.set(route.path, route.fetch);
            return () => routes.delete(route.path);
          },
        },
      },
      effect() {},
    } as any;

    registerWebRoutes(ctx, manager, mcp, sessionsController);
    expect([...routes.keys()].sort()).toEqual(Object.values(WEB_ROUTES).sort());

    const post = async (path: string, body: Record<string, unknown> = {}) => {
      const handler = routes.get(path)!;
      const res = await handler(
        new Request(`http://localhost${path}`, {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify(body),
        }),
      );
      return (await res.json()) as any;
    };

    const editing = (id: string) => ({ id, revision: manager.list().find((agent) => agent.id === id)!.revision });
    const initial = await post(WEB_ROUTES.state, { settings: true });
    expect(initial.ok).toBe(true);
    expect(initial.value.agents).toHaveLength(1);
    expect(initial.value.agents[0].supportsSessionMessages).toBe(true);
    expect(initial.value.agents[0].connection.status).toBe('unverified');
    expect(initial.value.mcp.enabled).toBe(true);
    expect(initial.value.mcp.localSessions[0].shared).toBe(false);
    expect(JSON.stringify(initial)).not.toContain('secret-tok');

    expect((await post(WEB_ROUTES.agentSave, { id: config.id, model: 'stale' })).ok).toBe(false);
    expect((await post(WEB_ROUTES.agentDelete, { id: config.id })).ok).toBe(false);
    const olderStop = {
      id: 'unconfirmed-stop',
      agentId: config.id,
      sessionId: 'remote-1',
      status: 'cancelled' as const,
      remoteStop: 'unconfirmed' as const,
      createdAt: 1,
      updatedAt: 1,
      text: '',
    };
    const jobList = vi.spyOn(manager, 'listJobs').mockReturnValue([
      ...Array.from({ length: 50 }, (_, index) => ({
        id: `recent-${index}`,
        agentId: config.id,
        status: 'completed' as const,
        createdAt: 2,
        updatedAt: 2,
        text: 'finished'.repeat(2500),
      })),
      olderStop,
      { ...olderStop, id: 'released-stop', remoteStop: 'unconfirmed-released' },
    ]);
    try {
      const state = await post(WEB_ROUTES.state);
      const list = vi.spyOn(sessionsController, 'list');
      const summary = await post(WEB_ROUTES.state, { settings: false });
      expect(summary.value.jobs).toHaveLength(50);
      expect(JSON.stringify(summary).length).toBeLessThan(20000);
      expect(JSON.stringify(summary)).not.toContain('finished');
      expect(list).not.toHaveBeenCalled();
      list.mockRestore();
      const activity = await post(WEB_ROUTES.activity);
      expect(activity.value).toContainEqual({ id: 'recent-0', status: 'completed', approval: false });
      expect(JSON.stringify(activity)).not.toContain('finished');
      expect(JSON.stringify(activity)).not.toContain('remote-1');
      expect(state.value.jobs).toHaveLength(50);
      expect(state.value.jobs[0]).toMatchObject(olderStop);
      expect(state.value.jobs).not.toContainEqual(expect.objectContaining({ id: 'released-stop' }));
    } finally {
      jobList.mockRestore();
    }

    const approval = vi.spyOn(manager, 'listJobs').mockReturnValue([
      {
        ...olderStop,
        remoteStop: undefined,
        status: 'running',
        pendingApproval: { requestId: 'approval', choices: ['deny'], text: 'a'.repeat(80000) },
      },
    ]);
    try {
      const brief = await post(WEB_ROUTES.state);
      expect(brief.value.jobs[0].approval).toBe(true);
      expect(JSON.stringify(brief).length).toBeLessThan(5000);
      const settings = await post(WEB_ROUTES.state, { settings: true });
      expect(settings.value.jobs[0].pendingApproval.requestId).toBe('approval');
    } finally {
      approval.mockRestore();
    }
    const queuedJobs: AgentJob[] = Array.from({ length: 60 }, (_, index) => ({
      id: `queued-${index}`,
      agentId: config.id,
      sessionId: `session-${Math.floor(index / 20)}`,
      status: 'queued',
      queued: true,
      createdAt: 2,
      updatedAt: 2,
      prompt: `Queued message ${index}`,
      text: '',
    }));
    const overflowingList = vi.spyOn(manager, 'listJobs').mockReturnValue([...queuedJobs, olderStop]);
    try {
      const state = await post(WEB_ROUTES.state);
      expect(state.value.jobs).toMatchObject([olderStop, ...queuedJobs]);
    } finally {
      overflowingList.mockRestore();
    }

    const toggled = await post(WEB_ROUTES.mcpShare, { sessionId: 'local-1', allow: true });
    expect(toggled.ok).toBe(true);
    expect(toggled.value.allowSessions).toEqual(['local-1']);

    const revision = initial.value.agents[0].revision;
    const remoteSessions = await post(WEB_ROUTES.sessions, { agentId: 'hermes-local', revision });
    expect(remoteSessions.ok).toBe(true);
    expect(remoteSessions.value.sessions[0].id).toBe('remote-1');
    const transcript = await post(WEB_ROUTES.sessionMessages, {
      agentId: 'hermes-local',
      revision,
      sessionId: 'remote-1',
    });
    expect(transcript).toEqual({
      ok: true,
      value: { messages: [{ id: 'message-1', role: 'assistant', text: 'remote-1: [REDACTED]' }] },
    });

    const doc = await post(WEB_ROUTES.doctor, { agent: 'hermes-local' });
    expect(doc.ok).toBe(true);
    expect(doc.value.agents[0].steps.every((s: any) => s.ok)).toBe(true);

    const afterDoc = await post(WEB_ROUTES.state);
    expect(afterDoc.value.agents[0].connection.status).toBe('connected');

    const submission = {
      agentId: 'hermes-local',
      revision,
      message: 'hello from panel',
      sessionId: 'remote-1',
      clientMessageId: 'submission-id-0001',
    };
    const [asked, replay] = await Promise.all([post(WEB_ROUTES.ask, submission), post(WEB_ROUTES.ask, submission)]);
    expect(asked.ok).toBe(true);
    expect(asked.value.prompt).toBe('hello from panel');
    expect(asked.value.sessionId).toBe('remote-1');
    expect(replay.value.id).toBe(asked.value.id);
    expect(manager.listJobs()).toHaveLength(1);
    expect(await post(WEB_ROUTES.ask, { ...submission, message: 'changed retry' })).toMatchObject({
      ok: false,
      error: expect.stringMatching(/different conversation or gateway/),
    });
    expect(await post(WEB_ROUTES.job, { agentId: 'hermes-local', revision, jobId: asked.value.id })).toMatchObject({
      ok: true,
      value: { id: asked.value.id, sessionId: 'remote-1', thought: 'Checking [REDACTED]', text: '' },
    });
    const duplicate = await post(WEB_ROUTES.ask, {
      agentId: 'hermes-local',
      revision,
      message: 'overlapping turn',
      sessionId: 'remote-1',
    });
    expect(duplicate).toMatchObject({ ok: false, error: expect.stringMatching(/active or cancelling job/) });
    expect(
      await post(WEB_ROUTES.ask, {
        agentId: 'hermes-local',
        revision,
        message: 'bad queue flag',
        sessionId: 'remote-1',
        queue: 'yes',
      }),
    ).toMatchObject({ ok: false, error: 'queue must be a boolean' });
    const queued = await post(WEB_ROUTES.ask, {
      agentId: 'hermes-local',
      revision,
      message: 'queued turn',
      sessionId: 'remote-1',
      queue: true,
    });
    expect(queued).toMatchObject({ ok: true, value: { status: 'queued', queued: true, prompt: 'queued turn' } });
    const runningSave = await post(WEB_ROUTES.agentSave, { id: config.id, revision, model: 'different' });
    expect(runningSave).toMatchObject({ ok: false, error: expect.stringMatching(/interrupt/) });
    expect(manager.get(queued.value.id).queued).toBe(true);
    const detail = await post(WEB_ROUTES.job, { agentId: config.id, revision, jobId: asked.value.id, known: '' });
    expect(detail.value.version).toBeTruthy();
    expect(
      (await post(WEB_ROUTES.job, { agentId: config.id, revision, jobId: asked.value.id, known: detail.value.version }))
        .value,
    ).toBeNull();
    const staleRemoval = await post(WEB_ROUTES.cancel, { jobId: asked.value.id, queuedOnly: true });
    expect(staleRemoval).toEqual({ ok: false, error: 'The message is no longer queued' });
    expect(manager.get(queued.value.id).queued).toBe(true);
    const removedQueued = await post(WEB_ROUTES.cancel, { jobId: queued.value.id, queuedOnly: true });
    expect(removedQueued).toMatchObject({ ok: true, value: { status: 'cancelled' } });
    expect(removedQueued.value.queued).toBeUndefined();
    expect(adapter.cancelled).toBe(false);
    expect(() => manager.start('hermes-local', 'overlapping tool turn', 'remote-1')).toThrow(
      /active or cancelling job/,
    );
    await post(WEB_ROUTES.cancel, { jobId: asked.value.id });

    const job = manager.start('hermes-local', 'test', undefined);
    await new Promise((resolve) => setTimeout(resolve, 15));
    const stale = await post(WEB_ROUTES.respond, { jobId: job.id, requestId: 'stale-req', choice: 'approve' });
    expect(stale.ok).toBe(false);
    expect(stale.error).toMatch(/no longer pending/);

    const responded = await post(WEB_ROUTES.respond, { jobId: job.id, requestId: 'req-1', choice: 'approve' });
    expect(responded.ok).toBe(true);
    expect(adapter.responded).toBe('approve');

    const cancelled = await post(WEB_ROUTES.cancel, { jobId: job.id });
    expect(cancelled.ok).toBe(true);
    expect(cancelled.value.status).toBe('cancelled');

    const toggledPersisted = await post(WEB_ROUTES.mcpShare, { sessionId: 'local-1', allow: true });
    expect(toggledPersisted.ok).toBe(true);
    expect(loadStoredState().allowSessions).toEqual(['local-1']);

    const saved = await post(WEB_ROUTES.agentSave, {
      id: 'hermes-second',
      kind: 'paseo',
      paseoProvider: 'dsh',
      dshCwd: '/work',
      transport: 'direct',
      host: '100.64.0.2',
      tls: true,
      token: 'per-agent-secret-token',
    });
    expect(saved.ok).toBe(true);
    expect(saved.value.agents.map((a: any) => [a.id, a.hasToken, a.tls])).toContainEqual(['hermes-second', true, true]);
    expect(JSON.stringify(saved)).not.toContain('per-agent-secret-token');

    // Editing without changing token or advanced fields preserves both
    const edited = await post(WEB_ROUTES.agentSave, {
      ...editing('hermes-second'),
      kind: 'paseo',
      paseoProvider: 'dsh',
      dshCwd: '/work',
      transport: 'direct',
      model: 'deepseek-chat',
    });
    expect(edited.ok).toBe(true);
    expect(manager.getConfig('hermes-second')?.token).toBe('per-agent-secret-token');
    expect(manager.getConfig('hermes-second')?.tls).toBe(true);
    expect(manager.getConfig('hermes-second')?.dshCwd).toBe('/work');

    const providers = vi
      .spyOn(PaseoAdapter.prototype, 'listProviders')
      .mockResolvedValue([{ id: 'hermes', label: 'Hermes' }]);
    try {
      const catalog = await post(WEB_ROUTES.paseoProviders, {
        endpoint: 'wss://paseo.example/ws',
        token: 'daemon-password',
      });
      expect(catalog).toEqual({ ok: true, value: { providers: [{ id: 'hermes', label: 'Hermes' }] } });
      const paseo = await post(WEB_ROUTES.agentSave, {
        id: 'paseo-agent',
        kind: 'paseo',
        endpoint: 'wss://paseo.example/ws',
        network: 'headscale',
        paseoProvider: 'hermes',
        dshCwd: '/work',
        token: 'daemon-password',
      });
      expect(paseo.value.agents.find((entry: { id: string }) => entry.id === 'paseo-agent')).toMatchObject({
        kind: 'paseo',
        paseoProvider: 'hermes',
        dshCwd: '/work',
        hasToken: true,
      });
      expect(JSON.stringify(paseo)).not.toContain('daemon-password');
      await post(WEB_ROUTES.paseoProviders, {
        id: 'paseo-agent',
        endpoint: 'wss://paseo.example/ws',
        encryptedOverlay: true,
      });
      expect(providers.mock.contexts.at(-1)).toEqual(
        expect.objectContaining({
          config: expect.objectContaining({ token: 'daemon-password', encryptedOverlay: undefined }),
        }),
      );
      await post(WEB_ROUTES.paseoProviders, {
        id: 'paseo-agent',
        transport: 'local',
        endpoint: 'wss://paseo.example/ws',
      });
      expect(providers.mock.contexts.at(-1)).toMatchObject({ config: { token: '' } });
      const source = {
        sourceId: 'paseo-agent',
        sourceRevision: manager.list().find((a) => a.id === 'paseo-agent')!.revision,
      };
      const sibling = {
        ...source,
        kind: 'paseo',
        id: 'second-provider',
        paseoProvider: 'codex',
        dshCwd: '/work',
        verify: true,
        create: true,
      };
      expect((await post(WEB_ROUTES.agentSave, { ...sibling, sourceRevision: 'stale' })).ok).toBe(false);
      expect((await post(WEB_ROUTES.paseoProviders, { ...source, endpoint: 'wss://other.example' })).ok).toBe(true);
      expect(providers.mock.contexts.at(-1)).toMatchObject({ config: { host: 'paseo.example' } });
      const added = await post(WEB_ROUTES.agentSave, { ...sibling, endpoint: 'wss://other.example' });
      expect(added.ok).toBe(true);
      expect(JSON.stringify(added)).not.toContain('daemon-password');
      expect(manager.getConfig(sibling.id)).toMatchObject({
        host: 'paseo.example',
        network: 'headscale',
        token: 'daemon-password',
        paseoProvider: 'codex',
      });
      expect(manager.list().find((a) => a.id === sibling.id)?.connection.status).toBe('connected');
      expect((await post(WEB_ROUTES.agentSave, sibling)).ok).toBe(false);
      await post(WEB_ROUTES.agentSave, { ...editing(sibling.id), model: 'codex-only' });
      await post(WEB_ROUTES.agentSave, { ...editing(sibling.id), paseoProvider: 'codex' });
      expect(manager.getConfig(sibling.id)?.model).toBe('codex-only');
      await post(WEB_ROUTES.agentSave, { ...editing(sibling.id), paseoProvider: 'hermes' });
      expect(manager.getConfig(sibling.id)?.model).toBeUndefined();
      const previous = manager.getConfig(sibling.id);
      const health = vi.spyOn(adapter, 'health').mockRejectedValueOnce(new Error('rejected daemon-password'));
      const failed = await post(WEB_ROUTES.agentSave, { ...editing(sibling.id), verify: true, dshCwd: '/bad' });
      health.mockRestore();
      expect(failed.ok).toBe(false);
      expect(failed.step).toMatchObject({ name: 'gateway-health', ok: false, hint: expect.any(String) });
      expect(JSON.stringify(failed)).not.toContain('daemon-password');
      expect(manager.getConfig(sibling.id)).toBe(previous);
      const group = {
        id: source.sourceId,
        revision: source.sourceRevision,
        token: 'new-password',
        peers: [{ id: sibling.id, revision: manager.list().find((a) => a.id === sibling.id)!.revision }],
      };
      const check = vi
        .spyOn(adapter, 'health')
        .mockResolvedValueOnce({ ok: true })
        .mockRejectedValueOnce(new Error('Unavailable'));
      expect((await post(WEB_ROUTES.agentSave, group)).ok).toBe(false);
      check.mockRestore();
      for (const id of [source.sourceId, sibling.id]) {
        expect(manager.getConfig(id)?.token).toBe('daemon-password');
        expect(loadStoredState().agents.find((a) => a.id === id)?.token).toBe('daemon-password');
      }
      const updated = await post(WEB_ROUTES.agentSave, group);
      expect(updated.ok).toBe(true);
      expect(JSON.stringify(updated)).not.toContain('new-password');
      for (const id of [source.sourceId, sibling.id]) {
        expect(manager.getConfig(id)?.token).toBe('new-password');
        expect(loadStoredState().agents.find((a) => a.id === id)?.token).toBe('new-password');
      }
      expect((await post(WEB_ROUTES.agentSave, group)).ok).toBe(false);
      await post(WEB_ROUTES.agentDelete, editing(sibling.id));
    } finally {
      providers.mockRestore();
    }

    const overlayId = 'hermes-overlay';
    const overlaySaved = await post(WEB_ROUTES.agentSave, {
      id: overlayId,
      kind: 'paseo',
      paseoProvider: 'dsh',
      dshCwd: '/work',
      endpoint: 'http://100.64.0.3:8642',
      token: 'overlay-gateway-token',
      encryptedOverlay: true,
    });
    expect(overlaySaved.value.agents.find((a: { id: string }) => a.id === overlayId)).toMatchObject({
      hasToken: true,
      encryptedOverlay: true,
    });
    expect(loadStoredState().agents.find((a) => a.id === overlayId)?.encryptedOverlay).toBe(true);
    expect((await post(WEB_ROUTES.agentSave, { ...editing(overlayId), model: 'deepseek-chat' })).ok).toBe(true);
    expect(manager.getConfig(overlayId)?.encryptedOverlay).toBe(true);
    expect((await post(WEB_ROUTES.agentSave, { ...editing(overlayId), encryptedOverlay: 'true' })).ok).toBe(false);
    expect((await post(WEB_ROUTES.agentSave, { ...editing(overlayId), encryptedOverlay: false })).ok).toBe(true);
    expect(manager.getConfig(overlayId)).toMatchObject({ encryptedOverlay: false, token: 'overlay-gateway-token' });
    expect((await post(WEB_ROUTES.agentSave, { ...editing(overlayId), encryptedOverlay: true })).ok).toBe(true);
    expect(manager.getConfig(overlayId)).toMatchObject({ encryptedOverlay: true, token: 'overlay-gateway-token' });
    const changedOverlay = await post(WEB_ROUTES.agentSave, {
      ...editing(overlayId),
      endpoint: 'http://192.0.2.5:8642',
      token: 'new-gateway-token',
    });
    expect(changedOverlay.ok).toBe(true);
    expect(manager.getConfig(overlayId)?.encryptedOverlay).toBeUndefined();
    expect(loadStoredState().agents.find((a) => a.id === overlayId)).toMatchObject({
      host: '192.0.2.5',
      token: 'new-gateway-token',
    });

    vi.stubEnv('DSH_KNOT_PASEO_PASSWORD', 'ambient-secret');
    // Switching gateways clears the saved token and suppresses the ambient fallback.
    const cleared = await post(WEB_ROUTES.agentSave, {
      ...editing('hermes-second'),
      kind: 'paseo',
      paseoProvider: 'dsh',
      dshCwd: '/work',
      transport: 'local',
    });
    expect(cleared.ok).toBe(true);
    expect(cleared.value.agents.find((agent: { id: string }) => agent.id === 'hermes-second')?.hasToken).toBe(false);
    expect(manager.getConfig('hermes-second')?.host).toBe('127.0.0.1');
    expect(manager.getConfig('hermes-second')?.tls).toBeUndefined();

    // Deleting an agent records a tombstone in deletedIds and aborts in-flight jobs
    const activeJob = manager.start('hermes-local', 'in-flight', undefined);
    expect((await post(WEB_ROUTES.agentDelete, editing('hermes-local'))).ok).toBe(false);
    const stop = { ...editing('hermes-local'), confirmedJobIds: [activeJob.id] };
    const late = manager.start('hermes-local', 'started during save', undefined);
    expect((await post(WEB_ROUTES.agentDelete, stop)).ok).toBe(false);
    expect(manager.get(late.id).status).toBe('running');
    const deleted = await post(WEB_ROUTES.agentDelete, { ...stop, confirmedJobIds: [activeJob.id, late.id] });
    expect(deleted.ok).toBe(true);
    expect(deleted.value.agents.map((a: any) => a.id)).not.toContain('hermes-local');
    expect(manager.get(activeJob.id).status).toBe('cancelled');
    expect(loadStoredState().deletedIds).toContain('hermes-local');

    // Concurrent saves preserve both agents without clobbering each other
    const [s1, s2] = await Promise.all([
      post(WEB_ROUTES.agentSave, {
        id: 'concurrent-a',
        kind: 'paseo',
        paseoProvider: 'dsh',
        dshCwd: '/work',
        transport: 'local',
      }),
      post(WEB_ROUTES.agentSave, {
        id: 'concurrent-b',
        kind: 'paseo',
        paseoProvider: 'dsh',
        dshCwd: '/work',
        transport: 'local',
      }),
    ]);
    expect(s1.ok).toBe(true);
    expect(s2.ok).toBe(true);
    const savedIds = loadStoredState().agents.map((a) => a.id);
    expect(savedIds).toContain('concurrent-a');
    expect(savedIds).toContain('concurrent-b');

    // An endpoint URL owns the port, including when switching from an older HTTP endpoint.
    const oldEndpoint = await post(WEB_ROUTES.agentSave, {
      id: 'aws-tailscale',
      kind: 'paseo',
      paseoProvider: 'dsh',
      dshCwd: '/work',
      endpoint: 'http://aws-box.tail1234.ts.net:8642/legacy',
    });
    expect(oldEndpoint.ok).toBe(true);
    const tsSaved = await post(WEB_ROUTES.agentSave, {
      ...editing('aws-tailscale'),
      kind: 'paseo',
      paseoProvider: 'dsh',
      dshCwd: '/work',
      transport: 'direct',
      endpoint: 'https://aws-box.tail1234.ts.net/hermes',
      port: 8642,
      token: 'ts-secret',
    });
    expect(tsSaved.ok).toBe(true);
    expect(manager.getConfig('aws-tailscale')).toMatchObject({
      host: 'aws-box.tail1234.ts.net',
      port: 443,
      tls: true,
      basePath: '/hermes',
    });

    const openclaw = await post(WEB_ROUTES.agentSave, {
      id: 'openclaw',
      kind: 'paseo',
      paseoProvider: 'dsh',
      dshCwd: '/work',
      endpoint: 'https://claw.tailnet.ts.net',
      token: 'claw-test-secret',
    });
    expect(openclaw.ok).toBe(true);
    const oldRevision = openclaw.value.agents.find((agent: { id: string }) => agent.id === 'openclaw').revision;
    const slash = await post(WEB_ROUTES.agentSave, {
      ...editing('openclaw'),
      endpoint: 'https://claw.tailnet.ts.net/ws',
    });
    expect(slash.ok).toBe(true);
    expect(manager.getConfig('openclaw')?.token).toBe('claw-test-secret');
    expect(manager.list().find((a) => a.id === 'openclaw')?.revision).toBe(oldRevision);
    await post(WEB_ROUTES.agentSave, { id: 'openclaw', revision: oldRevision, model: 'replacement' });
    expect((await post(WEB_ROUTES.agentSave, { id: 'openclaw', revision: oldRevision, model: 'stale' })).ok).toBe(
      false,
    );
    const staleSession = { agentId: 'openclaw', revision: oldRevision, sessionId: 'agent:main:main' };
    const [staleAsk, staleHistory, staleMessages] = await Promise.all([
      post(WEB_ROUTES.ask, { ...staleSession, message: 'stale turn' }),
      post(WEB_ROUTES.sessions, staleSession),
      post(WEB_ROUTES.sessionMessages, staleSession),
    ]);
    expect(staleAsk).toMatchObject({ ok: false, error: expect.stringMatching(/gateway configuration changed/) });
    expect(staleHistory).toMatchObject({ ok: false, error: expect.stringMatching(/gateway configuration changed/) });
    expect(staleMessages).toMatchObject({ ok: false, error: expect.stringMatching(/gateway configuration changed/) });

    // Deleted static agent stays deleted when plugin reloads
    const registeredTools: string[] = [];
    const effects: Array<() => Promise<void>> = [];
    await apply(
      {
        tools: { register: (t: { name: string }) => registeredTools.push(t.name) },
        effect: (fn: () => () => Promise<void>) => effects.push(fn()),
      } as any,
      { agents: [config] },
    );
    for (const cleanup of effects) await cleanup();

    const sessionList = vi
      .spyOn(sessionsController, 'list')
      .mockResolvedValueOnce({ items: Array.from({ length: 100 }, (_, i) => ({ sessionId: `other-${i}` })) })
      .mockRejectedValueOnce(new Error('list unavailable'));
    for (let i = 0; i < 2; i++) {
      const sharing = await post(WEB_ROUTES.state, { settings: true });
      expect(sharing.value.mcp.listUnavailable).toBe(i === 1);
      expect(sharing.value.mcp.localSessions[0]).toMatchObject({ sessionId: 'local-1', shared: true });
    }
    sessionList.mockImplementationOnce(() => new Promise(() => {}));
    const deadline = AbortSignal.timeout(15);
    const timeout = vi.spyOn(AbortSignal, 'timeout').mockReturnValueOnce(deadline);
    try {
      const result = await post(WEB_ROUTES.state, { settings: true });
      expect(result.value.mcp.listUnavailable).toBe(true);
      expect(result.value.mcp.localSessions[0]).toMatchObject({ sessionId: 'local-1', shared: true });
    } finally {
      timeout.mockRestore();
      sessionList.mockRestore();
    }
    const diskBlocked = join(stateDir, 'agents.json');
    vi.stubEnv('DSH_KNOT_STATE_DIR', diskBlocked);
    expect((await post(WEB_ROUTES.mcpShare, { sessionId: 'bad', allow: 'false' })).ok).toBe(false);
    expect((await post(WEB_ROUTES.mcpShare, { sessionId: 'bad', allow: true })).ok).toBe(false);
    expect(mcp.listAllowed()).not.toContain('bad');
    expect((await post(WEB_ROUTES.mcpShare, { sessionId: 'local-1', allow: false })).ok).toBe(false);
    expect(mcp.listAllowed()).not.toContain('local-1');
    expect((await post(WEB_ROUTES.state)).value.mcp.pendingRevocation).toBe(true);
    const failedSave = await post(WEB_ROUTES.agentSave, {
      ...editing('aws-tailscale'),
      endpoint: 'https://replacement.tailnet.ts.net',
    });
    const failedDelete = await post(WEB_ROUTES.agentDelete, editing('aws-tailscale'));
    expect(failedSave.ok).toBe(false);
    expect(failedDelete.ok).toBe(false);
    expect(manager.getConfig('aws-tailscale')?.host).toBe('aws-box.tail1234.ts.net');
    vi.stubEnv('DSH_KNOT_STATE_DIR', stateDir);

    expect((await post(WEB_ROUTES.mcpShare, { retry: true })).ok).toBe(true);
    expect(loadStoredState().allowSessions).not.toContain('local-1');

    // Corrupted agents.json throws instead of silently wiping state
    writeFileSync(join(stateDir, 'agents.json'), '{broken-json', 'utf8');
    expect(() => loadStoredState()).toThrow();

    await manager.close();
  });

  it.each(['tool break', 'entry cap', 'text cap', 'PEM', 'JWT'])('redacts credentials after %s', async (scene) => {
    const marker = 'syntheticmarker0123456';
    const prefixEvicted = scene === 'entry cap' || scene === 'JWT';
    class SplitOutputAdapter extends StubAdapter {
      override async *prompt(): AsyncIterable<AgentEvent> {
        if (scene === 'PEM') {
          yield {
            type: 'text',
            interim: true,
            text: `Before -----BEGIN RSA PRIVATE KEY-----\n${'x'.repeat(2_005_000)}`,
          };
          yield { type: 'thought', text: 'Checking' };
          yield { type: 'text', interim: true, text: `${marker}\n-----END RSA PRIVATE KEY-----\nAfter.` };
          return;
        }
        if (scene === 'text cap') {
          yield { type: 'text', interim: true, text: `Before Basic ${'a'.repeat(2_005_000)}` };
          yield { type: 'thought', text: 'Checking' };
          yield { type: 'text', interim: true, text: `${marker} after.` };
          return;
        }
        if (prefixEvicted) {
          yield {
            type: 'text',
            interim: true,
            text: scene === 'JWT' ? 'eyJabcdefgh.sk-abcdefghijkl' : 'Before Bearer ',
          };
          yield { type: 'thought', text: 'Checking' };
          yield { type: 'text', interim: true, text: `${scene === 'JWT' ? '.' : ''}${marker} after.` };
          for (let i = 0; i < 59; i++) {
            yield { type: 'thought', text: '.' };
            yield { type: 'text', text: '.' };
          }
          return;
        }
        yield { type: 'text', text: 'Before Bearer ' };
        yield { type: 'tool', phase: 'start', requestId: 'tool-1', name: 'read' };
        yield { type: 'text', text: `${marker} after.` };
      }
    }
    const config: AgentConfig = {
      id: 'split-output',
      kind: 'paseo',
      paseoProvider: 'dsh',
      dshCwd: '/work',
      transport: 'local',
    };
    const manager = new AgentManager([config], 10_000, () => new SplitOutputAdapter(config.id));
    const routes = new Map<string, (req: Request) => Promise<Response>>();
    const ctx = {
      connection: {
        fetch: {
          register(route: { path: string; fetch: (req: Request) => Promise<Response> }) {
            routes.set(route.path, route.fetch);
            return () => routes.delete(route.path);
          },
        },
      },
      effect() {},
    } as any;
    registerWebRoutes(ctx, manager, undefined, undefined);
    const post = async (path: string, body?: object) => {
      const response = await routes.get(path)!(
        new Request(`http://localhost${path}`, { method: 'POST', body: JSON.stringify(body) }),
      );
      expect(response.ok).toBe(true);
      return response.json();
    };
    try {
      const job = await manager.wait(manager.start(config.id, 'inspect output', 'inspect').id);
      const revision = manager.list()[0]?.revision;
      const [details, state] = await Promise.all([
        post(WEB_ROUTES.job, { agentId: config.id, revision, jobId: job.id }),
        post(WEB_ROUTES.state, { agentId: config.id, revision, session: 'inspect' }),
      ]);
      for (const entry of [details.value, state.value.jobs[0]]) {
        expect(JSON.stringify(entry).includes(marker)).toBe(false);
        if (prefixEvicted) {
          expect(entry.timeline).toHaveLength(120);
          expect(entry.timeline.slice(0, 2)).toEqual([
            { kind: 'thought', text: 'Checking' },
            { kind: 'commentary', text: '[REDACTED] after.' },
          ]);
        } else if (scene === 'PEM') {
          expect(entry.timeline).toEqual([
            { kind: 'commentary', text: '[REDACTED]' },
            { kind: 'thought', text: 'Checking' },
            { kind: 'commentary', text: '\nAfter.' },
          ]);
        } else if (scene === 'text cap') {
          expect(entry.timeline).toEqual([
            { kind: 'commentary', text: '[REDACTED]' },
            { kind: 'thought', text: 'Checking' },
            { kind: 'commentary', text: ' after.' },
          ]);
        } else {
          expect(entry).toMatchObject({
            text: 'Before [REDACTED] after.',
            timeline: [
              { kind: 'text', text: 'Before [REDACTED]' },
              { kind: 'tool', toolId: job.tools?.[0]?.id },
              { kind: 'text', text: ' after.' },
            ],
          });
        }
      }
    } finally {
      await manager.close();
    }
  });

  it('masks truncated job output and resets stale context on replacement', async () => {
    const marker = 'synthetic-truncation-marker';
    const oversizedReply = `Before Bearer ${'a'.repeat(2_005_000)}${marker} after. `;
    const oversizedThought = `Before -----BEGIN EC PRIVATE KEY-----\n${'x'.repeat(18_000)}${marker}\n-----END EC PRIVATE KEY-----\nAfter thought.`;
    class TruncatedOutputAdapter extends StubAdapter {
      override async *prompt(_sessionId?: string, scenario?: string): AsyncIterable<AgentEvent> {
        if (scenario === 'large final') {
          yield { type: 'final', text: oversizedReply };
          return;
        }
        yield { type: 'text', text: oversizedReply };
        if (scenario === 'equal final') {
          yield { type: 'final', text: oversizedReply.slice(-2_000_000) };
          return;
        }
        if (scenario === 'replacement') {
          yield { type: 'final', text: 'OrdinaryReplacement' };
          return;
        }
        if (scenario === 'retraction') {
          yield { type: 'text', interim: true, alreadyStreamed: true, text: oversizedReply };
          yield { type: 'text', text: 'OrdinaryReplacement' };
          return;
        }
        yield { type: 'thought', text: oversizedThought };
        for (let i = 0; i < 60; i++) {
          yield { type: 'text', interim: true, text: 'Progress.' };
          yield { type: 'thought', text: '.' };
        }
        yield { type: 'text', text: 'VisibleAnswer' };
      }
    }
    const config: AgentConfig = {
      id: 'truncated-output',
      kind: 'paseo',
      paseoProvider: 'dsh',
      dshCwd: '/work',
      transport: 'local',
    };
    const manager = new AgentManager([config], 10_000, () => new TruncatedOutputAdapter(config.id));
    const routes = new Map<string, (req: Request) => Promise<Response>>();
    registerWebRoutes(
      {
        connection: {
          fetch: {
            register(route: { path: string; fetch: (req: Request) => Promise<Response> }) {
              routes.set(route.path, route.fetch);
              return () => routes.delete(route.path);
            },
          },
        },
        effect() {},
      } as any,
      manager,
      undefined,
      undefined,
    );
    const post = async (path: string, body?: object) => {
      const response = await routes.get(path)!(
        new Request(`http://localhost${path}`, { method: 'POST', body: JSON.stringify(body) }),
      );
      expect(response.ok).toBe(true);
      return response.json();
    };
    try {
      const job = await manager.wait(manager.start(config.id, 'inspect truncated output', 'inspect').id);
      const revision = manager.list()[0]?.revision;
      const read = async (jobId: string) => {
        const [details, state] = await Promise.all([
          post(WEB_ROUTES.job, { agentId: config.id, revision, jobId }),
          post(WEB_ROUTES.state, { agentId: config.id, revision, session: 'inspect' }),
        ]);
        return [details.value, state.value.jobs.find(({ id }: { id: string }) => id === jobId)];
      };
      for (const entry of await read(job.id)) {
        expect(JSON.stringify(entry).includes(marker)).toBe(false);
        expect(entry.text).toBe('[REDACTED] after. VisibleAnswer');
        expect(entry.thought).toBe(`[REDACTED]\nAfter thought.${'.'.repeat(60)}`);
        expect(entry.timeline.filter(({ kind }: AgentTimelineEntry) => kind === 'text')).toEqual([
          { kind: 'text', text: 'VisibleAnswer' },
        ]);
      }
      job.timeline = [];
      for (const entry of await read(job.id)) {
        expect(JSON.stringify(entry).includes(marker)).toBe(false);
        expect(entry.text).toBe('[REDACTED] after. VisibleAnswer');
        expect(entry.thought).toBe(`[REDACTED]\nAfter thought.${'.'.repeat(60)}`);
      }
      for (const scenario of ['large final', 'equal final', 'replacement', 'retraction']) {
        const next = await manager.wait(manager.start(config.id, scenario, 'inspect').id);
        const expected = scenario.endsWith('final') ? '[REDACTED] after. ' : 'OrdinaryReplacement';
        for (const entry of await read(next.id)) {
          expect(JSON.stringify(entry).includes(marker)).toBe(false);
          expect(entry.text).toBe(expected);
          expect(entry.timeline.find(({ kind }: AgentTimelineEntry) => kind === 'text')?.text).toBe(expected);
        }
      }
    } finally {
      await manager.close();
    }
  });

  it('captures a fresh baseline for each admitted turn despite out-of-order history requests', async () => {
    let transcript: AgentTranscriptMessage[] = [];
    let holdNextRead = true;
    let releaseRead!: () => void;
    let startedRead!: () => void;
    const historyHeld = new Promise<void>((resolve) => {
      releaseRead = resolve;
    });
    const historyStarted = new Promise<void>((resolve) => {
      startedRead = resolve;
    });
    class HistoryAdapter extends StubAdapter {
      override async getSessionMessages() {
        const snapshot = transcript.slice();
        if (holdNextRead) {
          holdNextRead = false;
          startedRead();
          await historyHeld;
        }
        return snapshot;
      }
      override async *prompt(_sessionId?: string, prompt?: string): AsyncIterable<AgentEvent> {
        const turn = transcript.length / 2 + 1;
        transcript = [
          ...transcript,
          { id: `user-${turn}`, role: 'user', text: prompt ?? '' },
          { id: `assistant-${turn}`, role: 'assistant', text: 'done' },
        ];
        yield { type: 'final', text: 'done' };
      }
    }
    const config: AgentConfig = {
      id: 'history',
      kind: 'paseo',
      paseoProvider: 'dsh',
      dshCwd: '/work',
      transport: 'local',
    };
    const manager = new AgentManager([config], 10_000, () => new HistoryAdapter(config.id));
    const routes = new Map<string, (req: Request) => Promise<Response>>();
    const ctx = {
      connection: {
        fetch: {
          register(route: { path: string; fetch: (req: Request) => Promise<Response> }) {
            routes.set(route.path, route.fetch);
            return () => routes.delete(route.path);
          },
        },
      },
      effect() {},
    } as any;
    registerWebRoutes(ctx, manager, undefined, undefined);
    const readHistory = () =>
      routes.get(WEB_ROUTES.sessionMessages)!(
        new Request('http://localhost/', {
          method: 'POST',
          body: JSON.stringify({ agentId: config.id, revision: manager.list()[0]?.revision, sessionId: 'remote' }),
        }),
      );

    const olderRead = readHistory();
    try {
      await historyStarted;
      const first = await manager.wait(manager.start(config.id, 'repeat', 'remote').id);
      expect(first.historyBaseline).toEqual({ length: 0 });
      expect((await readHistory()).ok).toBe(true);
      releaseRead();
      await expect(olderRead.then((response) => response.json())).resolves.toMatchObject({
        value: { messages: [] },
      });

      const second = await manager.wait(manager.start(config.id, 'repeat', 'remote').id);
      expect(second.historyBaseline).toEqual({ length: 2, lastId: 'assistant-1' });
      const third = await manager.wait(manager.start(config.id, 'repeat', 'remote').id);
      expect(third.historyBaseline).toEqual({ length: 4, lastId: 'assistant-2' });
    } finally {
      releaseRead();
      await manager.close();
    }
  });

  it('cancels a pending history read before submitting or stopping a remote run', async () => {
    let releaseHistory!: (transcript: AgentTranscriptMessage[]) => void;
    const history = new Promise<AgentTranscriptMessage[]>((resolve) => {
      releaseHistory = resolve;
    });
    const config: AgentConfig = {
      id: 'history',
      kind: 'paseo',
      paseoProvider: 'dsh',
      dshCwd: '/work',
      transport: 'local',
    };
    const adapter = new StubAdapter(config.id);
    vi.spyOn(adapter, 'getSessionMessages').mockReturnValue(history);
    const prompt = vi.spyOn(adapter, 'prompt');
    const manager = new AgentManager([config], 10_000, () => adapter);
    try {
      const job = manager.start(config.id, 'new turn', 'remote');
      expect(job.status).toBe('queued');
      expect((await manager.cancel(job.id)).status).toBe('cancelled');
      expect((await manager.wait(job.id)).historyBaseline).toBeUndefined();
      expect(prompt).not.toHaveBeenCalled();
      expect(adapter.cancelled).toBe(false);
    } finally {
      releaseHistory([]);
      await manager.close();
    }
  });

  it('admits overlapping turns in order without attaching ambiguous history evidence', async () => {
    let releaseHistory!: () => void;
    const historyHeld = new Promise<void>((resolve) => {
      releaseHistory = resolve;
    });
    const prompts: string[] = [];
    class ConcurrentAdapter extends StubAdapter {
      override async getSessionMessages(sessionId: string) {
        await historyHeld;
        return super.getSessionMessages(sessionId);
      }
      override async *prompt(_sessionId?: string, prompt?: string): AsyncIterable<AgentEvent> {
        prompts.push(prompt ?? '');
        yield { type: 'final', text: 'done' };
      }
    }
    const config: AgentConfig = {
      id: 'history',
      kind: 'paseo',
      paseoProvider: 'dsh',
      dshCwd: '/work',
      transport: 'local',
    };
    const adapter = new ConcurrentAdapter(config.id);
    const manager = new AgentManager([config], 10_000, () => adapter);
    try {
      const first = manager.start(config.id, 'first', 'remote');
      const waiting = manager.start(config.id, 'cancelled', 'remote');
      expect((await manager.cancel(waiting.id)).status).toBe('cancelled');
      expect(adapter.cancelled).toBe(false);
      const second = manager.start(config.id, 'second', 'remote');
      const third = manager.start(config.id, 'third', 'remote');
      expect(prompts).toEqual([]);
      releaseHistory();
      const settled = await Promise.all([manager.wait(first.id), manager.wait(second.id), manager.wait(third.id)]);
      expect(prompts).toEqual(['first', 'second', 'third']);
      expect(settled.every((job) => job.status === 'completed' && job.historyBaseline === undefined)).toBe(true);
    } finally {
      releaseHistory();
      await manager.close();
    }
  });

  it('keeps remote cancellation ownership when a newer preparation is cancelled locally', async () => {
    let releaseHistory!: () => void;
    const historyHeld = new Promise<void>((resolve) => {
      releaseHistory = resolve;
    });
    let enterPrompt!: () => void;
    let releasePrompt!: () => void;
    const promptStarted = new Promise<void>((resolve) => {
      enterPrompt = resolve;
    });
    const promptHeld = new Promise<void>((resolve) => {
      releasePrompt = resolve;
    });
    class ConcurrentAdapter extends StubAdapter {
      override async getSessionMessages(sessionId: string) {
        await historyHeld;
        return super.getSessionMessages(sessionId);
      }
      override async *prompt(): AsyncIterable<AgentEvent> {
        enterPrompt();
        await promptHeld;
        yield { type: 'final', stopReason: 'cancelled' };
      }
    }
    const config: AgentConfig = {
      id: 'history',
      kind: 'paseo',
      paseoProvider: 'dsh',
      dshCwd: '/work',
      transport: 'local',
    };
    const adapter = new ConcurrentAdapter(config.id);
    const manager = new AgentManager([config], 10_000, () => adapter);
    try {
      const first = manager.start(config.id, 'first', 'remote');
      const second = manager.start(config.id, 'second', 'remote');
      expect((await manager.cancel(second.id)).status).toBe('cancelled');
      expect(adapter.cancelled).toBe(false);
      releaseHistory();
      await promptStarted;

      expect((await manager.cancel(first.id)).status).toBe('cancelled');
      expect(adapter.cancelled).toBe(true);
      releasePrompt();
      await Promise.all([manager.wait(first.id), manager.wait(second.id)]);
    } finally {
      releaseHistory();
      releasePrompt();
      await manager.close();
    }
  });

  it('bounds hanging sessions requests and records failedStep on doctor errors', async () => {
    const hangingAdapter: AgentAdapter = {
      id: 'slow-hermes',
      kind: 'paseo',
      async health() {
        throw new Error('socket hang up');
      },
      async listSessions(signal) {
        return new Promise((_resolve, reject) => {
          signal?.addEventListener('abort', () => reject(new Error('sessions timed out')), { once: true });
        });
      },
      async *prompt() {},
      async cancel() {},
      async close() {},
    };
    const manager = new AgentManager(
      [
        {
          id: 'slow-hermes',
          kind: 'paseo',
          paseoProvider: 'dsh',
          dshCwd: '/work',
          transport: 'local',
          port: 8642,
          connectTimeoutMs: 120,
        },
      ],
      10_000,
      () => hangingAdapter,
    );
    const routes = new Map<string, (req: Request) => Promise<Response>>();
    registerWebRoutes(
      {
        connection: {
          fetch: {
            register(route: { path: string; fetch: (req: Request) => Promise<Response> }) {
              routes.set(route.path, route.fetch);
              return () => routes.delete(route.path);
            },
          },
        },
        effect() {},
      } as any,
      manager,
      undefined,
      undefined,
    );
    const post = async (path: string, body: Record<string, unknown> = {}) => {
      const res = await routes.get(path)!(
        new Request(`http://localhost${path}`, {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify(body),
        }),
      );
      return (await res.json()) as any;
    };

    manager.recordConnection(hangingAdapter);
    const sessionsRes = await post(WEB_ROUTES.sessions, {
      agentId: 'slow-hermes',
      revision: manager.list()[0]?.revision,
    });
    expect(sessionsRes.ok).toBe(false);
    expect(sessionsRes.error).toMatch(/timed out|timeout/i);
    expect(manager.list()[0]?.connection.status).toBe('error');

    const docRes = await post(WEB_ROUTES.doctor, { agent: 'slow-hermes' });
    expect(docRes.ok).toBe(true);
    const stateRes = await post(WEB_ROUTES.state);
    expect(stateRes.value.agents[0].connection).toMatchObject({
      status: 'error',
      failedStep: 'gateway-health',
    });
    expect(stateRes.value.agents[0].connection.error).toContain('socket hang up');

    await manager.close();
  });

  it('releases an unconfirmed Paseo stop locally through the cancel route', async () => {
    const kind = 'paseo';
    const cancel = vi.fn(async () => {
      throw new Error('Connection lost before confirming the stop');
    });
    const adapter: AgentAdapter = {
      id: `${kind}-remote`,
      kind,
      health: async () => ({ ok: true }),
      listSessions: async () => [],
      async *prompt(_session, _text, signal) {
        if (!signal?.aborted) {
          await new Promise<void>((resolve) => signal?.addEventListener('abort', () => resolve(), { once: true }));
        }
      },
      cancel,
      close: async () => {},
    };
    const manager = new AgentManager([{ id: adapter.id, kind, transport: 'local' }], 10_000, () => adapter);
    let handler: ((request: Request) => Promise<Response>) | undefined;
    registerWebRoutes(
      {
        connection: {
          fetch: {
            register(route: { path: string; fetch: (request: Request) => Promise<Response> }) {
              if (route.path === WEB_ROUTES.cancel) handler = route.fetch;
              return () => {};
            },
          },
        },
        effect() {},
      } as any,
      manager,
      undefined,
      undefined,
    );
    const job = manager.start(adapter.id, 'test', 'session', undefined, true);
    const request = (body: object) =>
      handler!(new Request(`http://localhost${WEB_ROUTES.cancel}`, { method: 'POST', body: JSON.stringify(body) }));
    try {
      expect((await request({ jobId: job.id })).ok).toBe(false);
      await manager.wait(job.id);
      expect(job.remoteStop).toBe('unconfirmed');
      expect((await request({ jobId: job.id, releaseUnconfirmed: 'true' })).ok).toBe(false);
      const released = await request({ jobId: job.id, releaseUnconfirmed: true });
      expect(await released.json()).toMatchObject({ ok: true, value: { remoteStop: 'unconfirmed-released' } });
      expect(cancel).toHaveBeenCalledTimes(1);
    } finally {
      await manager.close();
    }
  });

  it('activates in real Cordis and requires user confirmation for approvals and local release', async () => {
    const root = new Context();
    const registeredTools: string[] = [];
    const registeredRoutes: string[] = [];
    (root as any).provide('tools');
    (root as any).set('tools', { register: (tool: { name: string }) => registeredTools.push(tool.name) });

    // Default config without sessionController must activate without throwing
    const fiber = root.plugin(plugin as any, {});
    await fiber;
    expect(registeredTools).toHaveLength(7);

    // Providing connection later mounts the Dashboard routes on the injected child context.
    (root as any).provide('connection');
    (root as any).set('connection', {
      fetch: {
        register(route: { path: string }) {
          registeredRoutes.push(route.path);
          return () => {};
        },
      },
    });
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(registeredRoutes.sort()).toEqual(Object.values(WEB_ROUTES).sort());

    // tools/pre-execute forces user confirmation ('ask') for agent_respond bound to request_id
    const decision = await (root as any).waterfall(
      'tools/pre-execute',
      { name: 'agent_respond', arguments: { job: 'job-1', request_id: 'req-1', choice: 'approve' } },
      async () => ({ kind: 'allow' }),
    );
    expect(decision).toMatchObject({ kind: 'ask' });
    expect(decision.reason).toContain('req-1');

    const cancelDecision = (releaseUnconfirmed?: boolean) =>
      (root as any).waterfall(
        'tools/pre-execute',
        { name: 'agent_cancel', arguments: { job: 'job-1', releaseUnconfirmed } },
        async () => ({ kind: 'allow' }),
      );
    await expect(cancelDecision()).resolves.toEqual({ kind: 'allow' });
    await expect(cancelDecision(true)).resolves.toMatchObject({
      kind: 'ask',
      reason: expect.stringContaining('remote task may still be running'),
    });

    const passthrough = await (root as any).waterfall(
      'tools/pre-execute',
      { name: 'agent_list', arguments: {} },
      async () => ({ kind: 'allow' }),
    );
    expect(passthrough).toEqual({ kind: 'allow' });

    await fiber.dispose();
  });

  it('activates the client entry in real Cordis without locale injected and mounts main + sidebar slots', async () => {
    const clientPlugin = await import('../src/client/index.js');
    const mod = createRequire(import.meta.url)('node:module') as {
      _load: (req: string, parent: unknown, isMain: boolean) => unknown;
    };
    const origLoad = mod._load;
    mod._load = (req, parent, isMain) => {
      if (req === 'react') {
        return {
          createElement: () => null,
          useState: (v: unknown) => [v, () => {}],
          useEffect: () => {},
          useCallback: (fn: unknown) => fn,
          useRef: (v: unknown) => ({ current: v }),
        };
      }
      if (req === '@deepseek-ai/dsh-client-ui-primitives') {
        const render = () => null;
        return { Button: render, CommandText: render, MarkdownText: render, UserMessageBubble: render };
      }
      return origLoad(req, parent, isMain);
    };
    try {
      const root = new Context();
      const mountedSlots: string[] = [];
      (root as any).provide('slots');
      (root as any).set('slots', {
        inject(name: string, factory: () => () => void) {
          mountedSlots.push(name);
          return factory();
        },
        register() {
          return () => {};
        },
      });
      const fiber = root.plugin(clientPlugin as any, {});
      await fiber;
      expect(mountedSlots.sort()).toEqual(['main', 'sidebar.panellist']);
      await fiber.dispose();
    } finally {
      mod._load = origLoad;
    }
  });

  it('keeps live running turns, restored history and connection settings consistent in the dashboard', async () => {
    const clientPlugin = await import('../src/client/index.js');
    const mod = createRequire(import.meta.url)('node:module') as {
      _load: (req: string, parent: unknown, isMain: boolean) => unknown;
    };
    const origLoad = mod._load;

    interface VNode {
      type: unknown;
      props: Record<string, unknown>;
      children: unknown[];
    }
    const hooksByPath = new Map<string, unknown[]>();
    let currentPath = '';
    let hookIndex = 0;
    const pendingEffects: Array<() => void> = [];
    const cleanups: Array<() => void> = [];
    const fakeReact = {
      createElement(type: unknown, props?: Record<string, unknown> | null, ...children: unknown[]): VNode {
        return {
          type,
          props: props ?? {},
          children: children.flat(Infinity).filter((c) => c !== null && c !== undefined && c !== false && c !== true),
        };
      },
      useState<T>(init: T | (() => T)): [T, (next: T | ((prev: T) => T)) => void] {
        const list = hooksByPath.get(currentPath) ?? [];
        if (!hooksByPath.has(currentPath)) hooksByPath.set(currentPath, list);
        const idx = hookIndex++;
        if (list.length <= idx) list[idx] = typeof init === 'function' ? (init as () => T)() : init;
        const path = currentPath;
        return [
          list[idx] as T,
          (next) => {
            const target = hooksByPath.get(path)!;
            target[idx] = typeof next === 'function' ? (next as (prev: T) => T)(target[idx] as T) : next;
          },
        ];
      },
      useRef<T>(init: T) {
        const list = hooksByPath.get(currentPath) ?? [];
        if (!hooksByPath.has(currentPath)) hooksByPath.set(currentPath, list);
        const idx = hookIndex++;
        if (list.length <= idx) list[idx] = { current: init };
        return list[idx] as { current: T };
      },
      useCallback<T>(fn: T): T {
        return fn;
      },
      useEffect(fn: () => undefined | (() => void), deps?: readonly unknown[]) {
        const list = hooksByPath.get(currentPath) ?? [];
        if (!hooksByPath.has(currentPath)) hooksByPath.set(currentPath, list);
        const idx = hookIndex++;
        const prev = list[idx] as { deps: readonly unknown[] | null; cleanup?: () => void } | undefined;
        const changed = !prev || !deps || !prev.deps || deps.some((d, i) => !Object.is(d, prev.deps![i]));
        if (changed) {
          if (prev?.cleanup) prev.cleanup();
          const slot: { deps: readonly unknown[] | null; cleanup?: () => void } = {
            deps: deps ? [...deps] : null,
          };
          list[idx] = slot;
          pendingEffects.push(() => {
            const cleanup = fn();
            if (typeof cleanup === 'function') {
              slot.cleanup = cleanup;
              cleanups.push(cleanup);
            }
          });
        }
      },
    };
    let restoredLog: { scrollTop: number; scrollHeight: number; clientHeight: number } | undefined;
    let failRestore = false;
    let failPrevious = true;
    const renderNode = (node: unknown, path = 'root'): unknown => {
      if (node === null || node === undefined || typeof node !== 'object') return node;
      const vnode = node as VNode;
      if (restoredLog && vnode.props.className === 'dk-chat-log')
        (vnode.props.ref as { current: unknown }).current = restoredLog;
      if (typeof vnode.type === 'function') {
        const prevPath = currentPath;
        const prevIdx = hookIndex;
        const key = vnode.props.key !== undefined ? `:${String(vnode.props.key)}` : '';
        currentPath = `${path}/${vnode.type.name || 'fn'}${key}`;
        hookIndex = 0;
        const out = (vnode.type as (p: Record<string, unknown>) => unknown)({
          ...vnode.props,
          children: vnode.children,
        });
        const rendered = renderNode(out, currentPath);
        currentPath = prevPath;
        hookIndex = prevIdx;
        return rendered;
      }
      return {
        ...vnode,
        children: vnode.children.map((child, i) => renderNode(child, `${path}.${i}`)),
      };
    };
    const collectText = (node: unknown): string[] => {
      if (typeof node === 'string' || typeof node === 'number') return [String(node)];
      if (!node || typeof node !== 'object') return [];
      const vnode = node as VNode;
      const own = typeof vnode.props?.text === 'string' ? [vnode.props.text] : [];
      return [...own, ...vnode.children.flatMap(collectText)];
    };
    const findNode = (node: unknown, predicate: (vnode: VNode) => boolean): VNode | undefined => {
      if (!node || typeof node !== 'object') return undefined;
      const vnode = node as VNode;
      if (predicate(vnode)) return vnode;
      for (const child of vnode.children) {
        const found = findNode(child, predicate);
        if (found) return found;
      }
      return undefined;
    };
    const findButton = (node: unknown, label: string) =>
      findNode(node, (vnode) => vnode.type === 'button' && collectText(vnode).join('').includes(label));
    const requestField = (init: RequestInit | undefined, field: string): string => {
      const value = typeof init?.body === 'string' ? JSON.parse(init.body)[field] : undefined;
      if (typeof value !== 'string') throw new Error(`Missing request field ${field}`);
      return value;
    };

    let currentJob: {
      id: string;
      agentId: string;
      sessionId: string;
      prompt: string;
      status: string;
      queued?: boolean;
      wasQueued?: true;
      sequence?: number;
      createdAt: number;
      updatedAt: number;
      text: string;
      thought?: string;
      error?: string;
      remoteStop?: AgentJob['remoteStop'];
      tools?: AgentToolActivity[];
      timeline?: AgentTimelineEntry[];
      historyBaseline?: SessionHistoryBaseline;
      remoteMessageId?: string;
    } = {
      id: 'job-2',
      agentId: 'hermes-remote',
      sessionId: 'sess-1',
      prompt: 'current prompt',
      status: 'running',
      createdAt: 2000,
      updatedAt: 2000,
      text: '',
      historyBaseline: { length: 2, lastId: 'm2' },
      thought: 'live turn thought',
      tools: [{ id: 't-live', name: 'terminal', status: 'running', inputPreview: 'ls -la' }],
      timeline: [
        { kind: 'thought', text: 'live turn thought' },
        { kind: 'commentary', text: 'Checking live state...' },
        { kind: 'tool', toolId: 't-live' },
      ],
    };
    let localJob: typeof currentJob | undefined;
    let localJobSubmitted = false;
    const submissionIds: unknown[] = [];
    let delayedAsk: Promise<void> | undefined;
    let fixtureHistory = true;
    let localReleaseRequests = 0;
    let confirmedStopJobReads = 0;
    let queueHistory: Promise<AgentTranscriptMessage[]> | undefined;
    const settledJobs: Array<typeof currentJob> = [];
    const transcriptBySession = new Map<string, AgentTranscriptMessage[]>([
      [
        'sess-1',
        [
          { id: 'm1', role: 'user', text: 'previous prompt' },
          {
            id: 'm2',
            role: 'assistant',
            text: 'previous reply',
            thought: 'previous turn thought',
            tools: [{ id: 't-old', name: 'terminal', status: 'completed', inputPreview: 'pwd' }],
          },
        ],
      ],
    ]);

    mod._load = (req, parent, isMain) => {
      if (req === 'react') return fakeReact;
      if (req === '@deepseek-ai/dsh-client-ui-primitives') {
        const passthrough = (props: Record<string, unknown>) =>
          fakeReact.createElement('div', props, ...(Array.isArray(props.children) ? props.children : []));
        return {
          Button: passthrough,
          CommandText: passthrough,
          MarkdownText: passthrough,
          UserMessageBubble: passthrough,
        };
      }
      return origLoad(req, parent, isMain);
    };

    let dispose: (() => Promise<void>) | undefined;
    try {
      let renderMain: (() => unknown) | undefined;
      let renderIcon: ((props: { active: boolean }) => unknown) | undefined;
      let activityStatus = 'running';
      const openBundle = vi.fn();
      let availableProvider = 'hermes';
      let pageAttempts = 0;
      const root = new Context();
      (root as any).provide('slots');
      (root as any).provide('pluginNavigation');
      (root as any).set('pluginNavigation', { openBundle });
      (root as any).provide('connection');
      (root as any).set('connection', {
        async fetch(path: string, init?: RequestInit) {
          const ok = (value: unknown) => ({ ok: true, status: 200, json: async () => ({ ok: true, value }) });
          if (path === WEB_ROUTES.activity) return ok([{ id: 'prior-task', status: activityStatus, approval: false }]);
          if (path === WEB_ROUTES.state) {
            return ok({
              version: '0.2.1',
              update: { packageName: 'dsh-knot', version: '0.2.3' },
              agents: [
                {
                  id: 'hermes-remote',
                  revision: 'rev-1',
                  kind: 'paseo',
                  transport: 'direct',
                  host: '127.0.0.1',
                  port: 8642,
                  supportsRespond: true,
                  supportsSessionMessages: fixtureHistory,
                  connection: { status: 'connected' },
                },
              ],
              jobs: [currentJob, ...(localJob && localJobSubmitted ? [localJob] : []), ...settledJobs],
              mcp: { enabled: false, address: null, allowSessions: [], localSessions: [] },
            });
          }
          if (path === WEB_ROUTES.paseoProviders) {
            return ok({ providers: [{ id: availableProvider, label: availableProvider }] });
          }
          if (path === WEB_ROUTES.sessions) {
            const { cursor } = JSON.parse(String(init?.body));
            if (cursor === 'older') {
              if (++pageAttempts === 1) throw new Error('Page unavailable');
              return ok({ sessions: [{ id: 'older', title: 'Recovered old session' }] });
            }
            return ok({
              next: 'older',
              sessions: [
                { id: 'sess-1', title: 'Live session' },
                { id: 'sess-2', title: 'Live session 2' },
                { id: 'sess-3', title: 'Live session 3' },
                { id: 'sess-4', title: 'Live session 4' },
                { id: 'sess-5', title: 'Live session 5' },
                { id: 'sess-release', title: 'Unconfirmed Paseo session' },
                { id: 'sess-stop', title: 'Externally stopped Paseo session' },
                { id: 'sess-hermes-release', title: 'Unconfirmed Hermes session' },
                { id: 'sess-queue', title: 'Queued chat session' },
                { id: 'failed-history', title: 'Failed task' },
                { id: 'missing-history', title: 'Unavailable history' },
              ],
            });
          }
          if (path === WEB_ROUTES.sessionMessages) {
            const sessionId = requestField(init, 'sessionId');
            const messages =
              sessionId === 'sess-queue' && queueHistory ? await queueHistory : transcriptBySession.get(sessionId);
            if (sessionId === 'older') {
              if (failRestore) {
                failRestore = false;
                throw new Error('Temporary read failure');
              }
              if (JSON.parse(String(init?.body)).before === 'previous') {
                if (failPrevious) {
                  failPrevious = false;
                  throw new Error('Earlier read failed');
                }
                return ok({ messages: [{ id: 'first', role: 'user', text: 'Earlier page' }] });
              }
              return ok({ messages, running: true, before: 'previous' });
            }
            if (!messages) throw new Error(`Unexpected history session ${sessionId}`);
            return ok({
              messages,
              ...(sessionId === 'sess-hermes-release' ? { running: true, awaitingApproval: true } : {}),
            });
          }
          if (path === WEB_ROUTES.ask) {
            const body = JSON.parse(String(init?.body ?? '{}')) as Record<string, unknown>;
            expect(body.sessionId).toBe(localJob?.sessionId);
            expect(body.message).toBe(localJob?.prompt);
            expect(body.queue).toBe(body.sessionId ? true : undefined);
            submissionIds.push(body.clientMessageId);
            if (delayedAsk) {
              await delayedAsk;
              return Response.json({ ok: false, error: 'Connection interrupted' }, { status: 503 });
            }
            localJobSubmitted = true;
            return ok(localJob);
          }
          if (path === WEB_ROUTES.job) {
            const jobId = requestField(init, 'jobId');
            if (jobId === 'confirmed-stop-job') confirmedStopJobReads++;
            if (jobId === localJob?.id) return ok(localJob);
            if (jobId === currentJob.id) return ok(currentJob);
            throw new Error(`Unexpected job ${jobId}`);
          }
          if (path === WEB_ROUTES.cancel) {
            const body = JSON.parse(String(init?.body ?? '{}')) as Record<string, unknown>;
            if (body.jobId === localJob?.id && localJob) {
              expect(body).toEqual({ jobId: localJob.id, queuedOnly: true });
              if (!localJob.queued) {
                return Response.json({ ok: false, error: 'The message is no longer queued' }, { status: 409 });
              }
              localJob = { ...localJob, status: 'cancelled', queued: undefined, updatedAt: localJob.updatedAt + 1 };
              return ok(localJob);
            }
            localReleaseRequests++;
            expect(body).toEqual({ jobId: currentJob.id, releaseUnconfirmed: true });
            currentJob = { ...currentJob, remoteStop: 'unconfirmed-released', updatedAt: currentJob.updatedAt + 1 };
            return ok(currentJob);
          }
          return ok({});
        },
      });
      (root as any).set('slots', {
        inject(_name: string, factory: () => () => void) {
          return factory();
        },
        register(meta: Record<string, unknown>, render: () => unknown) {
          if (meta.name === 'main') renderMain = render;
          if (meta.name === 'sidebar.panellist') renderIcon = render;
          return () => {};
        },
      });
      const fiber = root.plugin(clientPlugin as any, {});
      dispose = () => fiber.dispose();
      await fiber;
      vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
      const flush = async () => {
        for (let step = 0; step < 6; step++) {
          const tree = renderNode(renderMain!());
          while (pendingEffects.length > 0) pendingEffects.shift()!();
          await vi.advanceTimersByTimeAsync(0);
          if (step === 5) return tree;
        }
        return renderNode(renderMain!());
      };
      const submit = async (tree: unknown, message: string) => {
        localJobSubmitted = false;
        const input = findNode(tree, (vnode) => vnode.type === 'textarea')!;
        (input.props.onInput as (event: { target: { value: string } }) => void)({ target: { value: message } });
        const withInput = await flush();
        const form = findNode(withInput, (vnode) => vnode.type === 'form')!;
        (form.props.onSubmit as (event: { preventDefault: () => void }) => void)({ preventDefault() {} });
        const ownTree = await flush();
        expect(localJobSubmitted).toBe(true);
        return ownTree;
      };

      const renderBadge = async (active: boolean) => {
        const render = () => renderNode(renderIcon!({ active }), 'icon');
        render();
        while (pendingEffects.length) pendingEffects.shift()!();
        await vi.advanceTimersByTimeAsync(0);
        const icon = render();
        if (findNode(icon, (node) => node.props.className === 'dk-host-count')) {
          expect(findNode(icon, (node) => node.type === 'circle')).toBeUndefined();
        }
        return collectText(icon).join('');
      };
      expect(await renderBadge(false)).toBe('运行中');
      expect(await renderBadge(true)).toBe('');
      activityStatus = 'completed';
      expect(await renderBadge(false)).toContain('1远端助手 · 已完成');
      await renderBadge(true);

      // Case A: While the job is running and history still ends on the previous turn,
      // live activity (prompt, thought, commentary, tool) stays visible.
      settledJobs.push({
        ...currentJob,
        id: 'prior-task',
        status: 'completed',
        createdAt: 1000,
        updatedAt: 1500,
        text: 'older reply',
        prompt: 'older prompt',
      });
      const firstChat = await flush();
      const badge = findNode(firstChat, (node) => node.props.className === 'dk-update')!;
      expect(collectText(badge).join('')).toContain('新版本↑ v0.2.3');
      expect(badge.props.href).toBe('https://github.com/Weaxs/dsh-knot/releases/latest');
      const preventDefault = vi.fn();
      const jump = () => (badge.props.onClick as (event: unknown) => void)({ preventDefault });
      jump();
      expect(openBundle).toHaveBeenCalledWith('dsh-knot');
      expect(preventDefault).toHaveBeenCalledOnce();
      openBundle.mockImplementationOnce(() => {
        throw new Error('navigation unavailable');
      });
      jump();
      expect(preventDefault).toHaveBeenCalledOnce();

      settledJobs.pop();
      expect(findButton(firstChat, 'Live session')?.props['aria-current']).toBe('true');
      const toggle = findNode(firstChat, (node) => node.props['aria-label'] === '收起会话列表')!;
      (toggle.props.onClick as () => void)();
      const collapsed = await flush();
      expect(findNode(collapsed, (node) => node.props.className === 'dk-root dk-chat-page dk-collapsed')).toBeDefined();
      (findNode(collapsed, (node) => node.props['aria-label'] === '展开会话列表')!.props.onClick as () => void)();
      (findButton(firstChat, '助手设置')!.props.onClick as () => void)();
      let dashboard = await flush();
      expect(findNode(dashboard, (node) => node.props.className === 'dk-update')).toBeDefined();
      (findButton(dashboard, '添加助手')!.props.onClick as () => void)();
      const withDialog = await flush();
      const dialog = findNode(withDialog, (vnode) => vnode.props.role === 'dialog')!;
      const heading = findNode(dialog, (vnode) => vnode.type === 'h3')!;
      expect(dialog.props['aria-labelledby']).toBe(heading.props.id);
      expect(collectText(heading)).toContain('添加远端助手');
      expect(collectText(dialog)).not.toContain('服务');
      expect(collectText(dialog)).not.toContain('Remote DSH');
      const transport = findNode(dialog, (node) => node.type === 'select' && node.props.value === 'direct')!;
      expect(collectText(transport)).toEqual(
        expect.arrayContaining(['公网直连', 'Tailscale', 'Headscale', 'WireGuard', '局域网', '本机']),
      );
      for (const network of NETWORKS)
        expect(findNode(transport, (node) => node.type === 'option' && node.props.value === network)).toBeDefined();
      const fieldEvent = (value: string) => ({ target: { value } });
      vi.stubGlobal('navigator', {
        clipboard: {
          readText: async () =>
            JSON.stringify({
              network: 'direct',
              endpoint: 'wss://example.test/ws',
              paseoProvider: 'dsh',
              id: 'work-dsh',
              dshCwd: '/tmp',
            }),
        },
      });
      try {
        (findButton(dialog, '导入连接')!.props.onClick as () => void)();
        const imported = await flush();
        const password = findNode(imported, (node) => node.props.type === 'password')!;
        (password.props.onInput as (event: unknown) => void)(fieldEvent('fixture'));
        expect(findNode(await flush(), (node) => node.type === 'select' && node.props.value === 'dsh')).toBeDefined();
      } finally {
        vi.unstubAllGlobals();
      }
      for (const network of ['direct', 'lan', 'wireguard', 'headscale']) {
        (transport.props.onChange as (event: unknown) => void)(fieldEvent(network));
        const url = findNode(
          await flush(),
          (node) => node.type === 'input' && String(node.props.placeholder).includes('://'),
        )!;
        (url.props.onInput as (e: unknown) => void)(fieldEvent('ws://10.0.0.2:6767/ws'));
        const entered = await flush();
        const confirm = findNode(entered, (node) => node.props.type === 'checkbox');
        if (network === 'direct' || network === 'lan') {
          expect(confirm).toBeUndefined();
          expect(collectText(entered).join('')).toContain('WSS 或 HTTPS');
        } else expect(confirm?.props.checked).toBe(false);
      }
      (transport.props.onChange as (event: unknown) => void)(fieldEvent('local'));
      const localForm = await flush();
      const localUrl = findNode(localForm, (node) => node.props.value === 'ws://127.0.0.1:6767/ws')!;
      const enterLocal = (value: string) => (localUrl.props.onInput as (e: unknown) => void)(fieldEvent(value));
      enterLocal('http://localhost:3080/?token=local-token');
      const localDsh = await flush();
      expect(findNode(localDsh, (node) => node.props.type === 'password')?.props.value).toBe('');
      expect(findButton(localDsh, '查找助手')?.props.disabled).toBe(true);
      enterLocal('https://remote.example');
      expect(findButton(await flush(), '查找助手')?.props.disabled).toBe(true);
      (transport.props.onChange as (event: unknown) => void)(fieldEvent('tailscale'));
      const tailForm = await flush();
      const endpoint = findNode(tailForm, (vnode) => vnode.props.placeholder === 'wss://my-vm.tailnet.ts.net/ws')!;
      const enterEndpoint = (value: string) =>
        (endpoint.props.onInput as (e: { target: { value: string } }) => void)({ target: { value } });
      const overlayInput = (node: unknown) =>
        findNode(node, (vnode) => vnode.type === 'input' && vnode.props.type === 'checkbox');
      for (const address of [
        'http://LOCALHOST:8642',
        'http://127.7.8.9:8642',
        '127.7.8.9:8642',
        'ws://[::1]:6767/ws',
        '0:0:0:0:0:0:0:1',
        'ws://[::ffff:127.7.8.9]:6767/ws',
      ]) {
        enterEndpoint(address);
        expect(overlayInput(await flush()), address).toBeUndefined();
      }
      enterEndpoint('http://127.gateway.test:8642');
      expect(overlayInput(await flush())?.props.checked).toBe(false);
      enterEndpoint('http://100.64.0.3:8642');
      const overlay = overlayInput(await flush())!;
      expect(overlay.props.checked).toBe(false);
      (overlay.props.onChange as (e: { target: { checked: boolean } }) => void)({ target: { checked: true } });
      expect(overlayInput(await flush())?.props.checked).toBe(true);
      enterEndpoint('http://192.0.2.5:8642');
      expect(overlayInput(await flush())?.props.checked).toBe(false);
      enterEndpoint('https://my-vm.tailnet.ts.net:8443');
      expect(collectText(await flush())).toContain('Paseo 密码');
      enterEndpoint('https://my-vm.tailnet.ts.net/ws');
      expect(collectText(await flush())).toContain('Paseo 密码');
      enterEndpoint('http://localhost:18790/?token=example-token');
      const pasted = await flush();
      expect(findNode(pasted, (node) => node.props.type === 'password')?.props.value).toBe('');
      expect(collectText(pasted).join('')).not.toContain('example-token');
      enterEndpoint('wss://my-vm.tailnet.ts.net');
      const readyForm = await flush();
      expect(overlayInput(readyForm)).toBeUndefined();
      expect(findNode(readyForm, (node) => node.props.type === 'password')?.props.value).toBe('');
      expect(findButton(readyForm, '查找助手')!.props.disabled).toBe(true);
      const directory = findNode(readyForm, (node) => node.props.placeholder === '/home/user/project')!;
      (directory.props.onInput as (event: unknown) => void)(fieldEvent('/work'));
      const find = findButton(await flush(), '查找助手')!;
      expect(find.props.disabled).toBe(false);
      (find.props.onClick as () => void)();
      const providerForm = await flush();
      expect(findNode(providerForm, (node) => node.type === 'option' && node.props.value === 'hermes')).toBeDefined();
      availableProvider = 'codex';
      (findButton(providerForm, '刷新')!.props.onClick as () => void)();
      const refreshed = await flush();
      expect(findNode(refreshed, (node) => node.type === 'select' && node.props.value === 'codex')).toBeUndefined();
      expect(findNode(refreshed, (node) => node.type === 'option' && node.props.value === 'codex')).toBeDefined();
      expect(findButton(refreshed, '连接并对话')!.props.disabled).toBe(true);
      (findButton(refreshed, '刷新')!.props.onClick as () => void)();
      expect(findButton(await flush(), '连接并对话')!.props.disabled).toBe(true);
      availableProvider = 'hermes';
      (findButton(await flush(), '刷新')!.props.onClick as () => void)();
      expect(findNode(await flush(), (node) => node.type === 'select' && node.props.value === 'hermes')).toBeDefined();
      const close = findNode(dialog, (vnode) => vnode.props['aria-label'] === '关闭')!;
      (close.props.onClick as () => void)();
      dashboard = await flush();
      const chatBtn = findButton(dashboard, '对话');
      expect(chatBtn).toBeDefined();
      (chatBtn!.props.onClick as () => void)();
      const opened = await flush();
      (findButton(opened, '加载更多会话')!.props.onClick as () => void)();
      (findButton(await flush(), '重试')!.props.onClick as () => void)();
      expect(findButton(await flush(), 'Recovered old session')).toBeDefined();
      transcriptBySession.set('older', [{ id: 'live-tail', role: 'assistant', text: 'start' }]);
      (findButton(await flush(), 'Recovered old session')!.props.onClick as () => void)();
      const oldSession = await flush();
      const log = findNode(oldSession, (node) => node.props.className === 'dk-chat-log')!;
      const currentTargetLog = { scrollTop: 10, scrollHeight: 450, clientHeight: 100 };
      (log.props.ref as { current: unknown }).current = currentTargetLog;
      (log.props.onScroll as (event: unknown) => void)({ currentTarget: currentTargetLog });
      await vi.advanceTimersByTimeAsync(3100);
      expect(findButton(await flush(), '↓ 新消息')).toBeUndefined();
      transcriptBySession.set('older', [{ id: 'live-tail', role: 'assistant', text: 'start and finish' }]);
      await vi.advanceTimersByTimeAsync(3100);
      expect(findButton(await flush(), '↓ 新消息')).toBeDefined();
      (findButton(await flush(), '加载更早的消息')!.props.onClick as () => void)();
      const failedPage = await flush();
      expect(collectText(failedPage)).toContain('Earlier read failed');
      expect(collectText(failedPage)).toContain('start and finish');
      (findButton(failedPage, '重试')!.props.onClick as () => void)();
      const expandedHistory = await flush();
      expect(collectText(expandedHistory)).toContain('Earlier page');
      const expandedLog = findNode(expandedHistory, (node) => node.props.className === 'dk-chat-log')!;
      (expandedLog.props.onScroll as (event: unknown) => void)({ currentTarget: currentTargetLog });
      (findButton(expandedHistory, 'Live session 3')!.props.onClick as () => void)();
      const otherHistory = await flush();
      failRestore = true;
      restoredLog = { ...currentTargetLog, scrollTop: 0 };
      (findButton(otherHistory, 'Recovered old session')!.props.onClick as () => void)();
      const interruptedHistory = await flush();
      expect(collectText(interruptedHistory)).toContain('Temporary read failure');
      expect(restoredLog.scrollTop).toBe(0);
      await vi.advanceTimersByTimeAsync(3100);
      expect(collectText(await flush())).toContain('Earlier page');
      expect(restoredLog.scrollTop).toBe(10);
      restoredLog = undefined;
      const divider = findNode(opened, (node) => node.props.role === 'separator')!;
      const setProperty = vi.fn();
      const currentTarget = {
        parentElement: { style: { setProperty }, getBoundingClientRect: () => ({ left: 280 }) },
        hasPointerCapture: (id: number) => id === 1,
        setAttribute: vi.fn(),
      };
      const move = (pointerId: number, clientX: number) =>
        (divider.props.onPointerMove as (event: unknown) => void)({ currentTarget, pointerId, clientX });
      move(2, 610);
      expect(setProperty).not.toHaveBeenCalled();
      move(1, 610);
      expect(setProperty).toHaveBeenLastCalledWith('--dk-history-width', '330px');
      move(1, 2000);
      expect(setProperty).toHaveBeenLastCalledWith('--dk-history-width', '420px');
      (divider.props.onDoubleClick as (event: unknown) => void)({ currentTarget });
      expect(setProperty).toHaveBeenLastCalledWith('--dk-history-width', '256px');
      const failed = {
        ...currentJob,
        id: 'failed-local',
        sessionId: 'failed-history',
        status: 'failed',
        prompt: 'repeated',
        remoteMessageId: 'failed-user',
        text: 'partial',
        error: 'turn failed',
        timeline: undefined,
      };
      settledJobs.push(failed, { ...failed, id: 'missing-local', sessionId: 'missing-history' });
      transcriptBySession.set('failed-history', [
        { id: 'earlier', role: 'user', text: 'repeated', remoteMessageId: 'other' },
        { id: 'older-reply', role: 'assistant', text: 'earlier answer' },
        { id: 'user', role: 'user', text: 'repeated', remoteMessageId: 'failed-user' },
        { id: 'assistant', role: 'assistant', text: 'partial reply completed remotely' },
      ]);
      await vi.advanceTimersByTimeAsync(1600);
      for (const title of ['Failed task', 'Unavailable history']) {
        (findButton(await flush(), title)!.props.onClick as () => void)();
        const reopened = collectText(await flush());
        expect(reopened.join(' ')).toContain('turn failed');
        if (title === 'Failed task') {
          expect(reopened.filter((text) => text === 'repeated')).toHaveLength(2);
          expect(reopened.filter((text) => text.startsWith('partial'))).toEqual(['partial reply completed remotely']);
        } else expect(reopened.filter((text) => text === 'partial')).toHaveLength(1);
      }
      settledJobs.splice(-2);
      const sessionBtn = findButton(await flush(), 'Live session');
      expect(sessionBtn).toBeDefined();
      (sessionBtn!.props.onClick as () => void)();
      const liveTree = await flush();
      const liveText = collectText(liveTree).join('\n');
      expect(liveText).toContain('previous turn thought');
      expect(liveText).toContain('current prompt');
      expect(liveText).toContain('live turn thought');
      expect(liveText).toContain('Checking live state...');
      expect(liveText).toContain('ls -la');

      // Case B: If the job settles with the SAME prompt, reply, AND reused tool-call ID as the previous
      // turn while history row IDs are still unchanged (m1/m2), do NOT hide the newly completed turn!
      const reusedToolId = 'r'.repeat(64);
      transcriptBySession.set('sess-1', [
        { id: 'm1', role: 'user', text: 'previous prompt' },
        {
          id: 'm2',
          role: 'assistant',
          text: 'previous reply',
          thought: 'previous turn thought',
          tools: [{ id: reusedToolId, name: 'terminal', status: 'completed', inputPreview: 'pwd' }],
        },
      ]);
      currentJob = {
        ...currentJob,
        prompt: 'previous prompt',
        status: 'completed',
        updatedAt: 3000,
        text: 'previous reply',
        thought: 'second run thought',
        tools: [{ id: reusedToolId, name: 'terminal', status: 'completed', inputPreview: 'whoami' }],
        timeline: [
          { kind: 'thought', text: 'second run thought' },
          { kind: 'tool', toolId: reusedToolId },
          { kind: 'text', text: 'previous reply' },
        ],
      };
      // Trigger poll update in-place by waiting past the 400ms poll interval
      await vi.advanceTimersByTimeAsync(450);
      const unchangedHistoryTree = await flush();
      const unchangedTexts = collectText(unchangedHistoryTree);
      expect(unchangedTexts.filter((t) => t === 'previous prompt')).toHaveLength(2);
      expect(unchangedTexts.filter((t) => t === 'previous reply')).toHaveLength(2);
      expect(unchangedTexts).toContain('second run thought');
      expect(unchangedTexts).toContain('whoami');

      // Case C: Open 'sess-2' with a running job containing two same-name `terminal` calls (A and B),
      // partial live thought, missing live preview on B, and prose + tool B; when history advances to m3/m4
      // with fuller thought, persisted-only prose & tool, and persisted preview on B, verify exact merged
      // order, fuller thought, filled preview, zero duplicate tools, and preserved earlier distinct prose.
      const toolAId = 'a'.repeat(64);
      const toolBId = 'b'.repeat(64);
      const toolPersistedOnlyId = 'p'.repeat(64);
      currentJob = {
        id: 'job-3',
        agentId: 'hermes-remote',
        sessionId: 'sess-2',
        prompt: 'current prompt',
        status: 'running',
        createdAt: 4000,
        updatedAt: 4000,
        text: '',
        historyBaseline: { length: 2, lastId: 'm2' },
        thought: 'Check the status',
        tools: [{ id: toolAId, name: 'terminal', status: 'running', inputPreview: 'cmd-A' }],
        timeline: [
          { kind: 'thought', text: 'Check the status' },
          { kind: 'commentary', text: 'Checking live state...' },
          { kind: 'tool', toolId: toolAId },
        ],
      };
      transcriptBySession.set('sess-2', [
        { id: 'm1', role: 'user', text: 'older prompt' },
        { id: 'm2', role: 'assistant', text: 'older reply' },
      ]);
      // Switch to sess-2 while job-3 is running (captures baseline m1/m2)
      const backBtn = findButton(unchangedHistoryTree, '助手设置');
      expect(backBtn).toBeDefined();
      (backBtn!.props.onClick as () => void)();
      const backDash = await flush();
      (findButton(backDash, '对话')!.props.onClick as () => void)();
      const reopened = await flush();
      const session2Btn = findButton(reopened, 'Live session 2');
      expect(session2Btn).toBeDefined();
      (session2Btn!.props.onClick as () => void)();
      await flush();

      // job-3 completes: live has partial thought, commentary, tool A, prose 'Working...', tool B (NO live preview),
      // and 'final answer'. Persisted history has fuller thought, distinct prose containing 'final answer',
      // persisted-only tool P, and both live answer fragments joined in the same row as B.
      currentJob = {
        ...currentJob,
        status: 'completed',
        updatedAt: 5000,
        text: 'Working...final answer',
        tools: [
          { id: toolAId, name: 'terminal', status: 'completed', inputPreview: 'cmd-A' },
          { id: toolBId, name: 'terminal', status: 'completed' },
        ],
        timeline: [
          { kind: 'thought', text: 'Check the status' },
          { kind: 'commentary', text: 'Checking live state...' },
          { kind: 'tool', toolId: toolAId },
          { kind: 'text', text: 'Working...' },
          { kind: 'tool', toolId: toolBId },
          { kind: 'text', text: 'final answer' },
        ],
      };
      transcriptBySession.set('sess-2', [
        ...transcriptBySession.get('sess-2')!,
        { id: 'm3', role: 'user', text: 'current prompt' },
        {
          id: 'm4',
          role: 'assistant',
          thought: 'Check the status, then investigate the failed process',
          text: 'The final answer depends on README.',
          tools: [{ id: toolPersistedOnlyId, name: 'terminal', status: 'completed', inputPreview: 'cmd-P' }],
        },
        {
          id: 'm5',
          role: 'assistant',
          text: 'Working...final answer',
          tools: [{ id: toolBId, name: 'terminal', status: 'completed', inputPreview: 'cmd-B-persisted' }],
        },
      ]);
      await vi.advanceTimersByTimeAsync(450);
      const settledTree = await flush();
      const settledTexts = collectText(settledTree);
      expect(settledTexts.filter((t) => t === 'current prompt')).toHaveLength(1);
      expect(settledTexts.filter((t) => t === 'final answer')).toHaveLength(1);
      expect(settledTexts.filter((t) => t === 'Working...')).toHaveLength(1);
      expect(settledTexts).not.toContain('Working...final answer');
      expect(settledTexts.filter((t) => t === 'cmd-A')).toHaveLength(1);
      expect(settledTexts.filter((t) => t === 'cmd-B-persisted')).toHaveLength(1);
      expect(settledTexts.filter((t) => t === 'cmd-P')).toHaveLength(1);
      expect(settledTexts.filter((t) => t === 'Checking live state...')).toHaveLength(1);
      // Fuller persisted thought replaces shorter live prefix; distinct prose containing 'final answer' is preserved
      expect(settledTexts).toContain('Check the status, then investigate the failed process');
      expect(settledTexts).not.toContain('Check the status');
      expect(settledTexts).toContain('The final answer depends on README.');
      // Assert strict chronological order across persisted-only and live-only items
      const idxThought = settledTexts.indexOf('Check the status, then investigate the failed process');
      const idxDistinctProse = settledTexts.indexOf('The final answer depends on README.');
      const idxCmdP = settledTexts.indexOf('cmd-P');
      const idxCommentary = settledTexts.indexOf('Checking live state...');
      const idxCmdA = settledTexts.indexOf('cmd-A');
      const idxWorking = settledTexts.indexOf('Working...');
      const idxCmdB = settledTexts.indexOf('cmd-B-persisted');
      const idxFinal = settledTexts.indexOf('final answer');
      expect(idxThought).toBeGreaterThan(-1);
      expect(idxThought).toBeLessThan(idxDistinctProse);
      expect(idxDistinctProse).toBeLessThan(idxCmdP);
      expect(idxCmdP).toBeLessThan(idxWorking);
      expect(idxCommentary).toBeLessThan(idxCmdA);
      expect(idxCmdA).toBeLessThan(idxWorking);
      expect(idxWorking).toBeLessThan(idxCmdB);
      expect(idxCmdB).toBeLessThan(idxFinal);

      // Case D1: Both history reads can include the fast job. Only its server-side pre-run baseline is authoritative.
      const stalledResolvers = new Map<string, () => void>();
      const sessionFetchCounts = new Map<string, number>();
      const firstFetchMessages = new Map<string, AgentTranscriptMessage[] | 'fail'>([
        [
          'sess-3',
          [
            { id: 'f1', role: 'user', text: 'fast prompt' },
            { id: 'f2', role: 'assistant', text: 'fast reply' },
          ],
        ],
        [
          'sess-4',
          [
            { id: 'older1', role: 'user', text: 'older prompt' },
            { id: 'older2', role: 'assistant', text: 'older reply' },
          ],
        ],
        ['sess-5', 'fail'],
      ]);
      const origFetch = (root as any).get('connection').fetch;
      (root as any).get('connection').fetch = async (path: string, init?: RequestInit) => {
        if (path === WEB_ROUTES.sessionMessages) {
          const sid = requestField(init, 'sessionId');
          const scripted = firstFetchMessages.get(sid);
          if (scripted !== undefined) {
            const count = (sessionFetchCounts.get(sid) ?? 0) + 1;
            sessionFetchCounts.set(sid, count);
            if (count > 1) return origFetch(path, init);
            await new Promise<void>((resolve) => {
              stalledResolvers.set(sid, resolve);
              init?.signal?.addEventListener('abort', () => resolve(), { once: true });
            });
            if (scripted === 'fail') {
              return { ok: false, status: 500, json: async () => ({ ok: false, error: 'temporary history error' }) };
            }
            return { ok: true, status: 200, json: async () => ({ ok: true, value: { messages: scripted } }) };
          }
        }
        return origFetch(path, init);
      };
      currentJob = {
        id: 'job-4',
        agentId: 'hermes-remote',
        sessionId: 'sess-3',
        prompt: 'fast prompt',
        status: 'running',
        createdAt: 6000,
        updatedAt: 6000,
        text: '',
        timeline: [],
        historyBaseline: { length: 0 },
      };
      transcriptBySession.set('sess-3', [
        { id: 'f1', role: 'user', text: 'fast prompt' },
        { id: 'f2', role: 'assistant', text: 'fast reply' },
      ]);
      (findButton(settledTree, '助手设置')!.props.onClick as () => void)();
      const dash3 = await flush();
      (findButton(dash3, '对话')!.props.onClick as () => void)();
      const reopened3 = await flush();
      (findButton(reopened3, 'Live session 3')!.props.onClick as () => void)();
      // The adapter can already persist this turn while the last job poll still reports "running".
      renderNode(renderMain!());
      while (pendingEffects.length > 0) pendingEffects.shift()!();
      stalledResolvers.get('sess-3')?.();
      await flush();
      currentJob = {
        ...currentJob,
        status: 'completed',
        updatedAt: 7000,
        text: 'fast reply',
        timeline: [{ kind: 'text', text: 'fast reply' }],
      };
      await vi.advanceTimersByTimeAsync(450);
      const fastFreshTree = await flush();
      const fastFreshTexts = collectText(fastFreshTree);
      expect(sessionFetchCounts.get('sess-3')).toBeGreaterThanOrEqual(2);
      expect(fastFreshTexts.filter((t) => t === 'fast prompt')).toHaveLength(1);
      expect(fastFreshTexts.filter((t) => t === 'fast reply')).toHaveLength(1);

      // Case D2: History reads spanning an intervening turn cannot substitute for a missing pre-run baseline.
      currentJob = {
        id: 'job-5',
        agentId: 'hermes-remote',
        sessionId: 'sess-4',
        prompt: 'fast prompt',
        status: 'running',
        createdAt: 8000,
        updatedAt: 8000,
        text: '',
        timeline: [],
      };
      transcriptBySession.set('sess-4', [
        { id: 'old1', role: 'user', text: 'fast prompt' },
        { id: 'old2', role: 'assistant', text: 'fast reply' },
      ]);
      (findButton(fastFreshTree, '助手设置')!.props.onClick as () => void)();
      const dash4 = await flush();
      (findButton(dash4, '对话')!.props.onClick as () => void)();
      const reopened4 = await flush();
      (findButton(reopened4, 'Live session 4')!.props.onClick as () => void)();
      renderNode(renderMain!());
      while (pendingEffects.length > 0) pendingEffects.shift()!();
      currentJob = {
        ...currentJob,
        status: 'completed',
        updatedAt: 9000,
        text: 'fast reply',
        timeline: [{ kind: 'text', text: 'fast reply' }],
      };
      await vi.advanceTimersByTimeAsync(450);
      stalledResolvers.get('sess-4')?.();
      const fastStaleTree = await flush();
      const fastStaleTexts = collectText(fastStaleTree);
      expect(sessionFetchCounts.get('sess-4')).toBeGreaterThanOrEqual(2);
      expect(fastStaleTexts.filter((t) => t === 'fast prompt')).toHaveLength(2);
      expect(fastStaleTexts.filter((t) => t === 'fast reply')).toHaveLength(2);

      // Case D3 (Failed run with same prompt and no reply, unbaselined because Fetch 1 failed):
      // must NOT attach the previous successful answer `[old1, old2]` to the failed run.
      currentJob = {
        id: 'job-6',
        agentId: 'hermes-remote',
        sessionId: 'sess-5',
        prompt: 'fast prompt',
        status: 'running',
        createdAt: 10_000,
        updatedAt: 10_000,
        text: '',
        timeline: [],
      };
      transcriptBySession.set('sess-5', [
        { id: 'old1', role: 'user', text: 'fast prompt' },
        { id: 'old2', role: 'assistant', text: 'fast reply' },
      ]);
      (findButton(fastStaleTree, '助手设置')!.props.onClick as () => void)();
      const dash5 = await flush();
      (findButton(dash5, '对话')!.props.onClick as () => void)();
      const reopened5 = await flush();
      (findButton(reopened5, 'Live session 5')!.props.onClick as () => void)();
      renderNode(renderMain!());
      while (pendingEffects.length > 0) pendingEffects.shift()!();
      currentJob = {
        ...currentJob,
        status: 'failed',
        updatedAt: 11_000,
        text: '',
        error: 'Gateway error',
        timeline: [],
      };
      await vi.advanceTimersByTimeAsync(450);
      stalledResolvers.get('sess-5')?.();
      const failedRunTree = await flush();
      const failedRunTexts = collectText(failedRunTree);
      expect(failedRunTexts.filter((t) => t === 'fast prompt')).toHaveLength(2);
      expect(failedRunTexts.filter((t) => t === 'fast reply')).toHaveLength(1);
      expect(failedRunTexts.join('\n')).toContain('Gateway error');

      // Case E: Activity can outlive the answer's timeline entry. The retained reply remains visible.
      localJob = {
        id: 'own-job',
        agentId: 'hermes-remote',
        sessionId: 'sess-5',
        prompt: 'local prompt',
        status: 'running',
        sequence: 1,
        createdAt: 12_000,
        updatedAt: 12_000,
        historyBaseline: { length: 2, lastId: 'old2' },
        text: 'retained local reply',
        timeline: [{ kind: 'thought', text: 'remaining activity' }],
      };
      let finishAsk!: () => void;
      delayedAsk = new Promise((resolve) => {
        finishAsk = resolve;
      });
      const composer = (tree: unknown) => findNode(tree, (node) => node.type === 'textarea')!;
      (composer(failedRunTree).props.onInput as (e: unknown) => void)({ target: { value: localJob.prompt } });
      const sendForm = findNode(await flush(), (node) => node.props.className === 'dk-chat-form')!;
      const submitForm = () => (sendForm.props.onSubmit as (e: unknown) => void)({ preventDefault() {} });
      submitForm();
      submitForm();
      const pending = await flush();
      expect(composer(pending).props.value).toBe('');
      expect(collectText(pending)).toContain(localJob.prompt);
      expect(submissionIds).toHaveLength(1);
      finishAsk();
      delayedAsk = undefined;
      const interrupted = await flush();
      expect(composer(interrupted).props.value).toBe(localJob.prompt);
      (findButton(interrupted, '重试发送')!.props.onClick as () => void)();
      const ownTree = await flush();
      expect(submissionIds).toEqual([expect.any(String), submissionIds[0]]);
      expect(collectText(ownTree).filter((text) => text === localJob?.prompt)).toHaveLength(1);
      expect(collectText(ownTree)).toContain('retained local reply');
      expect(collectText(ownTree)).toContain('remaining activity');

      // The next job starts in the same millisecond and carries a fresh anchor after the local turn.
      localJob = { ...localJob, status: 'cancelled' };
      currentJob = {
        id: 'next-job',
        agentId: 'hermes-remote',
        sessionId: 'sess-5',
        prompt: 'remote prompt',
        status: 'running',
        sequence: 2,
        createdAt: 12_000,
        updatedAt: 12_000,
        historyBaseline: { length: 4, lastId: 'own2' },
        text: 'remote reply',
      };
      transcriptBySession.set('sess-5', [
        ...transcriptBySession.get('sess-5')!,
        { id: 'own1', role: 'user', text: localJob.prompt },
        { id: 'own2', role: 'assistant', text: localJob.text },
      ]);
      await vi.advanceTimersByTimeAsync(450);
      const observedTree = await flush();
      const observedTexts = collectText(observedTree);
      expect(observedTexts.filter((t) => t === 'local prompt')).toHaveLength(1);
      expect(observedTexts.filter((t) => t === 'retained local reply')).toHaveLength(1);
      expect(observedTexts).toContain('remaining activity');
      expect(observedTexts).toContain('remote reply');
      expect(observedTexts.indexOf('retained local reply')).toBeLessThan(observedTexts.indexOf('remote prompt'));

      currentJob = { ...currentJob, status: 'completed', updatedAt: 15_000 };
      transcriptBySession.set('sess-5', [
        ...transcriptBySession.get('sess-5')!,
        { id: 'remote1', role: 'user', text: currentJob.prompt },
        { id: 'remote2', role: 'assistant', text: currentJob.text },
      ]);
      await vi.advanceTimersByTimeAsync(450);
      const finishedTree = await flush();
      settledJobs.push(currentJob, localJob);

      // Case F: A partial answer stays below its persisted prompt when the next prompt is already in history.
      localJob = {
        id: 'partial-job',
        agentId: 'hermes-remote',
        sessionId: 'sess-5',
        prompt: 'partial prompt',
        status: 'running',
        createdAt: 16_000,
        updatedAt: 16_000,
        historyBaseline: { length: 6, lastId: 'remote2' },
        text: 'partial reply',
      };
      await submit(finishedTree, localJob.prompt);
      localJob = { ...localJob, status: 'cancelled', updatedAt: 17_000 };
      currentJob = {
        ...currentJob,
        id: 'next-running-job',
        prompt: 'latest remote prompt',
        status: 'running',
        createdAt: 18_000,
        updatedAt: 18_000,
        historyBaseline: { length: 7, lastId: 'partial1' },
        text: '',
      };
      transcriptBySession.set('sess-5', [
        ...transcriptBySession.get('sess-5')!,
        { id: 'partial1', role: 'user', text: localJob.prompt },
        { id: 'latest1', role: 'user', text: currentJob.prompt },
      ]);
      await vi.advanceTimersByTimeAsync(450);
      const nextTexts = collectText(await flush());
      expect(nextTexts.filter((t) => t === 'local prompt')).toHaveLength(1);
      expect(nextTexts.filter((t) => t === 'partial prompt')).toHaveLength(1);
      expect(nextTexts.filter((t) => t === 'latest remote prompt')).toHaveLength(1);
      expect(nextTexts.indexOf('partial prompt')).toBeLessThan(nextTexts.indexOf('partial reply'));
      expect(nextTexts.indexOf('partial reply')).toBeLessThan(nextTexts.indexOf('latest remote prompt'));

      fixtureHistory = false;
      currentJob = {
        id: 'release-job',
        agentId: 'hermes-remote',
        sessionId: 'sess-release',
        prompt: 'Disconnected prompt',
        status: 'cancelled',
        remoteStop: 'unconfirmed',
        createdAt: 19_000,
        updatedAt: 19_000,
        text: '',
      };
      const beforeRelease = await flush();
      (findButton(beforeRelease, 'Unconfirmed Paseo session')!.props.onClick as () => void)();
      const unconfirmed = await flush();
      expect(localReleaseRequests).toBe(0);
      expect(findButton(unconfirmed, '停止')).toBeDefined();
      expect(collectText(unconfirmed)).toContain('原远端任务可能仍在运行。');
      const input = findNode(unconfirmed, (vnode) => vnode.type === 'textarea')!;
      (input.props.onInput as (event: { target: { value: string } }) => void)({ target: { value: 'Next prompt' } });
      const sendButton = (tree: unknown) =>
        findNode(tree, (vnode) => vnode.type === 'button' && vnode.props.type === 'submit');
      const withInput = await flush();
      expect(sendButton(withInput)?.props.disabled).toBe(true);
      (findButton(withInput, '释放本地会话')!.props.onClick as () => void)();
      const released = await flush();
      expect(localReleaseRequests).toBe(1);
      expect(collectText(released)).toContain('本地会话已释放，远端停止尚未确认');
      expect(collectText(released)).not.toContain('已停止');
      expect(findButton(released, '停止')).toBeUndefined();
      expect(findButton(released, '释放本地会话')).toBeUndefined();
      expect(sendButton(released)?.props.disabled).toBe(false);

      currentJob = {
        ...currentJob,
        id: 'confirmed-stop-job',
        sessionId: 'sess-stop',
        remoteStop: 'unconfirmed',
        updatedAt: currentJob.updatedAt + 1,
      };
      (findButton(await flush(), 'Externally stopped Paseo session')!.props.onClick as () => void)();
      const externalUnconfirmed = await flush();
      const externalInput = findNode(externalUnconfirmed, (vnode) => vnode.type === 'textarea')!;
      (externalInput.props.onInput as (event: { target: { value: string } }) => void)({
        target: { value: 'Next prompt after confirmation' },
      });
      const externalWithInput = await flush();
      expect(collectText(externalWithInput)).toContain('尚未确认远端任务已停止');
      expect(sendButton(externalWithInput)?.props.disabled).toBe(true);
      currentJob = { ...currentJob, remoteStop: undefined, updatedAt: currentJob.updatedAt + 1 };
      const confirmed = await flush();
      expect(collectText(confirmed)).toContain('已停止');
      expect(collectText(confirmed)).not.toContain('尚未确认远端任务已停止');
      expect(findButton(confirmed, '释放本地会话')).toBeUndefined();
      expect(findButton(confirmed, 'Externally stopped Paseo session')?.props['aria-current']).toBe('true');
      expect(sendButton(confirmed)?.props.disabled).toBe(false);
      expect(confirmedStopJobReads).toBe(0);
      expect(localReleaseRequests).toBe(1);

      // Paseo can still require approval after a local disconnect.
      fixtureHistory = true;
      transcriptBySession.set('sess-hermes-release', []);
      currentJob = {
        id: 'hermes-release-job',
        agentId: 'hermes-remote',
        sessionId: 'sess-hermes-release',
        prompt: 'Stuck Hermes prompt',
        status: 'cancelled',
        remoteStop: 'unconfirmed',
        createdAt: 20_000,
        updatedAt: 20_000,
        text: '',
      };
      (findButton(await flush(), 'Unconfirmed Hermes session')!.props.onClick as () => void)();
      const hermesUnconfirmed = await flush();
      expect(collectText(hermesUnconfirmed)).toContain('此会话正在等待审批，请在 Paseo 中查看并决定。');
      expect(findButton(hermesUnconfirmed, '释放本地会话')).toBeDefined();
      (findButton(hermesUnconfirmed, '释放本地会话')!.props.onClick as () => void)();
      const hermesReleased = await flush();
      expect(localReleaseRequests).toBe(2);
      expect(collectText(hermesReleased)).toContain('本地会话已释放，远端停止尚未确认');

      // Queue follow-up messages while a turn is running and remove queued items
      transcriptBySession.set('sess-queue', []);
      currentJob = {
        id: 'queue-running-job',
        agentId: 'hermes-remote',
        sessionId: 'sess-queue',
        prompt: 'Running turn',
        status: 'running',
        createdAt: 21_000,
        updatedAt: 21_000,
        text: 'working...',
      };
      localJob = {
        id: 'queued-followup-job',
        agentId: 'hermes-remote',
        sessionId: 'sess-queue',
        prompt: 'Follow-up queued message',
        status: 'queued',
        queued: true,
        createdAt: 21_100,
        updatedAt: 21_100,
        text: '',
      };
      localJobSubmitted = false;
      (findButton(await flush(), 'Queued chat session')!.props.onClick as () => void)();
      const queueSession = await flush();
      const queueInput = findNode(queueSession, (vnode) => vnode.type === 'textarea')!;
      (queueInput.props.onInput as (event: { target: { value: string } }) => void)({
        target: { value: 'Follow-up queued message' },
      });
      const queueWithInput = await flush();
      expect(sendButton(queueWithInput)?.props.disabled).toBe(false);
      expect(sendButton(queueWithInput)?.props['aria-label']).toBe('加入队列');
      const queueForm = findNode(queueWithInput, (vnode) => vnode.type === 'form')!;
      (queueForm.props.onSubmit as (event: { preventDefault(): void }) => void)({ preventDefault() {} });
      const withQueuedBar = await flush();
      expect(collectText(withQueuedBar)).toContain('待发送队列 (1)');
      expect(collectText(withQueuedBar)).toContain('Follow-up queued message');
      expect(findButton(withQueuedBar, '移除')).toBeDefined();
      (findButton(withQueuedBar, '移除')!.props.onClick as () => void)();
      const afterRemove = await flush();
      expect(collectText(afterRemove)).not.toContain('待发送队列 (1)');

      // Re-queue a follow-up and verify it transitions from queue to active reply once the running turn finishes
      localJob = {
        id: 'queued-followup-job-2',
        agentId: 'hermes-remote',
        sessionId: 'sess-queue',
        prompt: 'Second queued message',
        status: 'queued',
        queued: true,
        createdAt: 21_200,
        updatedAt: 21_200,
        text: '',
      };
      localJobSubmitted = false;
      const queueInput2 = findNode(afterRemove, (vnode) => vnode.type === 'textarea')!;
      (queueInput2.props.onInput as (event: { target: { value: string } }) => void)({
        target: { value: 'Second queued message' },
      });
      const queueWithInput2 = await flush();
      (
        findNode(queueWithInput2, (vnode) => vnode.type === 'form')!.props.onSubmit as (event: {
          preventDefault(): void;
        }) => void
      )({ preventDefault() {} });
      const externalQueued = {
        ...localJob,
        id: 'external-queued-followup',
        prompt: 'Queued in another tab',
        createdAt: 21_201,
        updatedAt: 21_201,
      };
      settledJobs.push(externalQueued);
      const withQueuedBar2 = await flush();
      expect(collectText(withQueuedBar2)).toContain('待发送队列 (2)');
      currentJob = { ...currentJob, status: 'completed', text: 'first done', updatedAt: 21_300 };
      localJob = { ...localJob, status: 'running', queued: undefined, text: 'second streaming', updatedAt: 21_400 };
      settledJobs[settledJobs.indexOf(externalQueued)] = {
        ...externalQueued,
        queued: undefined,
        status: 'failed',
        wasQueued: true,
        error: 'The gateway failed before writing history',
        updatedAt: 21_401,
      };
      let finishQueueHistory!: (messages: AgentTranscriptMessage[]) => void;
      queueHistory = new Promise<AgentTranscriptMessage[]>((resolve) => {
        finishQueueHistory = resolve;
      });
      settledJobs.unshift({
        ...externalQueued,
        id: 'fast-completed-followup',
        prompt: 'Fast queued message',
        status: 'completed',
        queued: undefined,
        wasQueued: true,
        historyBaseline: { length: 2, lastId: 'unanchored-assistant' },
        createdAt: 21_402,
        updatedAt: 21_403,
        text: 'Fast queued reply',
      });
      settledJobs.push({
        ...externalQueued,
        id: 'completed-without-baseline',
        prompt: 'Queued without baseline',
        status: 'completed',
        queued: undefined,
        wasQueued: true,
        createdAt: 21_401,
        updatedAt: 21_402,
        text: 'Unanchored queued reply',
      });
      (findButton(withQueuedBar2, '移除')!.props.onClick as () => void)();
      const staleRemoval = await flush();
      expect(collectText(staleRemoval)).toContain('The message is no longer queued');
      expect(collectText(staleRemoval).join(' ')).toContain('The gateway failed before writing history');
      expect(collectText(staleRemoval)).toContain('Fast queued reply');
      finishQueueHistory([
        { id: 'unanchored-user', role: 'user', text: 'Queued without baseline' },
        { id: 'unanchored-assistant', role: 'assistant', text: 'Unanchored queued reply' },
        { id: 'fast-user', role: 'user', text: 'Fast queued message' },
        { id: 'fast-assistant', role: 'assistant', text: 'Fast queued reply', thought: 'Persisted queued thought' },
        { id: 'later-user', role: 'user', text: 'Later external turn' },
        { id: 'later-assistant', role: 'assistant', text: 'Later external reply' },
      ]);
      await vi.advanceTimersByTimeAsync(450);
      const promoted = await flush();
      expect(collectText(promoted)).not.toContain('待发送队列 (1)');
      expect(collectText(promoted)).toContain('second streaming');
      expect(collectText(promoted)).toContain('Persisted queued thought');
      expect(collectText(promoted)).toContain('Later external reply');
      expect(collectText(promoted).filter((text) => text === 'Fast queued reply')).toHaveLength(1);
      expect(collectText(promoted).filter((text) => text === 'Unanchored queued reply')).toHaveLength(1);
    } finally {
      try {
        try {
          for (const cleanup of cleanups) cleanup();
        } finally {
          await dispose?.();
        }
      } finally {
        vi.useRealTimers();
        mod._load = origLoad;
      }
    }
  });
});
