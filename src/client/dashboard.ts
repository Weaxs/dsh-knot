import type { ActivityFeed } from './activity.js';
import { connectionFields, isLoopbackEndpoint, withEndpoint } from './connection.js';
import { DICTS } from './locale.js';
import { makeRemoteChat } from './sessions.js';
import {
  type AgentFormState,
  type AgentSummary,
  ApiError,
  apiPost,
  type ChatPrimitives,
  type ClientContext,
  type ClientLocale,
  connectionError,
  type DoctorStep,
  errorMessage,
  formatDirectEndpoint,
  getClientService,
  isQueuedJob,
  isRunning,
  type JobSummary,
  type KnotState,
  makeIcons,
  type Network,
  needsApproval,
  networks,
  preferenceScope,
  type ReactModule,
  renderApprovalQuestions,
} from './shared.js';
export function makeDashboard(
  React: ReactModule,
  ctx: ClientContext,
  primitives: ChatPrimitives,
  activity: ActivityFeed,
) {
  const h = React.createElement;
  const icons = makeIcons(React);
  const Chat = makeRemoteChat(React, ctx, primitives);

  const sessions = new Map<string, string>();
  let lastScope = '';
  try {
    const saved = JSON.parse(localStorage.getItem('dsh-knot:last') ?? 'null');
    if (typeof saved?.scope === 'string' && typeof saved.session === 'string') {
      lastScope = saved.scope;
      sessions.set(lastScope, saved.session);
    }
  } catch {
    // Restricted webviews can still resume in memory.
  }

  return function KnotDashboard() {
    const locale = getClientService<ClientLocale>(ctx, 'locale');
    const initialLang = String(locale?.current ?? 'zh').startsWith('en') ? 'en' : 'zh-CN';
    const [lang, setLang] = React.useState<'zh-CN' | 'en'>(initialLang);
    const [state, setState] = React.useState<KnotState | null>(null);
    const [error, setError] = React.useState<string | null>(null);
    const [expandedDoctor, setExpandedDoctor] = React.useState<Record<string, boolean>>({});
    const [checkingDoctor, setCheckingDoctor] = React.useState(false);
    const [chatAgentId, setChatAgentId] = React.useState<string | null>(null);
    const firstOpen = React.useRef(true);
    const visible = React.useRef({ agentId: '', session: '' });
    const [toast, setToast] = React.useState<string | null>(null);
    const [form, setForm] = React.useState<AgentFormState | null>(null);
    const currentForm = React.useRef(form);
    currentForm.current = form;
    const [saving, setSaving] = React.useState(false);
    const [formError, setFormError] = React.useState('');
    const clearCatalog = () => {
      catalogRequest.current?.abort();
      setCatalog(null);
    };
    const closeForm = () => {
      if (!saving) {
        clearCatalog();
        setForm(null);
        setFormError('');
      }
    };
    const [visibleCatalog, setCatalog] = React.useState<{
      providers?: Array<{ id: string; label: string; loading?: boolean }>;
      error?: string;
    } | null>(null);
    const catalogRequest = React.useRef<AbortController | null>(null);
    const [deleteConfirmation, setDeleteConfirmation] = React.useState<string | null>(null);
    const formAddress = form?.endpoint.trim();
    const privateRoute = form && ['tailscale', 'headscale', 'wireguard'].includes(form.network);
    const remote =
      form && !form.source && form.transport === 'direct' && formAddress && !isLoopbackEndpoint(formAddress);
    const insecure = remote && !/^(?:https|wss):\/\//i.test(formAddress);
    const showEncryptedOverlay = insecure && privateRoute;
    const loading = Boolean(visibleCatalog && !visibleCatalog.providers && !visibleCatalog.error);
    const toastTimer = React.useRef<ReturnType<typeof setTimeout> | null>(null);
    const stateRequest = React.useRef(0);
    const hasRunningRef = React.useRef(false);
    const prior = React.useRef<KnotState | null>(null);
    const inSettings = React.useRef(false);
    inSettings.current = chatAgentId === '';

    const t = (key: string): string => DICTS[lang]?.[key] ?? DICTS.en?.[key] ?? key;

    const showToast = React.useCallback((message: string) => {
      if (toastTimer.current) clearTimeout(toastTimer.current);
      setToast(message);
      toastTimer.current = setTimeout(() => {
        toastTimer.current = null;
        setToast(null);
      }, 2400);
    }, []);

    React.useEffect(() => {
      return () => {
        catalogRequest.current?.abort();
        if (toastTimer.current) clearTimeout(toastTimer.current);
      };
    }, []);

    const refreshState = React.useCallback(async () => {
      const current = ++stateRequest.current;
      try {
        const { agentId, session } = visible.current;
        const previous = prior.current;
        const revision = previous?.agents.find((a) => a.id === agentId)?.revision;
        const selected =
          previous?.jobs.filter((j) => !j.summary && j.agentId === agentId && j.sessionId === session && j.version) ??
          [];
        const known = Object.fromEntries(selected.map((j) => [j.id, j.version]));
        const next = await apiPost<KnotState>(
          ctx,
          '/api/dsh-knot/state',
          { settings: inSettings.current, agentId, session, revision, known },
          15_000,
        );
        if (revision && next.agents.some((a) => a.id === agentId && a.revision === revision)) {
          next.jobs = next.jobs.map((j) =>
            j.summary ? (selected.find((k) => k.id === j.id && k.version === j.version) ?? j) : j,
          );
        }
        if (current !== stateRequest.current) return;
        activity.update(
          next.jobs.map((job) => ({
            id: job.id,
            status: job.status,
            approval: needsApproval(job),
            remoteStop: job.remoteStop,
          })),
        );
        for (const job of next.jobs) {
          if (job.agentId === visible.current.agentId && job.sessionId === visible.current.session)
            activity.unread.delete(job.id);
        }
        prior.current = next;
        setState(next);
        hasRunningRef.current = next.jobs.some((j) => j.status === 'running' || j.status === 'queued');
        setError(null);
      } catch (err) {
        if (current === stateRequest.current) setError(err instanceof Error ? err.message : String(err));
      }
    }, []);

    React.useEffect(() => {
      void refreshState();
      let timer: ReturnType<typeof setTimeout> | null = null;
      let cancelled = false;
      const schedule = () => {
        if (cancelled) return;
        timer = setTimeout(
          async () => {
            await refreshState();
            schedule();
          },
          typeof document !== 'undefined' && document.hidden ? 15000 : hasRunningRef.current ? 1500 : 5000,
        );
      };
      schedule();
      return () => {
        cancelled = true;
        stateRequest.current++;
        if (timer) clearTimeout(timer);
      };
    }, [refreshState]);

    React.useEffect(() => {
      if (chatAgentId === '') void refreshState();
    }, [chatAgentId, refreshState]);

    const runDoctorAll = async (onlyAgent?: string) => {
      setCheckingDoctor(true);
      try {
        const result = await apiPost<{ agents: Array<{ id: string; steps: DoctorStep[] }> }>(
          ctx,
          '/api/dsh-knot/doctor',
          onlyAgent ? { agent: onlyAgent } : {},
          30_000,
        );
        const nextOpen: Record<string, boolean> = {};
        for (const item of result.agents) {
          nextOpen[item.id] = !onlyAgent;
        }
        setExpandedDoctor((prev) => ({ ...prev, ...nextOpen }));
        await refreshState();
      } catch (err) {
        setError(errorMessage(err));
      } finally {
        setCheckingDoctor(false);
      }
    };

    const respondApproval = async (jobId: string, requestId: string, choice: string) => {
      try {
        await apiPost(ctx, '/api/dsh-knot/respond', { jobId, requestId, choice });
        await refreshState();
      } catch (err) {
        showToast(err instanceof Error ? err.message : String(err));
      }
    };

    const cancelJob = async (job: JobSummary) => {
      try {
        await apiPost(ctx, '/api/dsh-knot/cancel', {
          jobId: job.id,
          ...(isQueuedJob(job) ? { queuedOnly: true } : {}),
        });
      } catch (err) {
        showToast(err instanceof Error ? err.message : String(err));
      }
      await refreshState();
    };

    const toggleShare = async (sessionId?: string, allow?: boolean) => {
      try {
        await apiPost(ctx, '/api/dsh-knot/mcp-share', sessionId ? { sessionId, allow } : { retry: true });
      } catch (err) {
        showToast(err instanceof Error ? err.message : String(err));
      } finally {
        await refreshState();
      }
    };

    const openAddForm = (source?: AgentSummary) => {
      setFormError('');
      clearCatalog();
      setForm({
        network: 'direct',
        source,
        editing: false,
        hasToken: false,
        clearToken: false,
        id: '',
        kind: 'paseo',
        transport: 'direct',
        endpoint: '',
        encryptedOverlay: false,
        token: '',
        model: '',
        dshCwd: source?.dshCwd ?? '',
        paseoProvider: '',
      });
    };

    const openEditForm = (agent: AgentSummary) => {
      setFormError('');
      clearCatalog();
      const transport = agent.transport === 'local' ? 'local' : 'direct';
      setForm({
        network:
          agent.network ??
          (transport === 'local'
            ? 'local'
            : agent.host?.endsWith('.ts.net')
              ? 'tailscale'
              : agent.encryptedOverlay
                ? 'wireguard'
                : agent.tls
                  ? 'direct'
                  : 'lan'),
        editing: true,
        revision: agent.revision,
        hasToken: Boolean(agent.hasToken),
        clearToken: false,
        id: agent.id,
        kind: agent.kind,
        transport,
        endpoint: formatDirectEndpoint(agent),
        encryptedOverlay: agent.encryptedOverlay === true,
        token: '',
        model: agent.model ?? '',
        dshCwd: agent.dshCwd ?? '',
        paseoProvider: agent.paseoProvider ?? '',
      });
    };

    const loadPaseoProviders = async (candidate = form) => {
      if (!candidate) return;
      const form = candidate;
      setFormError('');
      catalogRequest.current?.abort();
      const request = new AbortController();
      catalogRequest.current = request;
      setCatalog({});
      try {
        const { providers } = await apiPost<{ providers: Array<{ id: string; label: string; loading?: boolean }> }>(
          ctx,
          '/api/dsh-knot/paseo-providers',
          {
            ...connectionFields(form),
            id: form.editing ? form.id.trim() : undefined,
            dshCwd: form.dshCwd.trim(),
          },
          35_000,
          request.signal,
        );
        if (!request.signal.aborted) {
          setCatalog({ providers });
          setForm((cur) => {
            if (cur !== form) return cur;
            if (cur.editing || cur.paseoProvider || providers.length !== 1 || providers[0]?.loading) return cur;
            return { ...cur, paseoProvider: providers[0]!.id, model: '' };
          });
        }
      } catch (error) {
        if (!request.signal.aborted) {
          setCatalog({ error: error instanceof Error ? error.message : String(error) });
        }
      }
    };

    const suggestedId = (form: AgentFormState) => {
      if (form.editing || form.manualId || !form.source) return form.id;
      const host = form.source.transport === 'local' ? 'local' : (form.source.host ?? 'paseo');
      const base = [host.slice(0, 42), form.paseoProvider.slice(0, 28)]
        .join('-')
        .replace(/[^a-zA-Z0-9._-]/g, '')
        .replace(/^[._-]+/, '');
      let id = base;
      for (let n = 2; agents.some((a) => a.id === id); n++) id = `${base}-${n}`;
      return id;
    };
    const saveAgentForm = async () => {
      if (!form || saving) return;
      setSaving(true);
      setFormError('');
      const savedId = suggestedId(form).trim();
      try {
        if (!form.editing && state?.agents.some((agent) => agent.id === savedId)) throw new Error(t('duplicateName'));
        const { agents } = await apiPost<{ agents: AgentSummary[] }>(
          ctx,
          '/api/dsh-knot/agent-save',
          {
            id: savedId,
            verify: true,
            revision: form.revision,
            confirmedJobIds: form.confirmedJobIds,
            peers: form.peers,
            create: !form.editing,
            network: form.network,
            ...connectionFields(form),
            kind: form.kind,
            model: form.model,
            dshCwd: form.dshCwd,
            paseoProvider: form.paseoProvider,
          },
          35_000,
        );
        stateRequest.current++;
        setState((prev) =>
          prev
            ? {
                ...prev,
                agents,
                jobs: prev.jobs.filter(
                  (job) =>
                    prev.agents.find((a) => a.id === job.agentId)?.revision ===
                    agents.find((a) => a.id === job.agentId)?.revision,
                ),
              }
            : prev,
        );
        clearCatalog();
        setForm(null);
        setChatAgentId(savedId);
      } catch (err) {
        const detail = errorMessage(err);
        const message = connectionError(detail, t);
        setFormError(
          err instanceof ApiError && err.step?.hint && message === detail
            ? [message, err.step.hint].join(' ')
            : message,
        );
      } finally {
        setSaving(false);
      }
    };

    const taskLabel = (job: JobSummary) =>
      h(
        'div',
        { key: job.id, className: 'dk-muted' },
        `${job.agentId} · ${job.status} · ${job.id.slice(-8)} · ${job.prompt?.slice(0, 60) ?? ''}`,
      );
    const removeAgent = async ({ id, revision }: AgentSummary, affected: JobSummary[], key: string) => {
      if (deleteConfirmation !== key) {
        setDeleteConfirmation(key);
        return;
      }
      setDeleteConfirmation(null);
      try {
        const { agents } = await apiPost<{ agents: AgentSummary[] }>(ctx, '/api/dsh-knot/agent-delete', {
          id,
          revision,
          confirmedJobIds: affected.map((job) => job.id),
        });
        stateRequest.current++;
        setState((prev) => (prev ? { ...prev, agents, jobs: prev.jobs.filter((job) => job.agentId !== id) } : prev));
        setExpandedDoctor((prev) => {
          const next = { ...prev };
          delete next[id];
          return next;
        });
        showToast(t('deletedAgentToast'));
        await refreshState();
      } catch (err) {
        showToast(err instanceof Error ? err.message : String(err));
      }
    };

    const copyDiagnostics = async () => {
      try {
        const report = {
          version: state?.version,
          agents: agents.map((a) => ({
            provider: a.paseoProvider,
            transport: a.transport,
            network: a.network,
            tls: !!a.tls,
            status: a.connection?.status,
            lastSuccess: a.connection?.lastSuccessAt,
            failedStep: a.connection?.failedStep,
          })),
          jobs: jobs.map((j) => ({ status: j.status, remoteStop: j.remoteStop, elapsedMs: j.updatedAt - j.createdAt })),
          mcp: state?.mcp.enabled,
        };
        await navigator.clipboard.writeText(JSON.stringify(report, null, 2));
        showToast(t('copiedShort'));
      } catch {
        showToast(t('copyFailed'));
      }
    };

    const copyYaml = async () => {
      const host = state?.mcp.address?.host ?? '127.0.0.1';
      const port = state?.mcp.address?.port ?? 19400;
      const yaml = `mcp_servers:\n  dsh:\n    url: http://${host}:${port}/mcp\n    headers:\n      Authorization: Bearer \${env:DSH_KNOT_TOKEN}\n    trust: untrusted`;
      try {
        await navigator.clipboard.writeText(yaml);
        showToast(t('copiedYaml'));
      } catch {
        showToast(t('copyFailed'));
      }
    };

    const agents = state?.agents ?? [];
    const jobs = state?.jobs ?? [];
    const verifiedCount = agents.filter((a) => a.connection?.status === 'connected').length;
    const pendingApprovals = jobs.filter(needsApproval);
    const runningJobs = jobs.filter(isRunning);
    const sharedCount = state?.mcp.allowSessions.length ?? 0;

    const alerts = jobs
      .filter((job) => activity.unread.has(job.id) || needsApproval(job) || (job.sessionId && isRunning(job)))
      .sort((a, b) => Number(needsApproval(b)) - Number(needsApproval(a)));
    const openJob = (job: JobSummary) => {
      const agent = agents.find((item) => item.id === job.agentId);
      if (!agent) return;
      if (!job.sessionId) {
        activity.unread.delete(job.id);
        setChatAgentId('');
        visible.current = { agentId: '', session: '' };
        if (job.error || job.text) setError(connectionError(job.error || job.text, t));
        return;
      }
      sessions.set(preferenceScope(agent), job.sessionId);
      setChatAgentId(agent.id);
    };
    React.useEffect(() => {
      if (!state || !firstOpen.current) return;
      firstOpen.current = false;
      if (!agents.length) {
        setChatAgentId('');
        openAddForm();
        return;
      }
      const selected = activity.takeSelection();
      const notification =
        alerts.find((job) => job.id === selected) ??
        alerts.find((job) => needsApproval(job) || activity.unread.has(job.id));
      if (notification) openJob(notification);
      else setChatAgentId((agents.find((agent) => preferenceScope(agent) === lastScope) ?? agents[0]!).id);
    }, [state]);
    const chatAgent = agents.find((agent) => agent.id === chatAgentId);
    const remember = (session: string) => {
      if (!chatAgent) return;
      const scope = preferenceScope(chatAgent);
      lastScope = scope;
      const changed = visible.current.agentId !== chatAgent.id || visible.current.session !== session;
      visible.current = { agentId: chatAgent.id, session };
      if (changed && session && jobs.some((j) => j.summary && j.agentId === chatAgent.id && j.sessionId === session))
        void refreshState();
      for (const job of alerts)
        if (job.agentId === chatAgent.id && job.sessionId === session) activity.unread.delete(job.id);
      sessions.set(scope, session);
      for (const key of sessions.keys())
        if (!agents.some((item) => preferenceScope(item) === key)) sessions.delete(key);
      try {
        localStorage.setItem('dsh-knot:last', JSON.stringify({ scope, session }));
      } catch {
        // The in-memory selection remains available when storage is disabled.
      }
    };
    if (!state && !error) return null;
    if (chatAgentId === null && !error && agents.length) return null;
    const dialog = form ? connectionDialog(form) : null;
    function connectionDialog(form: AgentFormState) {
      const saved = agents;
      const editing = agents.find((a) => a.id === form.id && a.revision === form.revision);
      const peers = editing
        ? agents.filter(
            (a) =>
              a.id !== editing.id &&
              a.transport === editing.transport &&
              formatDirectEndpoint(a) === formatDirectEndpoint(editing),
          )
        : [];
      const affected = jobs.filter(
        (j) => isRunning(j) && (j.agentId === form.id || form.peers?.some((p) => p.id === j.agentId)),
      );
      const local = form.transport === 'local';
      const host = {
        direct: 'paseo.example.com',
        tailscale: 'my-vm.tailnet.ts.net',
        headscale: 'node.internal:6767',
        wireguard: '10.0.0.2:6767',
        lan: 'server.lan',
        local: '127.0.0.1',
      }[form.network];
      const tunnel = ['headscale', 'wireguard'].includes(form.network);
      const placeholder = `${tunnel ? 'ws' : 'wss'}://${host}/ws`;
      const requiresPassword =
        remote &&
        form.network === 'direct' &&
        !form.token.trim() &&
        !(
          form.hasToken &&
          !form.clearToken &&
          agents.some((a) => a.id === form.id && a.kind === form.kind && formatDirectEndpoint(a) === form.endpoint)
        );
      const problem =
        local && !isLoopbackEndpoint(form.endpoint.trim())
          ? 'localHint'
          : insecure && !privateRoute
            ? 'needTls'
            : showEncryptedOverlay && !form.encryptedOverlay
              ? 'needOverlay'
              : showEncryptedOverlay &&
                  form.hasToken &&
                  !form.clearToken &&
                  !form.token.trim() &&
                  !agents.some(
                    (a) => a.id === form.id && a.encryptedOverlay && formatDirectEndpoint(a) === form.endpoint,
                  )
                ? 'renewPassword'
                : requiresPassword
                  ? 'needPassword'
                  : !form.dshCwd.trim()
                    ? 'needDirectory'
                    : '';
      const find = !form.paseoProvider && !visibleCatalog?.providers?.length;
      const patch = (changes: Partial<AgentFormState>) => {
        setFormError('');
        if (
          changes.paseoProvider === '' ||
          changes.encryptedOverlay !== undefined ||
          changes.token !== undefined ||
          changes.dshCwd !== undefined
        )
          clearCatalog();
        setForm({ ...form, ...changes });
      };
      const startLocal = () => {
        const localForm: AgentFormState = {
          ...form,
          source: undefined,
          id: 'paseo-local',
          network: 'local',
          transport: 'local',
          manualId: false,
          token: '',
          clearToken: false,
          encryptedOverlay: false,
          endpoint: 'ws://127.0.0.1:6767/ws',
          paseoProvider: '',
          model: '',
          dshCwd: state?.localDirectory ?? '',
        };
        setForm(localForm);
        setFormError('');
        if (localForm.dshCwd) void loadPaseoProviders(localForm);
      };
      const importSetup = async () => {
        try {
          const data = JSON.parse(await navigator.clipboard.readText());
          if (currentForm.current !== form) return;
          const network = data.network;
          if (
            !networks.includes(network) ||
            typeof data.endpoint !== 'string' ||
            !/^wss?:\/\//i.test(data.endpoint) ||
            typeof data.dshCwd !== 'string' ||
            !data.dshCwd.trim() ||
            Object.keys(data).some((key) => !['network', 'endpoint', 'dshCwd', 'paseoProvider', 'id'].includes(key))
          )
            throw new Error('Invalid handoff');
          const next = withEndpoint(
            {
              ...form,
              source: undefined,
              manualId: false,
              network,
              transport: network === 'local' ? 'local' : 'direct',
              dshCwd: data.dshCwd,
              model: '',
            },
            data.endpoint,
          );
          if (!next.endpoint || !next.id) throw new Error('Invalid endpoint');
          if (typeof data.id === 'string' && data.id) {
            next.id = data.id;
            next.manualId = true;
          }
          if (typeof data.paseoProvider === 'string') next.paseoProvider = data.paseoProvider;
          setForm(next);
          clearCatalog();
          setFormError('');
        } catch {
          if (currentForm.current === form) setFormError(t('badImport'));
        }
      };
      const copySetup = async () => {
        try {
          await navigator.clipboard.writeText(
            'Prepare a private, authenticated Paseo daemon for DSH Knot. Reuse existing networking and providers. Disable relay. For DeepSeek Harness register a custom provider named dsh extending acp with command ["dsh","--profile","acp"]. Verify the intended provider is ready in an existing workspace. Do not expose a new public port. Return only a JSON object with network (direct, tailscale, headscale, wireguard or lan), endpoint (ws:// or wss:// daemon URL), dshCwd (absolute workspace path), paseoProvider and id. Never include credentials, URL query parameters or secrets. I will enter the password separately.',
          );
          showToast(t('setupCopied'));
        } catch {
          setFormError(t('copyFailed'));
        }
      };
      const reset = { token: '', clearToken: false, encryptedOverlay: false, paseoProvider: '' };
      const field = (label: string, props: Record<string, unknown>, change: (value: string) => void) =>
        h(
          'label',
          { className: 'dk-field' },
          h('span', null, t(label)),
          h('input', {
            className: 'dk-input dk-mono',
            autoComplete: 'off',
            spellCheck: false,
            ...props,
            onInput: (event: { target: HTMLInputElement }) => change(event.target.value),
          }),
        );
      const select = (
        label: string,
        value: string,
        options: Array<[string, string]>,
        change: (value: string) => void,
      ) =>
        h(
          'label',
          { className: 'dk-field' },
          h('span', null, t(label)),
          h(
            'select',
            {
              className: 'dk-input',
              value,
              onChange: (event: { target: HTMLSelectElement }) => change(event.target.value),
            },
            ...options.map(([id, name]) => h('option', { key: id, value: id }, name)),
          ),
        );
      const checkbox = (label: string, checked: boolean, change: (checked: boolean) => void) =>
        h(
          'label',
          { className: 'dk-confirm' },
          h('input', {
            type: 'checkbox',
            checked,
            onChange: (event: { target: HTMLInputElement }) => change(event.target.checked),
          }),
          t(label),
        );
      const providerOptions: Array<[string, string]> =
        visibleCatalog?.providers?.filter((p) => !p.loading).map((p) => [p.id, p.label]) ?? [];
      const unavailable = Boolean(
        form.paseoProvider && visibleCatalog?.providers && !providerOptions.some(([id]) => id === form.paseoProvider),
      );
      if (form.paseoProvider && !visibleCatalog?.providers)
        providerOptions.push([form.paseoProvider, form.paseoProvider]);
      return h(
        'div',
        {
          className: 'dk-modal-bg',
          onClick: closeForm,
          onKeyDown: (e: KeyboardEvent) => {
            if (e.key === 'Escape') {
              e.stopPropagation();
              closeForm();
            }
          },
        },
        h(
          'div',
          {
            className: 'dk-modal',
            role: 'dialog',
            'aria-modal': true,
            'aria-busy': saving || loading,
            'aria-labelledby': 'dk-agent-dialog-title',
            onClick: (e: { stopPropagation: () => void }) => e.stopPropagation(),
          },
          h(
            'div',
            { className: 'dk-modal-head' },
            h(
              'h3',
              { className: 'dk-modal-title', id: 'dk-agent-dialog-title' },
              t(form.editing ? 'modalEditTitle' : 'modalAddTitle'),
            ),
            h(
              'button',
              {
                className: 'dk-btn dk-btn-sm dk-btn-ghost',
                'aria-label': t('closeBtn'),
                disabled: saving,
                onClick: closeForm,
              },
              icons.close(15),
            ),
          ),
          h(
            'fieldset',
            { disabled: saving || loading, className: 'dk-fields' },
            !form.editing
              ? h(
                  'div',
                  { style: { display: 'flex', flexWrap: 'wrap', gap: '6px' } },
                  ...(
                    [
                      ['localFind', startLocal],
                      ['copySetup', copySetup],
                      ['importSetup', importSetup],
                    ] as const
                  ).map(([label, run]) =>
                    h(
                      'button',
                      { key: label, type: 'button', className: 'dk-btn dk-btn-sm', onClick: () => void run() },
                      t(label),
                    ),
                  ),
                )
              : null,
            !form.editing && saved.length
              ? select(
                  'machine',
                  form.source?.id ?? '',
                  [['', t('newMachine')], ...saved.map((a): [string, string] => [a.id, `${a.host} · ${a.id}`])],
                  (id) => openAddForm(saved.find((a) => a.id === id)),
                )
              : null,
            form.source
              ? null
              : h(
                  'div',
                  { className: 'dk-fields' },
                  select(
                    'fieldTransport',
                    form.network,
                    networks.map((n) => [n, t(n)]),
                    (value) => {
                      const network = value as Network;
                      const kind = 'paseo';
                      const local = network === 'local';
                      patch({
                        ...reset,
                        kind,
                        network,
                        transport: local ? 'local' : 'direct',
                        endpoint: local ? 'ws://127.0.0.1:6767/ws' : '',
                        id: form.editing || form.manualId ? form.id : local ? `${kind}-local` : '',
                      });
                    },
                  ),
                  h('div', { className: 'dk-hint' }, t(`${form.network}Hint`)),
                  field('fieldEndpoint', { value: form.endpoint, placeholder }, (endpoint) => {
                    const next = withEndpoint(form, endpoint);
                    setFormError(endpoint.trim() && !next.endpoint ? t('badAddress') : '');
                    clearCatalog();
                    setForm(next);
                  }),
                  h('div', { className: 'dk-muted' }, t('addressHint')),
                  h('div', { className: 'dk-hint' }, t('dshChoices')),
                  showEncryptedOverlay
                    ? checkbox('fieldEncryptedOverlay', form.encryptedOverlay, (encryptedOverlay) =>
                        patch({ encryptedOverlay }),
                      )
                    : null,
                  field(
                    'fieldPaseoPassword',
                    {
                      type: 'password',
                      autoComplete: 'new-password',
                      disabled: form.clearToken,
                      placeholder: form.editing && form.hasToken ? t('fieldTokenKeep') : '••••••••',
                      value: form.token,
                    },
                    (token) => patch({ token }),
                  ),
                  form.editing && form.hasToken
                    ? checkbox('fieldClearToken', form.clearToken, (clearToken) => patch({ clearToken, token: '' }))
                    : null,
                ),
            field('fieldPaseoCwd', { value: form.dshCwd, placeholder: '/home/user/project' }, (dshCwd) =>
              patch({ dshCwd }),
            ),
            peers.length
              ? h(
                  'div',
                  null,
                  checkbox('applyMachine', !!form.peers, (all) =>
                    patch({
                      peers: all ? peers.map(({ id, revision }) => ({ id, revision })) : undefined,
                      confirmedJobIds: undefined,
                    }),
                  ),
                  h('div', { className: 'dk-muted' }, peers.map((a) => a.id).join(', ')),
                )
              : null,
            form.editing && affected.length
              ? h(
                  'div',
                  null,
                  checkbox(
                    'stopOnChange',
                    affected.every((job) => form.confirmedJobIds?.includes(job.id)),
                    (confirmed) => patch({ confirmedJobIds: confirmed ? affected.map((job) => job.id) : undefined }),
                  ),
                  affected.map(taskLabel),
                )
              : null,
            form.paseoProvider
              ? field(
                  'fieldModel',
                  { value: form.model, placeholder: form.paseoProvider === 'dsh' ? '["openai","model-id"]' : '' },
                  (model) => patch({ model }),
                )
              : null,
            visibleCatalog?.providers?.some((p) => p.loading)
              ? h(
                  'div',
                  { className: 'dk-muted', role: 'status' },
                  t('startingProviders'),
                  ' · ',
                  visibleCatalog.providers
                    .filter((p) => p.loading)
                    .map((p) => p.label)
                    .join(', '),
                )
              : null,
            providerOptions.length
              ? select(
                  'fieldPaseoProvider',
                  unavailable ? '' : form.paseoProvider,
                  [['', t('choosePaseoProvider')], ...providerOptions],
                  (paseoProvider) => {
                    setFormError('');
                    setForm({ ...form, paseoProvider, model: paseoProvider === form.paseoProvider ? form.model : '' });
                  },
                )
              : null,
            form.paseoProvider || form.editing
              ? field(
                  'fieldId',
                  { value: suggestedId(form), disabled: form.editing, placeholder: 'hermes-gpu' },
                  (id) => patch({ id, manualId: true }),
                )
              : null,
          ),
          toast ? h('div', { className: 'dk-muted', role: 'status' }, toast) : null,
          formError || visibleCatalog?.error
            ? h(
                'div',
                { role: 'alert', className: 'dk-errbox' },
                formError || connectionError(visibleCatalog?.error ?? '', t),
              )
            : h(
                'div',
                { className: 'dk-muted', role: 'status' },
                saving
                  ? t('checkProgress')
                  : visibleCatalog?.providers?.length === 0
                    ? t('noPaseoProviders')
                    : unavailable && !visibleCatalog?.providers?.some((p) => p.id === form.paseoProvider)
                      ? t('unavailableProvider')
                      : problem
                        ? t(problem)
                        : '',
              ),
          h(
            'div',
            { className: 'dk-modal-foot' },
            h('button', { className: 'dk-btn', disabled: saving, onClick: closeForm }, t('cancelBtn')),

            !find
              ? h(
                  'button',
                  {
                    className: 'dk-btn',
                    disabled: saving || loading || Boolean(problem),
                    onClick: () => void loadPaseoProviders(),
                  },
                  t('refresh'),
                )
              : null,
            h(
              'button',
              {
                className: 'dk-btn dk-btn-primary',
                disabled:
                  saving ||
                  loading ||
                  Boolean(problem) ||
                  (!form.source && !form.endpoint.trim()) ||
                  (!find && (unavailable || !suggestedId(form).trim() || !form.paseoProvider)),
                onClick: () => void (find ? loadPaseoProviders() : saveAgentForm()),
              },
              loading || saving ? icons.refresh(true, 14) : null,
              t(loading ? 'loadingPaseoProviders' : saving ? 'checking' : find ? 'loadPaseoProviders' : 'connect'),
            ),
          ),
        ),
      );
    }
    const update = state?.update;
    const updatePill = update
      ? h(
          'a',
          {
            className: 'dk-update',
            href: 'https://github.com/Weaxs/dsh-knot/releases/latest',
            target: '_blank',
            rel: 'noreferrer',
            title: t('updateTip'),
            'aria-label': [t('updateLabel'), `v${update.version}`, t('updateTip')].join(' '),
            onClick: (event: { preventDefault(): void }) => {
              try {
                const navigation = ctx.get?.('pluginNavigation') as { openBundle?: (name: string) => void } | undefined;
                if (navigation?.openBundle) {
                  navigation.openBundle(update.packageName);
                  event.preventDefault();
                }
              } catch {
                // Older hosts can follow the release link when plugin navigation is unavailable.
              }
            },
          },
          h('span', null, t('updateLabel')),
          h('strong', null, `↑ v${update.version}`),
        )
      : null;
    if (chatAgent) {
      return h(Chat, {
        updatePill,
        key: chatAgent.revision,
        initialSession: sessions.get(preferenceScope(chatAgent)) ?? '',
        remember,
        alerts,
        openJob,
        stateError: error,
        agent: chatAgent,
        agents,
        jobs,
        lang,
        t,
        onAgentChange: setChatAgentId,
        dialog,
        onEdit: () => openEditForm(chatAgent),
        onAdd: () => openAddForm(chatAgent),
        onClose: () => {
          visible.current = { agentId: '', session: '' };
          setChatAgentId('');
        },
        refreshState,
      });
    }

    const allConnected = agents.length > 0 && verifiedCount === agents.length;

    return h(
      'div',
      { className: 'dk-root dk-page' },
      toast ? h('div', { className: 'dk-toast', role: 'status' }, toast) : null,
      h(
        'div',
        { className: 'dk-wrap' },
        // Clean Native Topbar
        h(
          'header',
          { className: 'dk-topbar' },
          h(
            'div',
            { className: 'dk-topbar-left' },
            h('h1', { className: 'dk-title' }, t('title')),
            updatePill,
            h(
              'div',
              { className: 'dk-summary-inline' },
              h(
                'span',
                { className: 'dk-summary-item' },
                h('span', { className: allConnected ? 'dk-dot dk-dot-ok' : 'dk-dot', 'aria-hidden': true }),
                agents.every((agent) => !agent.connection || agent.connection.status === 'unverified')
                  ? t('statusUnverified')
                  : `${verifiedCount}/${agents.length} ${t('statusConnected')}`,
              ),
              pendingApprovals.length
                ? h(
                    'span',
                    { className: 'dk-summary-item dk-summary-warn' },
                    h('span', { className: 'dk-dot dk-dot-warn', 'aria-hidden': true }),
                    `${pendingApprovals.length} ${t('kpiPending')}`,
                  )
                : null,
              runningJobs.length
                ? h(
                    'span',
                    { className: 'dk-summary-item' },
                    h('span', { className: 'dk-dot dk-dot-live', 'aria-hidden': true }),
                    `${runningJobs.length} ${t('kpiRunning')}`,
                  )
                : null,
              state?.mcp.enabled && state.mcp.address
                ? h(
                    'span',
                    { className: 'dk-summary-item dk-mono', style: { fontSize: '11.5px' } },
                    `MCP ${state.mcp.address.host}:${state.mcp.address.port}`,
                  )
                : null,
            ),
          ),
          h(
            'div',
            { className: 'dk-topbar-right' },
            h(
              'button',
              {
                type: 'button',
                className: 'dk-btn dk-btn-sm dk-btn-ghost',
                title: t('copyDiagnostics'),
                'aria-label': t('copyDiagnostics'),
                onClick: () => void copyDiagnostics(),
              },
              icons.copy(14),
            ),
            h(
              'button',
              {
                type: 'button',
                className: 'dk-btn dk-btn-sm dk-btn-ghost',
                disabled: checkingDoctor,
                onClick: () => void runDoctorAll(),
              },
              icons.refresh(checkingDoctor, 13),
              checkingDoctor ? t('checking') : t('checkAll'),
            ),
            h(
              'button',
              {
                type: 'button',
                className: 'dk-btn dk-btn-sm dk-btn-ghost dk-mono',
                onClick: () => setLang((cur) => (cur === 'zh-CN' ? 'en' : 'zh-CN')),
              },
              lang === 'zh-CN' ? 'EN' : '中',
            ),
            h(
              'button',
              { type: 'button', className: 'dk-btn dk-btn-primary', onClick: () => openAddForm() },
              icons.plus(13),
              t('addAgent').replace(/^\+\s*/, ''),
            ),
          ),
        ),
        error ? h('div', { className: 'dk-errbox', role: 'alert' }, error) : null,
        alerts
          .filter((job) => activity.unread.has(job.id))
          .map((job) =>
            h(
              'button',
              { key: job.id, className: 'dk-btn dk-btn-sm', type: 'button', onClick: () => openJob(job) },
              job.agentId,
              ' · ',
              t(job.status === 'failed' ? 'chatFailed' : 'done'),
            ),
          ),
        // Active Approvals & Running Jobs — only shown when something actually needs attention
        runningJobs.length > 0
          ? h(
              'section',
              null,
              h('div', { className: 'dk-group-head' }, h('span', { className: 'dk-group-label' }, t('attentionTitle'))),
              h(
                'div',
                { className: 'dk-list' },
                runningJobs.map((job) =>
                  job.pendingApproval
                    ? h(
                        'div',
                        { key: job.id, className: 'dk-job-row' },
                        h(
                          'div',
                          { className: 'dk-job-top' },
                          h(
                            'div',
                            { style: { display: 'flex', alignItems: 'center', gap: '8px' } },
                            h('span', { className: 'dk-dot dk-dot-warn', 'aria-hidden': true }),
                            h('strong', { style: { fontSize: '13px' } }, `${job.agentId} · ${t('wantsApproval')}`),
                          ),
                          h(
                            'div',
                            { style: { display: 'flex', gap: '6px', flexWrap: 'wrap' } },
                            agents.find((a) => a.id === job.agentId)?.supportsRespond === false
                              ? h('span', { className: 'dk-muted' }, t('approveRemotely'))
                              : job.pendingApproval.questions?.length
                                ? renderApprovalQuestions(
                                    h,
                                    t,
                                    job.pendingApproval,
                                    false,
                                    (choice) =>
                                      void respondApproval(job.id, job.pendingApproval?.requestId ?? '', choice),
                                  )
                                : (job.pendingApproval.choices.length
                                    ? job.pendingApproval.choices
                                    : ['approve', 'deny']
                                  ).map((choice) =>
                                    h(
                                      'button',
                                      {
                                        key: choice,
                                        type: 'button',
                                        className: /deny|reject|no/i.test(choice)
                                          ? 'dk-btn dk-btn-sm dk-btn-danger-armed'
                                          : 'dk-btn dk-btn-sm dk-btn-primary',
                                        onClick: () =>
                                          void respondApproval(job.id, job.pendingApproval?.requestId ?? '', choice),
                                      },
                                      choice,
                                    ),
                                  ),
                          ),
                        ),
                        h(
                          'pre',
                          { className: 'dk-pre dk-mono' },
                          job.pendingApproval.text ?? job.pendingApproval.requestId,
                        ),
                      )
                    : h(
                        'div',
                        { key: job.id, className: 'dk-job-row' },
                        h(
                          'div',
                          { className: 'dk-job-top' },
                          h(
                            'div',
                            { style: { display: 'flex', alignItems: 'center', gap: '8px' } },
                            h('span', { className: 'dk-dot dk-dot-live', 'aria-hidden': true }),
                            h(
                              'span',
                              { style: { fontWeight: 500 } },
                              `${job.agentId} · ${t(
                                isQueuedJob(job)
                                  ? 'queuedNow'
                                  : job.remoteStop === 'unconfirmed'
                                    ? 'chatStopUnconfirmed'
                                    : 'runningNow',
                              )}`,
                            ),
                          ),
                          h(
                            'button',
                            {
                              type: 'button',
                              className: 'dk-btn dk-btn-sm dk-btn-danger-armed',
                              onClick: () => void cancelJob(job),
                            },
                            icons.stop(11),
                            t(isQueuedJob(job) ? 'chatQueueRemove' : 'stopTask'),
                          ),
                        ),
                        job.text || (isQueuedJob(job) && job.prompt)
                          ? h('div', { className: 'dk-muted dk-mono' }, (job.text || job.prompt || '').slice(-180))
                          : null,
                      ),
                ),
              ),
            )
          : null,
        jobs.some((job) => !isRunning(job))
          ? h(
              'details',
              null,
              h('summary', { className: 'dk-group-label' }, t('recentTasks')),
              jobs
                .filter((j) => !isRunning(j))
                .slice(0, 20)
                .map((j) =>
                  h(
                    'button',
                    {
                      type: 'button',
                      className: 'dk-btn dk-btn-ghost',
                      key: j.id,
                      style: { display: 'flex', maxWidth: '100%', whiteSpace: 'normal', textAlign: 'left' },
                      onClick: () => openJob(j),
                    },
                    j.agentId,
                    ' · ',
                    t(j.status === 'failed' ? 'chatFailed' : j.status === 'cancelled' ? 'chatCancelled' : 'done'),
                    ' · ',
                    Math.round((j.updatedAt - j.createdAt) / 1000),
                    's · ',
                    (j.error || j.prompt || '').slice(0, 80),
                  ),
                ),
            )
          : null,
        // Connected Remote Agents
        h(
          'section',
          null,
          h(
            'div',
            { className: 'dk-list' },
            agents.length === 0
              ? h(
                  'div',
                  { className: 'dk-empty' },
                  h('div', { style: { maxWidth: '420px' } }, t('agentsEmpty')),
                  h(
                    'button',
                    { type: 'button', className: 'dk-btn dk-btn-primary', onClick: () => openAddForm() },
                    icons.plus(13),
                    t('addAgent').replace(/^\+\s*/, ''),
                  ),
                )
              : agents.map((agent) => {
                  const steps = agent.connection?.steps;
                  const connStatus = agent.connection?.status ?? 'unverified';
                  const isOpen = Boolean(expandedDoctor[agent.id]);
                  const affected = runningJobs.filter((job) => job.agentId === agent.id);
                  const deleteKey = JSON.stringify([agent.revision, ...affected.map((job) => job.id).sort()]);
                  const isDeleteArmed = deleteConfirmation === deleteKey;
                  const endpoint = formatDirectEndpoint(agent);
                  const dotClass =
                    connStatus === 'connected'
                      ? 'dk-dot dk-dot-ok'
                      : connStatus === 'error'
                        ? 'dk-dot dk-dot-err'
                        : 'dk-dot';
                  return h(
                    'div',
                    { key: agent.id, className: 'dk-agent-row' },
                    h(
                      'div',
                      { className: 'dk-agent-main' },
                      h(
                        'div',
                        { className: 'dk-agent-left' },
                        h(
                          'span',
                          {
                            className: 'dk-agent-dot-wrap',
                            title: t(
                              connStatus === 'connected'
                                ? 'statusConnected'
                                : connStatus === 'error'
                                  ? 'statusFailed'
                                  : 'statusUnverified',
                            ),
                          },
                          h('span', { className: dotClass, 'aria-hidden': true }),
                        ),
                        h(
                          'div',
                          { className: 'dk-agent-info' },
                          h(
                            'div',
                            { className: 'dk-agent-title-line' },
                            h('span', { className: 'dk-agent-name' }, agent.id),
                            h('span', { className: 'dk-agent-kind dk-mono' }, agent.paseoProvider ?? agent.kind),
                            agent.hasToken
                              ? h('span', { className: 'dk-agent-key', title: t('tokenConfigured') }, icons.key(12))
                              : null,
                          ),
                          h('div', { className: 'dk-agent-sub dk-mono', title: endpoint }, endpoint),
                          agent.connection?.lastSuccessAt
                            ? h(
                                'div',
                                { className: 'dk-muted' },
                                t('lastSuccess'),
                                ' · ',
                                new Date(agent.connection.lastSuccessAt).toLocaleString(lang),
                              )
                            : null,
                        ),
                      ),
                      h(
                        'div',
                        { className: 'dk-agent-actions' },
                        steps
                          ? h(
                              'button',
                              {
                                type: 'button',
                                className: 'dk-btn dk-btn-sm dk-btn-ghost',
                                onClick: () => setExpandedDoctor((prev) => ({ ...prev, [agent.id]: !prev[agent.id] })),
                              },
                              isOpen ? t('hide') : t('details'),
                              icons.chevronDown(12, isOpen),
                            )
                          : null,
                        h(
                          'button',
                          {
                            type: 'button',
                            className: 'dk-btn dk-btn-icon dk-btn-ghost',
                            title: t('retest'),
                            'aria-label': t('retest'),
                            disabled: checkingDoctor,
                            onClick: () => void runDoctorAll(agent.id),
                          },
                          icons.refresh(false, 13),
                        ),
                        h(
                          'button',
                          {
                            type: 'button',
                            className: 'dk-btn dk-btn-icon dk-btn-ghost',
                            title: t('editAgent'),
                            'aria-label': t('editAgent'),
                            onClick: () => openEditForm(agent),
                          },
                          icons.edit(13),
                        ),
                        h(
                          'button',
                          {
                            type: 'button',
                            className: isDeleteArmed
                              ? 'dk-btn dk-btn-sm dk-btn-danger-armed'
                              : 'dk-btn dk-btn-icon dk-btn-danger',
                            title: t('deleteAgent'),
                            'aria-label': t('deleteAgent'),
                            onClick: () => void removeAgent(agent, affected, deleteKey),
                            onBlur: () => setDeleteConfirmation((cur) => (cur === deleteKey ? null : cur)),
                          },
                          icons.trash(13),
                          isDeleteArmed ? t(affected.length ? 'deleteActive' : 'confirmDeleteAgent') : null,
                        ),
                        h(
                          'button',
                          {
                            type: 'button',
                            className: 'dk-btn dk-btn-sm dk-btn-chat-go',
                            onClick: () => setChatAgentId(agent.id),
                          },
                          t('chatWithAgent'),
                        ),
                      ),
                    ),
                    isDeleteArmed && affected.length
                      ? h('div', { className: 'dk-row-err' }, affected.map(taskLabel))
                      : null,
                    connStatus === 'error' && agent.connection?.error && !isOpen
                      ? h(
                          'div',
                          { className: 'dk-row-err', role: 'alert' },
                          h(
                            'div',
                            { className: 'dk-mono', style: { fontWeight: 500 } },
                            connectionError(agent.connection.error, t),
                          ),
                          h(
                            'button',
                            { type: 'button', className: 'dk-btn dk-btn-sm', onClick: () => openEditForm(agent) },
                            t('editAgent'),
                          ),
                        )
                      : null,
                    isOpen && steps
                      ? h(
                          'div',
                          { className: 'dk-diag' },
                          ...steps.flatMap((step) => [
                            h(
                              'span',
                              {
                                key: `s-${step.name}`,
                                className: `dk-diag-step dk-mono ${step.ok ? 'dk-diag-ok' : 'dk-diag-err'}`,
                              },
                              step.ok ? icons.check(12) : icons.alert(12),
                              t(step.name),
                            ),
                            h('span', { key: `d-${step.name}`, className: 'dk-diag-detail dk-mono' }, step.detail),
                            step.hint
                              ? h('div', { key: `h-${step.name}`, className: 'dk-diag-hint' }, `→ ${step.hint}`)
                              : null,
                          ]),
                        )
                      : null,
                  );
                }),
          ),
        ),
        // Shared Local Chats (Read-only MCP) — quiet 1-line footnote when off, grouped list when on
        !state?.mcp.enabled
          ? h(
              'div',
              { className: 'dk-mcp-footnote' },
              icons.shield(13),
              h('span', null, `${t('shareHeading')} · ${t('mcpDisabled')}`),
            )
          : h(
              'section',
              null,
              h(
                'div',
                { className: 'dk-group-head' },
                h('span', { className: 'dk-group-label' }, `${t('shareHeading')} (${sharedCount})`),
                h(
                  'button',
                  { type: 'button', className: 'dk-btn dk-btn-sm dk-btn-ghost', onClick: copyYaml },
                  icons.copy(12),
                  t('copyYaml'),
                ),
              ),
              h(
                'div',
                { className: 'dk-list' },
                state.mcp.listUnavailable
                  ? h('div', { className: 'dk-muted', role: 'alert' }, t('localListFailed'))
                  : null,
                state.mcp.pendingRevocation
                  ? h(
                      'div',
                      { className: 'dk-errbox', role: 'alert' },
                      t('retryRevoke'),
                      h('button', { className: 'dk-btn', onClick: () => void toggleShare() }, t('retry')),
                    )
                  : null,
                state.mcp.localSessions.length === 0
                  ? h('div', { className: 'dk-empty', style: { padding: '24px' } }, t('noLocalSessions'))
                  : [true, false].map((shared) => {
                      const group = state.mcp.localSessions.filter((item) => item.shared === shared);
                      const label = t(shared ? 'sharedOn' : 'sharedOff');
                      return group.length
                        ? h(
                            'section',
                            { key: label, 'aria-label': label },
                            h('h4', null, label),
                            group.map((item) =>
                              h(
                                'div',
                                { key: item.sessionId, className: 'dk-mcp-row' },
                                h(
                                  'div',
                                  { style: { minWidth: 0 } },
                                  h(
                                    'div',
                                    {
                                      style: {
                                        fontWeight: 500,
                                        overflow: 'hidden',
                                        textOverflow: 'ellipsis',
                                        whiteSpace: 'nowrap',
                                      },
                                    },
                                    item.title ?? item.sessionId,
                                  ),
                                  h(
                                    'div',
                                    { className: 'dk-muted dk-mono', style: { fontSize: '11.5px' } },
                                    item.sessionId,
                                  ),
                                ),
                                h(
                                  'button',
                                  {
                                    type: 'button',
                                    className: item.shared ? 'dk-switch is-on' : 'dk-switch is-off',
                                    onClick: () => void toggleShare(item.sessionId, !item.shared),
                                  },
                                  h('span', {
                                    className: item.shared ? 'dk-dot dk-dot-ok' : 'dk-dot',
                                    'aria-hidden': true,
                                  }),
                                  item.shared ? t('sharedOn') : t('sharedOff'),
                                ),
                              ),
                            ),
                          )
                        : null;
                    }),
              ),
            ),
        dialog,
      ),
    );
  };
}
