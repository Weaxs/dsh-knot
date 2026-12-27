import { makeChatThread } from './chat.js';
import {
  type AgentSummary,
  apiPost,
  type ChatPrimitives,
  type ClientContext,
  compareJobOrder,
  connectionError,
  errorMessage,
  formatDirectEndpoint,
  formatSessionTime,
  isRunning,
  type JobSummary,
  type Language,
  makeIcons,
  mergeRows,
  needsApproval,
  preferenceScope,
  type ReactModule,
  type RemoteSessionItem,
  retain,
  type Translate,
  untitled,
  VIEW_LIMIT,
} from './shared.js';

interface ChatProps {
  updatePill: unknown;
  initialSession: string;
  remember: (session: string) => void;
  alerts: JobSummary[];
  openJob: (job: JobSummary) => void;
  stateError: string | null;
  agent: AgentSummary;
  agents: AgentSummary[];
  jobs: JobSummary[];
  lang: Language;
  t: Translate;
  onAgentChange: (id: string) => void;
  onAdd: () => void;
  onEdit: () => void;
  dialog: unknown;
  onClose: () => void;
  refreshState: () => Promise<void>;
}

type SessionPreference = { name?: string; pinned?: boolean };

function sessionPreferences() {
  const entries = new Map<string, SessionPreference>();
  try {
    const saved = JSON.parse(localStorage.getItem('dsh-knot:preferences') ?? '[]');
    for (const [key, value] of saved) {
      if (typeof key === 'string' && value && (!value.name || typeof value.name === 'string'))
        retain(entries, key, value);
    }
  } catch {
    // Keep preferences in memory when tab storage is unavailable.
  }
  return entries;
}

