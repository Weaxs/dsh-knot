import { beforeEach, describe, expect, it, vi } from 'vitest';
import { PaseoAdapter } from '../src/adapters/paseo.js';
import { runDoctor } from '../src/doctor.js';
import { AgentManager } from '../src/manager.js';

const sdk = vi.hoisted(() => ({
  daemon: {
    connect: vi.fn(),
    subscribeConnectionStatus: vi.fn(),
    createAgent: vi.fn(),
    cancelAgent: vi.fn(),
    respondToPermissionAndWait: vi.fn(),
    close: vi.fn(),
  },
  agent: {
    refresh: vi.fn(),
    send: vi.fn(),
    timeline: { subscribe: vi.fn(), refetch: vi.fn() },
  },
  snapshot: vi.fn(),
  subscribeProviders: vi.fn(),
  list: vi.fn(),
  dispose: vi.fn(),
}));

vi.mock('@getpaseo/client', () => ({
  createPaseoApi: () => ({
    agents: { ref: () => sdk.agent, list: sdk.list },
    providers: { snapshot: sdk.snapshot, subscribe: sdk.subscribeProviders },
    dispose: sdk.dispose,
  }),
}));
vi.mock('@getpaseo/client/internal/daemon-client', () => ({
  DaemonClient: class {
    constructor() {
      Object.assign(this, sdk.daemon);
    }
  },
}));