export function makeRemoteChat(React: ReactModule, ctx: ClientContext, primitives: ChatPrimitives) {
  const h = React.createElement;
  const icons = makeIcons(React);
  const Thread = makeChatThread(React, ctx, primitives);
  const preferences = sessionPreferences();
  let nextThreadKey = 0;
  const defaultWidth = 256;
  const minWidth = 180;
  const maxWidth = 420;
  let historyWidth = defaultWidth;
  let hideHistory = false;

  function resizeHistory(handle: HTMLElement, width: number) {
    historyWidth = Math.max(minWidth, Math.min(maxWidth, Math.round(width)));
    handle.parentElement!.style.setProperty('--dk-history-width', `${historyWidth}px`);
    handle.setAttribute('aria-valuenow', String(historyWidth));
  }

  return function RemoteChat({
    agent,
    agents,
    jobs,
    lang,
    t,
    onAgentChange,
    updatePill,
    onAdd,
    onEdit,
    dialog,
    onClose,
    refreshState,
    initialSession,
    remember,
    alerts,
    openJob,
    stateError,
  }: ChatProps) {
    const [sessions, setSessions] = React.useState<RemoteSessionItem[] | null>(null);
    const [loadingSessions, setLoadingSessions] = React.useState(false);
    const [sessionError, setSessionError] = React.useState('');
    const [search, setSearch] = React.useState('');
    const [collapsed, setCollapsed] = React.useState(hideHistory);
    const [thread, setThread] = React.useState(() => ({ key: 0, id: initialSession }));
    const [shownSessionId, setShownSessionId] = React.useState(initialSession);
    const [expanded, setExpanded] = React.useState(true);
    const [actions, setActions] = React.useState<string | null>(null);
    const [renaming, setRenaming] = React.useState(false);
    const [feedback, setFeedback] = React.useState('');
    const preferenceKey = (id: string) => JSON.stringify([preferenceScope(agent), id]);
    const preference = (id: string) => preferences.get(preferenceKey(id));
    const updatePreference = (id: string, changes: SessionPreference) => {
      retain(preferences, preferenceKey(id), { ...preference(id), ...changes });
      try {
        localStorage.setItem('dsh-knot:preferences', JSON.stringify([...preferences]));
      } catch {
        // In-memory names and pins remain available in restricted webviews.
      }
      setActions(null);
    };
    React.useEffect(() => {
      if (!feedback) return;
      const timer = setTimeout(() => setFeedback(''), 2000);
      return () => clearTimeout(timer);
    }, [feedback]);
    React.useEffect(() => {
      remember(shownSessionId);
    }, [shownSessionId, agent.revision]);
    const [refreshCount, setRefreshCount] = React.useState(0);
    const [cursor, setCursor] = React.useState<string | undefined>(undefined);
    const [nextCursor, setNextCursor] = React.useState<string | undefined>(undefined);

    const reloadSessions = React.useCallback(() => {
      setCursor(undefined);
      setRefreshCount((count) => count + 1);
    }, []);

    React.useEffect(() => {
      const controller = new AbortController();
      setSessionError('');
      setLoadingSessions(true);
      void apiPost<{ sessions: RemoteSessionItem[]; next?: string }>(
        ctx,
        '/api/dsh-knot/sessions',
        { agentId: agent.id, revision: agent.revision, cursor },
        20_000,
        controller.signal,
      )
        .then(({ sessions: items, next }) => {
          if (controller.signal.aborted) return;
          setSessions((current) => (cursor ? mergeRows(current ?? [], items, 'oldest') : items));
          setNextCursor(next === cursor ? undefined : next);
        })
        .catch((error: unknown) => {
          if (!controller.signal.aborted) setSessionError(errorMessage(error));
        })
        .finally(() => {
          if (!controller.signal.aborted) setLoadingSessions(false);
        });
      return () => controller.abort();
    }, [agent.id, agent.revision, refreshCount, cursor]);

    const openThread = (id = '') => {
      const key = ++nextThreadKey;
      setActions(null);
      setExpanded(true);
      setShownSessionId(id);
      setThread({ key, id });
    };
    const query = search.trim().toLowerCase();
    const titles = new Map<string, string>();
    for (const job of jobs.filter((job) => job.agentId === agent.id).sort(compareJobOrder)) {
      if (job.sessionId && job.prompt && !titles.has(job.sessionId))
        titles.set(job.sessionId, job.prompt.trim().replace(/\s+/g, ' ').slice(0, 64));
    }
    const label = (item: RemoteSessionItem) =>
      preference(item.id)?.name ||
      (item.title !== item.id && item.title?.trim()) ||
      titles.get(item.id) ||
      untitled(item.id, t);
    const matches = sessions?.filter(
      (item) => item.id.toLowerCase().includes(query) || label(item).toLowerCase().includes(query),
    );
    matches?.sort((a, b) => Number(Boolean(preference(b.id)?.pinned)) - Number(Boolean(preference(a.id)?.pinned)));
    const selected = sessions?.find((item) => item.id === shownSessionId);
    const title = selected ? label(selected) : preference(shownSessionId)?.name || titles.get(shownSessionId);
    const sessionRow = (item: RemoteSessionItem) => {
      const { id } = item;
      const open = actions === id;
      const pinned = preference(id)?.pinned;
      const time = formatSessionTime(item.updatedAt, lang);
      const toggle = () => {
        setActions(open ? null : id);
        setRenaming(false);
      };
      const action = (key: string, onClick: () => void) =>
        h('button', { type: 'button', className: 'dk-btn dk-btn-sm dk-btn-ghost', onClick }, t(key));
      return h(
        'div',
        {
          key: id,
          className: 'dk-session-row',
          onKeyDown: (event: KeyboardEvent) => {
            if (event.key === 'Escape') setActions(null);
          },
          onBlur: (event: { currentTarget: HTMLElement; relatedTarget: Node | null }) => {
            if (open && !event.currentTarget.contains(event.relatedTarget)) setActions(null);
          },
        },
        open && renaming
          ? h(
              'form',
              {
                className: 'dk-rename',
                onSubmit: (event: { preventDefault(): void; currentTarget: HTMLFormElement }) => {
                  event.preventDefault();
                  const name = String(new FormData(event.currentTarget).get('name') ?? '').trim();
                  updatePreference(id, { name: name || undefined });
                },
              },
              h('input', {
                className: 'dk-input',
                name: 'name',
                maxLength: 100,
                autoFocus: true,
                defaultValue: label(item),
                'aria-label': t('rename'),
                onFocus: (e: { target: HTMLInputElement }) => e.target.select(),
              }),
              h('button', { type: 'submit', className: 'dk-btn dk-btn-sm' }, t('applyName')),
            )
          : h(
              'button',
              {
                type: 'button',
                className: 'dk-chat-session',
                'aria-current': shownSessionId === id ? 'true' : undefined,
                title: label(item),
                onClick: () => {
                  if (shownSessionId !== id) openThread(id);
                  else setActions(null);
                },
              },
              pinned ? h('span', { className: 'dk-pin', title: t('pin') }, '◆') : null,
              h('span', { className: 'dk-chat-session-title' }, label(item)),
              item.running ? h('span', { className: 'dk-dot dk-dot-live', title: t('remoteRunning') }) : null,
              time ? h('span', { className: 'dk-chat-session-time' }, time) : null,
            ),
        open && renaming
          ? null
          : h(
              'button',
              {
                type: 'button',
                className: 'dk-more dk-btn dk-btn-icon dk-btn-ghost',
                'aria-label': t('sessionActions'),
                'aria-expanded': open,
                onClick: toggle,
              },
              '•••',
            ),
        open && !renaming
          ? h(
              'div',
              { className: 'dk-actions' },
              action('rename', () => setRenaming(true)),
              action(pinned ? 'unpin' : 'pin', () => updatePreference(id, { pinned: !pinned })),
              action('copyId', async () => {
                setActions(null);
                try {
                  await navigator.clipboard.writeText(id);
                  setFeedback(t('copiedShort'));
                } catch {
                  setFeedback(t('copyFailed'));
                }
              }),
            )
          : null,
      );
    };
    const agentRow = (item: AgentSummary) => {
      const status = item.connection?.status;
      return h(
        'button',
        {
          key: item.id,
          type: 'button',
          className: 'dk-chat-session dk-agent-pick',
          'aria-expanded': item.id === agent.id && expanded,
          onClick: () => {
            if (item.id !== agent.id) onAgentChange(item.id);
            else setExpanded((prev) => !prev);
          },
        },
        h('span', {
          className: status === 'connected' ? 'dk-dot dk-dot-ok' : status === 'error' ? 'dk-dot dk-dot-err' : 'dk-dot',
        }),
        h(
          'span',
          { className: 'dk-chat-session-title', title: item.host },
          item.paseoProvider ? [item.paseoProvider, item.id].join(' · ') : item.id,
        ),
        h(
          'span',
          { className: 'dk-chat-session-time' },
          t(status === 'connected' ? 'statusConnected' : status === 'error' ? 'statusFailed' : 'statusUnverified'),
        ),
      );
    };
    const machines = new Map<string, AgentSummary[]>();
    for (const item of agents) {
      const key = formatDirectEndpoint(item);
      const group = machines.get(key) ?? [];
      group.push(item);
      machines.set(key, group);
    }
    const rows: unknown[] = [];
    let historyIndex = 0;
    for (const [endpoint, group] of machines) {
      const first = group[0]!;
      rows.push(
        h(
          'div',
          { key: `machine-${endpoint}`, className: 'dk-machine', title: endpoint },
          first.transport === 'local' ? t('local') : first.host,
          ' · ',
          first.port,
        ),
      );
      for (const item of group) {
        rows.push(agentRow(item));
        if (item.id === agent.id) historyIndex = rows.length;
      }
    }
    const attention = alerts.filter(
      (job) => job.agentId !== agent.id || !shownSessionId || job.sessionId !== shownSessionId,
    );
    const unread = attention.filter((job) => !isRunning(job));
    const notice = attention.find(needsApproval) ?? unread[0];
    const [showNotice, setShowNotice] = React.useState(false);
    React.useEffect(() => {
      if (!notice) return;
      setShowNotice(true);
      const timer = setTimeout(() => setShowNotice(false), 4500);
      return () => clearTimeout(timer);
    }, [notice?.id, notice?.status]);
    const alertButton = (job: JobSummary) =>
      h(
        'button',
        {
          key: job.id,
          type: 'button',
          className: 'dk-chat-session dk-task',
          onClick: () => {
            if (job.agentId === agent.id && job.sessionId) openThread(job.sessionId);
            else openJob(job);
          },
        },
        h(
          'span',
          { className: 'dk-chat-session-title' },
          job.agentId,
          job.prompt ? ` · ${job.prompt.slice(0, 40)}` : '',
        ),
        h(
          'span',
          { className: 'dk-chat-session-time' },
          t(
            needsApproval(job)
              ? 'review'
              : isRunning(job)
                ? 'liveTag'
                : job.status === 'failed'
                  ? 'chatFailed'
                  : 'done',
          ),
        ),
      );

    return h(
      'div',
      {
        className: collapsed ? 'dk-root dk-chat-page dk-collapsed' : 'dk-root dk-chat-page',
        style: { '--dk-history-width': `${historyWidth}px` },
      },
      dialog,
      h(
        'aside',
        { className: 'dk-chat-rail', 'aria-label': t('historyHeading') },
        h(
          'div',
          { className: 'dk-rail-top' },
          h(
            'button',
            { type: 'button', className: 'dk-btn dk-btn-sm dk-btn-ghost', onClick: onClose },
            icons.arrowLeft(14),
            t('chatBack'),
          ),
          h(
            'button',
            {
              type: 'button',
              className: 'dk-btn dk-btn-icon dk-btn-ghost',
              title: t('chatNewSession'),
              'aria-label': t('chatNewSession'),
              onClick: () => openThread(),
            },
            icons.plus(15),
          ),
        ),
        h(
          'div',
          { className: 'dk-rail-controls' },
          h('button', { type: 'button', className: 'dk-btn dk-btn-sm', onClick: onAdd }, t('addAgent')),
          h(
            'div',
            { className: 'dk-search-row' },
            h(
              'div',
              { className: 'dk-search-wrap' },
              h('span', { className: 'dk-search-icon' }, icons.search(13)),
              h('input', {
                className: 'dk-search-input',
                type: 'search',
                'aria-label': t('searchPlaceholder'),
                value: search,
                placeholder: t('searchPlaceholder'),
                onInput: (event: { target: HTMLInputElement }) => setSearch(event.target.value),
              }),
            ),
            h(
              'button',
              {
                type: 'button',
                className: 'dk-btn dk-btn-icon dk-btn-ghost',
                title: t('refresh'),
                'aria-label': t('refresh'),
                disabled: loadingSessions,
                onClick: reloadSessions,
              },
              icons.refresh(loadingSessions, 12),
            ),
          ),
        ),
        h(
          'div',
          { className: 'dk-chat-session-list' },
          stateError ? h('div', { role: 'alert', className: 'dk-errbox' }, stateError) : null,
          attention.length
            ? h(
                'div',
                { className: 'dk-attention', 'aria-live': 'polite' },
                unread.length ? h('div', { className: 'dk-unread' }, t('unread'), ' · ', unread.length) : null,
                attention.map(alertButton),
              )
            : null,
          rows.slice(0, historyIndex),
          h(
            'div',
            { className: 'dk-history', hidden: !expanded && !query },
            sessionError
              ? h(
                  'div',
                  { className: 'dk-errbox', role: 'alert', style: { margin: '4px 2px 8px' } },
                  h('span', null, connectionError(sessionError, t)),
                  h(
                    'button',
                    {
                      type: 'button',
                      className: 'dk-btn dk-btn-sm',
                      style: { alignSelf: 'flex-start' },
                      onClick: () => setRefreshCount((count) => count + 1),
                    },
                    t('retry'),
                  ),
                  h('button', { type: 'button', className: 'dk-btn dk-btn-sm', onClick: onEdit }, t('editConnection')),
                )
              : null,
            matches?.length
              ? matches.map(sessionRow)
              : !sessionError
                ? h(
                    'div',
                    { className: 'dk-sessions-empty', role: 'status' },
                    t(!sessions ? 'loadingHistory' : query ? 'noHistoryMatch' : 'noHistory'),
                  )
                : null,
            nextCursor && sessions && sessions.length >= VIEW_LIMIT
              ? h('div', { className: 'dk-muted' }, t('pageLimit'))
              : nextCursor && !sessionError
                ? h(
                    'button',
                    {
                      type: 'button',
                      className: 'dk-btn dk-btn-sm',
                      disabled: loadingSessions,
                      onClick: () => setCursor(nextCursor),
                    },
                    query ? `${t('searchLoaded')} · ` : '',
                    t('moreSessions'),
                  )
                : null,
          ),
          rows.slice(historyIndex),
        ),
      ),
      h('div', {
        className: 'dk-divider',
        role: 'separator',
        tabIndex: 0,
        'aria-label': t('historyHeading'),
        'aria-orientation': 'vertical',
        'aria-valuemin': minWidth,
        'aria-valuemax': maxWidth,
        'aria-valuenow': historyWidth,
        onPointerDown: (event: PointerEvent & { currentTarget: HTMLElement }) => {
          if (event.button === 0 && event.isPrimary) event.currentTarget.setPointerCapture(event.pointerId);
        },
        onPointerMove: (event: PointerEvent & { currentTarget: HTMLElement }) => {
          const handle = event.currentTarget;
          if (!handle.hasPointerCapture(event.pointerId)) return;
          resizeHistory(handle, event.clientX - handle.parentElement!.getBoundingClientRect().left);
        },
        onDoubleClick: (event: { currentTarget: HTMLElement }) => resizeHistory(event.currentTarget, defaultWidth),
        onKeyDown: (event: KeyboardEvent & { currentTarget: HTMLElement }) => {
          if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return;
          event.preventDefault();
          resizeHistory(event.currentTarget, historyWidth + (event.key === 'ArrowLeft' ? -16 : 16));
        },
      }),
      h(
        'button',
        {
          type: 'button',
          className: 'dk-btn dk-btn-icon dk-btn-ghost dk-toggle',
          title: t(collapsed ? 'expand' : 'collapse'),
          'aria-label': t(collapsed ? 'expand' : 'collapse'),
          'aria-expanded': !collapsed,
          onClick: () => {
            hideHistory = !collapsed;
            setCollapsed(hideHistory);
          },
        },
        icons.panel(16),
        collapsed && attention.length ? h('span', { className: 'dk-count' }, attention.length) : null,
      ),
      feedback ? h('div', { className: 'dk-toast', role: 'status' }, feedback) : null,
      showNotice && notice ? h('div', { className: 'dk-notice', role: 'status' }, alertButton(notice)) : null,
      h(Thread, {
        updatePill,
        key: thread.key,
        agent,
        jobs,
        session: thread.id,
        title,
        lang,
        t,
        onSession: setShownSessionId,
        reloadSessions,
        refreshState,
      }),
    );
  };
}