describe('Paseo adapter', () => {
  let adapter: PaseoAdapter;
  let emit: (update: unknown) => void;
  let disconnect: () => void;
  const config = {
    id: 'agent',
    kind: 'paseo',
    transport: 'local',
    paseoProvider: 'fixture',
    dshCwd: '/tmp',
    token: 'fixture-password',
  } as const;
  const idleAgent = {
    provider: 'fixture',
    labels: { 'dsh-knot': 'agent' },
    pendingPermissions: [],
    status: 'idle',
  };

  beforeEach(() => {
    vi.resetAllMocks();
    sdk.subscribeProviders.mockReturnValue(vi.fn());
    sdk.daemon.subscribeConnectionStatus.mockImplementation((listener) => {
      disconnect = () => listener({ status: 'disconnected' });
      return () => {};
    });
    sdk.agent.timeline.subscribe.mockImplementation((listener) => {
      emit = (event) => listener({ event });
      return Object.assign(() => {}, { ready: Promise.resolve() });
    });
    sdk.agent.refresh.mockResolvedValue({ agent: idleAgent });
    sdk.daemon.respondToPermissionAndWait.mockResolvedValue(undefined);
    adapter = new PaseoAdapter(config.id, config);
  });

  it('accepts a cold provider as soon as it is ready even while another provider is loading', async () => {
    const unsubscribe = vi.fn();
    const slow = { provider: 'slow', enabled: true, status: 'loading' };
    sdk.subscribeProviders.mockImplementation((handler) => {
      handler({ cwd: '/tmp', entries: [{ provider: 'fixture', enabled: true, status: 'ready' }, slow] });
      handler({ cwd: '/unrelated', entries: [slow] });
      return unsubscribe;
    });
    sdk.snapshot.mockResolvedValue({
      cwd: '/tmp',
      entries: [{ provider: 'fixture', enabled: true, status: 'loading' }, slow],
    });
    try {
      await expect(adapter.health()).resolves.toMatchObject({ ok: true });
      expect(unsubscribe).toHaveBeenCalledOnce();
    } finally {
      await adapter.close();
    }
  });

  it('lists the ready provider while another provider is loading', async () => {
    sdk.snapshot.mockResolvedValue({
      entries: [
        { provider: 'fixture', label: 'Test provider', enabled: true, status: 'ready' },
        { provider: 'slow', enabled: true, status: 'loading' },
      ],
    });
    try {
      await expect(adapter.listProviders()).resolves.toEqual([{ id: 'fixture', label: 'Test provider' }]);
      await expect(adapter.listProviders(undefined, '/tmp', { includePending: true })).resolves.toContainEqual({
        id: 'slow',
        label: 'slow',
        loading: true,
      });
      await expect(adapter.health()).resolves.toMatchObject({ ok: true, provider: 'fixture' });
    } finally {
      await adapter.close();
    }
  });

  it('distinguishes a slow provider from an unreachable daemon', async () => {
    const manager = new AgentManager([{ ...config, connectTimeoutMs: 100 }], 1000, () => adapter);
    sdk.snapshot.mockResolvedValue({
      cwd: '/tmp',
      entries: [{ provider: 'fixture', enabled: true, status: 'loading' }],
    });
    try {
      await runDoctor(manager);
      manager.recordConnection(adapter);
      expect(manager.list()[0]?.connection).toMatchObject({
        status: 'error',
        error: expect.stringContaining('still starting'),
      });
      sdk.snapshot.mockResolvedValue({
        cwd: '/tmp',
        entries: [{ provider: 'fixture', enabled: true, status: 'ready' }],
      });
      await runDoctor(manager);
      expect(manager.list()[0]?.connection.status).toBe('connected');
    } finally {
      await manager.close();
    }
  });

  it('shows the only provider while it starts without waiting for discovery', async () => {
    sdk.snapshot.mockResolvedValue({ entries: [{ provider: 'dsh', enabled: true, status: 'loading' }] });
    try {
      expect(await adapter.listProviders(AbortSignal.timeout(200), '/tmp', { includePending: true })).toEqual([
        { id: 'dsh', label: 'dsh', loading: true },
      ]);
    } finally {
      await adapter.close();
    }
  });

  it('recovers message ids, bounded thoughts, redacted tools and errors', async () => {
    sdk.agent.timeline.refetch.mockResolvedValue({
      agentId: 's',
      epoch: 'e',
      entries: [
        { seqStart: 1, item: { type: 'user_message', text: 'first', clientMessageId: 'sent' } },
        { seqStart: 2, item: { type: 'reasoning', text: 'x'.repeat(16001) } },
        {
          seqStart: 3,
          item: {
            type: 'tool_call',
            callId: 'call',
            name: 'shell',
            status: 'failed',
            detail: { type: 'shell', command: 'echo fixture-password' },
          },
        },
        { seqStart: 4, item: { type: 'error', message: 'denied fixture-password' } },
        { seqStart: 5, item: { type: 'assistant_message', text: `${'x'.repeat(2000001)} done` } },
      ],
    });
    try {
      const { messages } = await adapter.getMessagePage('s');
      expect(messages[0]).toMatchObject({ remoteMessageId: 'sent', text: 'first' });
      expect(messages[1]?.thought?.length).toBeLessThanOrEqual(16000);
      expect(messages[2]?.tools?.[0]?.inputPreview).toContain('echo');
      expect(messages[3]?.error).toContain('denied');
      expect(messages[4]?.text.length).toBeLessThanOrEqual(2000000);
      expect(messages[4]?.text.endsWith(' done')).toBe(true);
      sdk.agent.refresh.mockResolvedValue({ agent: { ...idleAgent, pendingPermissions: [{ id: 'waiting' }] } });
      expect(await adapter.getMessagePage('s')).toMatchObject({ running: true, awaitingApproval: true });
      expect(JSON.stringify(messages).includes('fixture-password')).toBe(false);
    } finally {
      await adapter.close();
    }
  });

  it('keeps partial output but cancels queued prompts when the owned turn fails', async () => {
    sdk.agent.timeline.refetch.mockResolvedValue({ agentId: 's', entries: [], epoch: 'e' });
    sdk.agent.send.mockImplementation((_text, { messageId }) => {
      emit({ type: 'timeline', turnId: 'ours', item: { type: 'user_message', clientMessageId: messageId } });
      emit({ type: 'timeline', turnId: 'ours', item: { type: 'assistant_message', text: 'partial output' } });
    });
    const manager = new AgentManager([config], 10000, () => adapter);
    try {
      const job = manager.start(config.id, 'begin', 's');
      await vi.waitFor(() => expect(job.text).toBe('partial output'));
      const queued = manager.start(config.id, 'next', 's', undefined, true, undefined, true);
      emit({ type: 'turn_completed', turnId: 'previous' });
      emit({ type: 'turn_failed', turnId: 'ours', error: 'model connection timed out (ECONNREFUSED)' });
      await vi.waitFor(() => expect(job.status).toBe('failed'));
      expect(job.text).toBe('partial output');
      expect(job.remoteMessageId).toBe(sdk.agent.send.mock.calls[0]?.[1].messageId);
      expect(queued.status).toBe('cancelled');
      expect(sdk.agent.send).toHaveBeenCalledOnce();
      expect(manager.list()[0]?.connection.status).toBe('connected');
    } finally {
      await manager.close();
    }
  });

  it('distinguishes daemon socket failures from a model failure', async () => {
    sdk.daemon.connect.mockRejectedValueOnce(new Error('Transport closed (code 1006)'));
    const manager = new AgentManager([config], 10000, () => adapter);
    try {
      const job = await manager.wait(manager.start(config.id, 'first', undefined).id);
      expect(job.status).toBe('failed');
      expect(manager.list()[0]?.connection.status).toBe('error');
    } finally {
      await manager.close();
    }
  });

  it('passes the session cursor and filters foreign providers on later pages', async () => {
    sdk.list.mockResolvedValue({
      entries: [
        { agent: { ...idleAgent, id: 'a', status: 'running' } },
        { agent: { ...idleAgent, provider: 'other', id: 'b' } },
      ],
      pageInfo: { nextCursor: 'third' },
    });
    const page = await adapter.listSessionPage('second');
    expect(page.next).toBe('third');
    expect(page.sessions).toMatchObject([{ id: 'a', running: true }]);
    expect(sdk.list).toHaveBeenCalledWith(expect.objectContaining({ page: { limit: 100, cursor: 'second' } }));
    await adapter.close();
  });

  it('reads owned history with stable ids and rejects foreign sessions before fetching', async () => {
    sdk.agent.timeline.refetch.mockResolvedValue({
      agentId: 's',
      epoch: 'e',
      hasOlder: true,
      startCursor: { epoch: 'e', seq: 7 },
      entries: [
        { seqStart: 7, item: { type: 'user_message', text: 'first' } },
        { seqStart: 8, item: { type: 'reasoning', text: 'thinking' } },
        { seqStart: 9, item: { type: 'assistant_message', text: 'answer' } },
      ],
    });
    const page = await adapter.getMessagePage('s');
    expect(page.messages.map((m) => m.id)).toEqual(['e:7', 'e:8', 'e:9']);
    expect(page.messages[1]?.thought).toBe('thinking');
    await adapter.getMessagePage('s', page.before);
    expect(sdk.agent.timeline.refetch).toHaveBeenLastCalledWith(
      expect.objectContaining({ direction: 'before', cursor: { epoch: 'e', seq: 7 } }),
    );
    sdk.agent.refresh.mockResolvedValue({ agent: { ...idleAgent, labels: {} } });
    await expect(adapter.getMessagePage('s')).rejects.toThrow('Unknown Knot');
    expect(sdk.agent.timeline.refetch).toHaveBeenCalledTimes(2);
    await adapter.close();
  });

  it('releases a cancelled session list even when the SDK request is still pending', async () => {
    const controller = new AbortController();
    sdk.list.mockImplementation(() => {
      queueMicrotask(() => controller.abort(new Error('Cancelled by caller')));
      return new Promise(() => {});
    });
    try {
      await expect(adapter.listSessions(controller.signal)).rejects.toThrow('Cancelled by caller');
    } finally {
      await adapter.close();
    }
  });

  it('ignores unrelated events and confirms only the owned turn after a stop', async () => {
    const stream = adapter.prompt(undefined, 'hello')[Symbol.asyncIterator]();
    try {
      const { value } = await stream.next();
      const id = value.sessionId;
      expect(sdk.daemon.createAgent).toHaveBeenCalledWith(
        expect.objectContaining({ agentId: id, provider: 'fixture', labels: { 'dsh-knot': 'agent' } }),
      );
      sdk.agent.send.mockImplementation((_text, { messageId }) => {
        emit({ type: 'turn_completed', turnId: 'other' });
        emit({ type: 'timeline', turnId: 'ours', item: { type: 'user_message', clientMessageId: messageId } });
        emit({ type: 'timeline', turnId: 'other', item: { type: 'assistant_message', text: 'unrelated' } });
        emit({ type: 'timeline', turnId: 'ours', item: { type: 'assistant_message', text: 'hello back' } });
      });
      await expect(stream.next()).resolves.toMatchObject({ value: { type: 'text', text: 'hello back' } });
      const terminal = adapter.promptTerminalForCancel(id);
      expect(terminal).toBeDefined();

      sdk.agent.refresh.mockResolvedValue({ agent: { ...idleAgent, activeTurn: { turnId: 'ours' } } });
      sdk.daemon.cancelAgent.mockImplementation(() => {
        emit({ type: 'turn_canceled', turnId: 'ours' });
      });
      await adapter.cancel(id);
      await expect(terminal).resolves.toBeUndefined();
      expect(sdk.daemon.cancelAgent).toHaveBeenCalledWith(id);
      await expect(stream.next()).resolves.toMatchObject({ value: { type: 'final', stopReason: 'cancelled' } });
      await expect(stream.next()).resolves.toMatchObject({ done: true });
      expect(adapter.isSessionBusy(id)).toBe(false);
    } finally {
      await adapter.close();
      await stream.return?.();
    }
  });

  it('skips a stop when the owned turn completed during the agent refresh', async () => {
    const stream = adapter.prompt(undefined, 'hello')[Symbol.asyncIterator]();
    try {
      const { value } = await stream.next();
      sdk.agent.send.mockImplementation((_text, { messageId }) => {
        emit({ type: 'timeline', turnId: 'ours', item: { type: 'user_message', clientMessageId: messageId } });
        emit({ type: 'timeline', turnId: 'ours', item: { type: 'assistant_message', text: 'hello back' } });
      });
      await stream.next();
      sdk.agent.refresh.mockImplementation(() => {
        emit({ type: 'turn_completed', turnId: 'ours' });
        return { agent: { ...idleAgent, activeTurn: { turnId: 'ours' } } };
      });
      await adapter.cancel(value.sessionId);
      expect(sdk.daemon.cancelAgent).not.toHaveBeenCalled();
      await expect(stream.next()).resolves.toMatchObject({ value: { type: 'final', stopReason: 'end_turn' } });
    } finally {
      await adapter.close();
      await stream.return?.();
    }
  });

  it('resends an unanswered question after the caller cancels and the first send fails', async () => {
    const stream = adapter.prompt(undefined, 'hello')[Symbol.asyncIterator]();
    try {
      const { value } = await stream.next();
      sdk.agent.send.mockImplementation((_text, { messageId }) => {
        emit({ type: 'timeline', turnId: 'ours', item: { type: 'user_message', clientMessageId: messageId } });
        emit({
          type: 'permission_requested',
          request: {
            id: 'question',
            kind: 'question',
            input: { questions: [{ header: 'Theme', question: 'Pick a theme', options: [{ label: 'Dark' }] }] },
          },
        });
      });
      await expect(stream.next()).resolves.toMatchObject({
        value: { type: 'approval', choices: [], questions: [{ text: 'Pick a theme', options: ['Dark'] }] },
      });
      const controller = new AbortController();
      let fail!: (error: Error) => void;
      sdk.daemon.respondToPermissionAndWait.mockImplementationOnce(
        () =>
          new Promise((_, reject) => {
            fail = reject;
            queueMicrotask(() => controller.abort(new Error('Caller cancelled')));
          }),
      );
      await expect(adapter.respond(value.sessionId, 'question', '["Dark"]', controller.signal)).rejects.toThrow(
        'Caller cancelled',
      );
      fail(new Error('No acknowledgement'));
      await vi.waitFor(async () => {
        await expect(adapter.respond(value.sessionId, 'question', '["Dark"]')).resolves.toBeUndefined();
      });
      expect(sdk.daemon.respondToPermissionAndWait).toHaveBeenLastCalledWith(
        value.sessionId,
        'question',
        { behavior: 'allow', updatedInput: { answers: { Theme: 'Dark' } } },
        15_000,
      );
      await expect(stream.next()).resolves.toMatchObject({ value: { type: 'approval', phase: 'end' } });
      emit({ type: 'turn_completed', turnId: 'ours' });
      await stream.next();
    } finally {
      await adapter.close();
      await stream.return?.();
    }
  });

  it.each([true, false])('recovers a disconnected job (original turn still active: %s)', async (stillActive) => {
    const manager = new AgentManager([config], 5_000, () => adapter);
    try {
      sdk.agent.send.mockImplementation((_text, { messageId }) => {
        emit({ type: 'timeline', turnId: 'ours', item: { type: 'user_message', clientMessageId: messageId } });
        disconnect();
      });
      const job = manager.start(config.id, 'hello', undefined);
      const failed = await manager.wait(job.id);
      expect(failed).toMatchObject({ status: 'failed', remoteStop: 'unconfirmed' });
      sdk.agent.refresh.mockResolvedValueOnce({
        agent: { ...idleAgent, activeTurn: { turnId: stillActive ? 'ours' : 'newer' } },
      });
      const recovered = await manager.cancel(job.id);
      expect(recovered.remoteStop).toBeUndefined();
      expect(sdk.daemon.cancelAgent).toHaveBeenCalledTimes(stillActive ? 1 : 0);
    } finally {
      await manager.close();
    }
  });

  it('keeps the oldest turn recoverable at capacity and frees slots on stop or release', async () => {
    const manager = new AgentManager([config], 5_000, () => adapter);
    try {
      sdk.agent.send.mockImplementation((_text, { messageId }) => {
        emit({ type: 'timeline', turnId: messageId, item: { type: 'user_message', clientMessageId: messageId } });
        disconnect();
      });
      const jobs = [];
      for (let index = 0; index < 32; index++) {
        const job = manager.start(config.id, 'hello', undefined);
        jobs.push(await manager.wait(job.id));
      }
      expect(jobs.every((job) => job.remoteStop === 'unconfirmed')).toBe(true);

      const overflow = manager.start(config.id, 'overflow', undefined);
      await expect(manager.wait(overflow.id)).resolves.toMatchObject({
        status: 'failed',
        error: 'Too many active or unconfirmed Paseo turns',
      });
      expect(sdk.daemon.createAgent).toHaveBeenCalledTimes(32);

      const [oldest, second] = jobs;
      expect(oldest?.sessionId).toBeDefined();
      expect(second?.sessionId).toBeDefined();
      expect(adapter.hasUnconfirmedTurn(oldest!.sessionId!)).toBe(true);
      const firstMessageId = sdk.agent.send.mock.calls[0]?.[1].messageId;
      sdk.agent.refresh.mockResolvedValueOnce({ agent: { ...idleAgent, activeTurn: { turnId: firstMessageId } } });
      const stopped = await manager.cancel(oldest!.id);
      expect(stopped.remoteStop).toBeUndefined();
      expect(sdk.daemon.cancelAgent).toHaveBeenCalledWith(oldest!.sessionId);

      const released = manager.releaseUnconfirmedStop(second!.id);
      expect(released.remoteStop).toBe('unconfirmed-released');
      expect(adapter.hasUnconfirmedTurn(second!.sessionId!)).toBe(false);

      for (let index = 0; index < 2; index++) {
        const job = manager.start(config.id, 'new turn', undefined);
        await expect(manager.wait(job.id)).resolves.toMatchObject({ remoteStop: 'unconfirmed' });
      }
      expect(sdk.daemon.createAgent).toHaveBeenCalledTimes(34);
    } finally {
      await manager.close();
    }
  });

  it('releases a message that the daemon accepts without starting a turn', async () => {
    adapter = new PaseoAdapter(config.id, { ...config, connectTimeoutMs: 50 });
    const stream = adapter.prompt(undefined, 'out-of-band command')[Symbol.asyncIterator]();
    try {
      const { value } = await stream.next();
      await expect(stream.next()).rejects.toThrow('without starting an observable turn');
      expect(adapter.isSessionBusy(value.sessionId)).toBe(false);
      expect(sdk.daemon.cancelAgent).not.toHaveBeenCalled();
    } finally {
      await adapter.close();
      await stream.return?.();
    }
  });

  it('releases a rejected submission and redacts the daemon password', async () => {
    sdk.agent.send.mockRejectedValue(new Error('Rejected fixture-password'));
    const stream = adapter.prompt(undefined, 'hello')[Symbol.asyncIterator]();
    try {
      const { value } = await stream.next();
      await expect(stream.next()).rejects.toThrow('Rejected [REDACTED]');
      expect(adapter.isSessionBusy(value.sessionId)).toBe(false);
      expect(sdk.daemon.cancelAgent).not.toHaveBeenCalled();
    } finally {
      await adapter.close();
      await stream.return?.();
    }
  });
});
