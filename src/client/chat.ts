import {
  type AgentSummary,
  ApiError,
  apiPost,
  type ChatPrimitives,
  type ClientContext,
  compareJobOrder,
  connectionError,
  errorMessage,
  isQueuedJob,
  isRunning,
  type JobSummary,
  type Language,
  MARKDOWN_LABELS,
  makeIcons,
  mergeRows,
  type ReactModule,
  renderApprovalQuestions,
  retain,
  type TimelineEntry,
  TOOL_STATUS_LABEL,
  type ToolActivitySummary,
  type ToolStatus,
  type TranscriptMessage,
  type Translate,
  untitled,
  VIEW_LIMIT,
} from './shared.js';

interface TranscriptPage {
  messages: TranscriptMessage[];
  before?: string;
  running?: boolean;
  awaitingApproval?: boolean;
}

// Retain the prefix only when the new tail overlaps it. An epoch reset or
// a gap needs a fresh cursor, otherwise pages from different histories mix.
export function mergeTranscript(
  current: TranscriptPage | null,
  page: TranscriptPage,
  olderCursor?: string,
): TranscriptPage {
  if (olderCursor) {
    if (!current || current.before !== olderCursor) return current ?? page;
    const messages = mergeRows(page.messages, current.messages, 'latest');
    return { ...current, messages, before: page.before === olderCursor ? undefined : page.before };
  }
  if (!page.before || !current || !page.messages.length) return page;
  const start = current.messages.findIndex((message) => message.id === page.messages[0]!.id);
  if (start < 0) return page;
  return {
    ...page,
    messages: mergeRows(current.messages.slice(0, start), page.messages, 'latest'),
    before: current.before,
  };
}

interface ThreadProps {
  updatePill: unknown;
  agent: AgentSummary;
  jobs: JobSummary[];
  session: string;
  title?: string;
  lang: Language;
  t: Translate;
  onSession: (sessionId: string) => void;
  reloadSessions: () => void;
  refreshState: () => Promise<void>;
}

export function makeChatThread(React: ReactModule, ctx: ClientContext, primitives: ChatPrimitives) {
  const h = React.createElement;
  const icons = makeIcons(React);
  const { CommandText, MarkdownText, UserMessageBubble } = primitives;
  type Submission = {
    message: string;
    sessionId: string;
    id: string;
    pending?: Promise<JobSummary>;
    failure?: string;
    retry?: boolean;
  };
  const submissions = new Map<string, Submission>();
  const views = new Map<
    string,
    { draft: string; top?: number; firstId?: string; before?: string; lastUpdate?: number }
  >();
  return function ChatThread({
    updatePill,
    agent,
    jobs,
    session,
    title,
    lang,
    t,
    onSession,
    reloadSessions,
    refreshState,
  }: ThreadProps) {
    const [sessionId, setSessionId] = React.useState(session);
    const submissionKey = (id: string) => JSON.stringify([agent.revision, id]);
    const viewKey = submissionKey(sessionId);
    const view = React.useRef(views.get(viewKey) ?? { draft: '' });
    const submission = React.useRef(submissions.get(viewKey));
    const [input, setInput] = React.useState(() => view.current.draft);
    const [sending, setSending] = React.useState(Boolean(submission.current?.pending));
    const [sendFailure, setSendFailure] = React.useState(
      submission.current?.pending ? undefined : submission.current?.failure,
    );
    const [newMessages, setNewMessages] = React.useState(false);
    const [acting, setActing] = React.useState(false);
    const [error, setError] = React.useState('');
    const [jobError, setJobError] = React.useState('');
    const [unavailableJobIds, setUnavailableJobIds] = React.useState<string[]>([]);
    const [historyError, setHistoryError] = React.useState('');
    const [transcript, setTranscript] = React.useState<TranscriptPage | null>(null);
    const history = transcript?.messages ?? null;
    const before = transcript?.before;
    const [historyJob, setHistoryJob] = React.useState<{ id: string; settled: boolean } | undefined>(undefined);
    const [historyAttempts, setHistoryAttempts] = React.useState(0);
    const remoteRunning = transcript?.running;
    const [olderError, setOlderError] = React.useState('');
    const [loadingOlder, setLoadingOlder] = React.useState(false);
    const olderRequest = React.useRef<AbortController | null>(null);
    const prependHeight = React.useRef<number | undefined>(undefined);
    const [turns, setTurns] = React.useState<JobSummary[]>([]);
    const [dismissedQueuedIds, setDismissedQueuedIds] = React.useState<string[]>([]);
    const belongsToSession = (job: JobSummary) =>
      Boolean(sessionId && job.sessionId === sessionId && job.agentId === agent.id);
    const [initialJob] = React.useState(() =>
      jobs.find((job) => belongsToSession(job) && isRunning(job) && !isQueuedJob(job)),
    );
    const [observation, setObservedJob] = React.useState(initialJob);
    const observedJob = observation?.summary
      ? (jobs.find((item) => item.id === observation.id && !item.summary) ?? observation)
      : observation;
    const latestProgressById = React.useRef(
      new Map<string, JobSummary>(initialJob ? [[initialJob.id, initialJob]] : []),
    );
    const [copyStatus, setCopyStatus] = React.useState('');
    const [copiedOk, setCopiedOk] = React.useState(false);
    const copyTimer = React.useRef<ReturnType<typeof setTimeout> | null>(null);
    const alive = React.useRef(false);
    const sendLock = React.useRef(false);
    const actionLock = React.useRef(false);
    const log = React.useRef<HTMLDivElement | null>(null);
    const composerRef = React.useRef<HTMLTextAreaElement | null>(null);
    const followTail = React.useRef(view.current.top === undefined);
    const restoreTop = React.useRef(view.current.top);
    React.useEffect(() => {
      retain(views, viewKey, view.current);
      return () => {
        if (views.get(viewKey) === view.current && !view.current.draft && view.current.top === undefined)
          views.delete(viewKey);
      };
    }, [viewKey]);
    const canReadHistory = Boolean(agent.supportsSessionMessages && sessionId);
    const isAvailableAndRunning = (job?: JobSummary) =>
      Boolean(job && !unavailableJobIds.includes(job.id) && isRunning(job));
    const isExecuting = (job?: JobSummary) => isAvailableAndRunning(job) && !isQueuedJob(job);
    const historyTarget = [
      observedJob,
      ...jobs.filter((job) => belongsToSession(job) && !isRunning(job)),
      turns.findLast((turn) => !isQueuedJob(turn)),
    ]
      .filter((item): item is JobSummary => !!item)
      .sort(compareJobOrder)
      .at(-1);
    const historyJobRunning = isExecuting(historyTarget) && historyTarget?.remoteStop !== 'unconfirmed';
    const readPage = (signal: AbortSignal, before?: string) =>
      apiPost<TranscriptPage>(
        ctx,
        '/api/dsh-knot/session-messages',
        { agentId: agent.id, revision: agent.revision, sessionId, before },
        20_000,
        signal,
      );
    const loadOlder = async () => {
      if (loadingOlder || !before) return;
      const controller = new AbortController();
      olderRequest.current = controller;
      setLoadingOlder(true);
      try {
        const page = await readPage(controller.signal, before);
        if (controller.signal.aborted) return;
        followTail.current = false;
        prependHeight.current = log.current?.scrollHeight;
        setTranscript((current) => (current ? mergeTranscript(current, page, before) : null));
        setOlderError('');
      } catch (error) {
        if (!controller.signal.aborted) setOlderError(errorMessage(error));
      } finally {
        if (!controller.signal.aborted) setLoadingOlder(false);
      }
    };

    React.useEffect(() => {
      alive.current = true;
      return () => {
        alive.current = false;
        olderRequest.current?.abort();
        if (copyTimer.current) clearTimeout(copyTimer.current);
      };
    }, []);

    React.useEffect(() => {
      const el = composerRef.current;
      if (!el) return;
      el.style.height = 'auto';
      el.style.height = `${Math.min(el.scrollHeight, 160)}px`;
    }, [input]);

    React.useEffect(() => {
      if (!canReadHistory) return;
      const controller = new AbortController();
      const jobId = historyTarget?.id;
      setHistoryError('');
      let timer: ReturnType<typeof setTimeout> | undefined;
      let failures = 0;
      const refresh = () =>
        void readPage(controller.signal)
          .then(async (page) => {
            if (controller.signal.aborted) return;
            // A saved pixel offset is relative to the first loaded row, not the newest page.
            const { firstId, before } = view.current;
            if (restoreTop.current !== undefined && firstId) {
              const deadline = AbortSignal.any([controller.signal, AbortSignal.timeout(15_000)]);
              for (
                let i = 0;
                i < 20 &&
                page.before &&
                page.messages.length < VIEW_LIMIT &&
                !page.messages.some((row) => row.id === firstId);
                i++
              ) {
                const older = await readPage(deadline, page.before);
                if (controller.signal.aborted) return;
                page = mergeTranscript(page, older, page.before);
              }
              const start = page.messages.findIndex((row) => row.id === firstId);
              if (start > 0) page = { ...page, before, messages: page.messages.slice(start) };
              if (start < 0) {
                restoreTop.current = undefined;
                followTail.current = true;
              }
            }
            setHistoryJob(jobId ? { id: jobId, settled: !historyJobRunning } : undefined);
            setHistoryError('');
            setTranscript((current) => mergeTranscript(current, page));
            failures = 0;
            if (page.running && !historyJobRunning) timer = setTimeout(refresh, 3000);
          })
          .catch((error: unknown) => {
            if (!controller.signal.aborted) {
              setHistoryError(errorMessage(error));
              if (failures < 3) timer = setTimeout(refresh, 3000 * 2 ** failures++);
            }
          });
      refresh();
      return () => {
        controller.abort();
        clearTimeout(timer);
      };
    }, [agent.id, agent.revision, canReadHistory, historyAttempts, historyJobRunning, historyTarget?.id, sessionId]);

    const ownRunning = turns.find(isExecuting);
    const listedRunning = jobs.find(
      (job) =>
        belongsToSession(job) &&
        isExecuting(job) &&
        !turns.some(({ id }) => id === job.id) &&
        (job.id !== observedJob?.id || isExecuting(observedJob)),
    );
    const activeJob = ownRunning ?? (isExecuting(observedJob) ? observedJob : listedRunning);
    const ownActiveId = ownRunning?.id;
    const turnById = new Map(turns.map((item) => [item.id, item]));
    const queuedMap = new Map<string, JobSummary>();
    for (const item of turns) {
      if (!unavailableJobIds.includes(item.id) && !dismissedQueuedIds.includes(item.id) && isQueuedJob(item)) {
        queuedMap.set(item.id, item);
      }
    }
    for (const item of jobs) {
      if (!belongsToSession(item) || unavailableJobIds.includes(item.id) || dismissedQueuedIds.includes(item.id))
        continue;
      const existingTurn = turnById.get(item.id);
      if (existingTurn && !isQueuedJob(existingTurn)) continue;
      if (isQueuedJob(item) && (!existingTurn || item.updatedAt >= existingTurn.updatedAt)) {
        queuedMap.set(item.id, existingTurn ? { ...item, prompt: existingTurn.prompt ?? item.prompt } : item);
      }
    }
    const queuedJobs = [...queuedMap.values()].sort(compareJobOrder);
    const progressJob = activeJob?.remoteStop === 'unconfirmed' ? undefined : (activeJob ?? queuedJobs[0]);
    const progressId = progressJob?.id;
    const progressIsOwn = Boolean(progressId && turnById.has(progressId));
    const historyPending = canReadHistory && !history && !historyError && !turns.length;
    const waitForScroll = historyPending || (restoreTop.current !== undefined && canReadHistory && !history);
    const canQueue = Boolean(activeJob && sessionId && !activeJob.remoteStop);
    const composerBlocked = Boolean((remoteRunning && !activeJob) || historyPending || (activeJob && !canQueue));

    const applyProgress = React.useCallback(
      (job: JobSummary, own: boolean) => {
        if (!alive.current) return;
        const previous = latestProgressById.current.get(job.id);
        if (previous && (previous.updatedAt > job.updatedAt || (!isRunning(previous) && isRunning(job)))) return;
        latestProgressById.current.set(job.id, job);
        if (latestProgressById.current.size > 50) {
          const oldest = latestProgressById.current.keys().next().value;
          if (oldest !== undefined) latestProgressById.current.delete(oldest);
        }
        if (own) {
          setTurns((current) =>
            current.map((item) => (item.id === job.id ? { ...job, prompt: item.prompt ?? job.prompt } : item)),
          );
        } else if (!isQueuedJob(job)) {
          setObservedJob(job);
        }
        if (job.sessionId) {
          if (!session && views.get(submissionKey('')) === view.current) views.delete(submissionKey(''));
          setSessionId(job.sessionId);
          onSession(job.sessionId);
        }
        if (!isRunning(job)) {
          reloadSessions();
          void refreshState();
        }
      },
      [onSession, reloadSessions, refreshState],
    );

    React.useEffect(() => {
      if (activeJob?.remoteStop !== 'unconfirmed') return;
      const settled = jobs.find((job) => job.id === activeJob.id && !isRunning(job));
      if (settled) applyProgress(settled, settled.id === ownActiveId);
    }, [activeJob, jobs, ownActiveId, applyProgress]);

    React.useEffect(() => {
      if (!turns.some(isQueuedJob)) return;
      const listedById = new Map(jobs.map((job) => [job.id, job]));
      setTurns((current) => {
        let changed = false;
        const next = current.map((item) => {
          const listed = listedById.get(item.id);
          if (!listed) return item;
          if (
            (isQueuedJob(item) && !isQueuedJob(listed)) ||
            (listed.updatedAt > item.updatedAt && (isRunning(item) || !isRunning(listed)))
          ) {
            changed = true;
            return { ...listed, prompt: item.prompt ?? listed.prompt };
          }
          return item;
        });
        return changed ? next : current;
      });
    }, [jobs, turns]);

    React.useEffect(() => {
      if (!progressId) return;
      const controller = new AbortController();
      let timer: ReturnType<typeof setTimeout> | undefined;
      let known = '';
      const poll = async () => {
        let delay = typeof document !== 'undefined' && document.hidden ? 5000 : 400;
        try {
          const job = await apiPost<JobSummary | null>(
            ctx,
            '/api/dsh-knot/job',
            { agentId: agent.id, revision: agent.revision, jobId: progressId, known },
            8_000,
            controller.signal,
          );
          if (controller.signal.aborted) return;
          setJobError('');
          if (!job) {
            timer = setTimeout(() => void poll(), delay);
            return;
          }
          known = job.version ?? '';
          applyProgress(job, progressIsOwn);
          if (!isRunning(job) || job.remoteStop === 'unconfirmed') return;
        } catch (error) {
          if (controller.signal.aborted) return;
          setJobError(errorMessage(error));
          if (error instanceof ApiError && (error.status === 404 || error.status === 409)) {
            setUnavailableJobIds((current) => [...current.slice(-49), progressId]);
            void refreshState();
            return;
          }
          delay = 2_000;
        }
        timer = setTimeout(() => void poll(), delay);
      };
      void poll();
      return () => {
        controller.abort();
        clearTimeout(timer);
      };
    }, [progressId, progressIsOwn, agent.id, agent.revision, applyProgress, refreshState]);

    const latestUpdate = Math.max(
      observedJob?.updatedAt ?? 0,
      ...turns.map((job) => job.updatedAt),
      ...jobs.filter(belongsToSession).map((job) => job.updatedAt),
    );
    const lastTail = React.useRef<TranscriptMessage | null | undefined>(undefined);
    const jumpToLatest = () => {
      followTail.current = true;
      restoreTop.current = undefined;
      view.current.top = undefined;
      view.current.lastUpdate = latestUpdate;
      setNewMessages(false);
      if (log.current) log.current.scrollTop = log.current.scrollHeight;
    };
    React.useEffect(() => {
      const tail = history?.at(-1) ?? null;
      const previous = lastTail.current;
      if (history) lastTail.current = tail;
      const el = log.current;
      if (!el || waitForScroll) return;
      if (prependHeight.current !== undefined) {
        el.scrollTop += el.scrollHeight - prependHeight.current;
        prependHeight.current = undefined;
        return;
      }
      if (followTail.current) jumpToLatest();
      else {
        if (restoreTop.current !== undefined) {
          el.scrollTop = restoreTop.current;
          restoreTop.current = undefined;
        }
        const changed =
          previous !== undefined &&
          tail &&
          (tail.id !== previous?.id ||
            tail.text !== previous.text ||
            tail.thought !== previous.thought ||
            tail.error !== previous.error ||
            tail.tools?.at(-1)?.status !== previous.tools?.at(-1)?.status);
        if (changed || latestUpdate > (view.current.lastUpdate ?? latestUpdate)) setNewMessages(true);
      }
    }, [history, waitForScroll, latestUpdate, sending, sendFailure]);

    const send = () => {
      const message = input.trim();
      if (!message || composerBlocked || sendLock.current || actionLock.current || sending) return;
      const previous = submissions.get(viewKey);
      if (previous?.pending) return;
      const retry = previous?.message === message && previous.sessionId === sessionId;
      const id = retry
        ? previous.id
        : Array.from(crypto.getRandomValues(new Uint8Array(16)), (byte) => byte.toString(16).padStart(2, '0')).join('');
      const request: Submission = { message, sessionId, id, retry };
      retain(submissions, viewKey, request);
      submission.current = request;
      sendLock.current = true;
      view.current.draft = '';
      setInput('');
      setSendFailure(undefined);
      setSending(true);
      setError('');
      setJobError('');
      jumpToLatest();
      request.pending = apiPost<JobSummary>(
        ctx,
        '/api/dsh-knot/ask',
        {
          agentId: agent.id,
          revision: agent.revision,
          message,
          clientMessageId: id,
          ...(sessionId ? { sessionId, queue: true } : {}),
        },
        15_000,
      );
      // Acknowledgements can arrive while the user is viewing another thread.
      request.pending.then(
        () => void refreshState(),
        (error: unknown) => {
          request.failure = errorMessage(error);
        },
      );
    };

    React.useEffect(() => {
      const request = submission.current;
      if (!sending || !request?.pending) return;
      let detached = false;
      void request.pending
        .then(
          (acknowledged) => {
            if (detached) return;
            const job =
              jobs.find((item) => item.id === acknowledged.id && item.updatedAt >= acknowledged.updatedAt) ??
              acknowledged;
            if (submissions.get(viewKey) === request) submissions.delete(viewKey);
            submission.current = undefined;
            view.current.draft = '';
            setInput('');
            if (job.id === initialJob?.id || (request.retry && job.status === 'completed' && canReadHistory)) {
              applyProgress(job, false);
            } else {
              setTurns((current) => [
                ...current.filter(({ id }) => id !== job.id).slice(-29),
                { ...job, prompt: request.message },
              ]);
              if (!isQueuedJob(job)) applyProgress(job, true);
            }
          },
          (error: unknown) => {
            if (detached) return;
            request.pending = undefined;
            view.current.draft = request.message;
            setInput(request.message);
            setSendFailure(errorMessage(error));
          },
        )
        .finally(() => {
          if (!detached) {
            sendLock.current = false;
            setSending(false);
          }
        });
      return () => {
        detached = true;
      };
    }, [sending]);

    const actOnJob = async (path: 'cancel' | 'respond', job: JobSummary, fields: Record<string, unknown> = {}) => {
      if (actionLock.current) return;
      actionLock.current = true;
      setActing(true);
      setError('');
      try {
        const updated = await apiPost<JobSummary>(ctx, `/api/dsh-knot/${path}`, { jobId: job.id, ...fields }, 15_000);
        applyProgress(updated, job.id === ownActiveId);
      } catch (error) {
        if (alive.current) setError(errorMessage(error));
      } finally {
        actionLock.current = false;
        if (alive.current) setActing(false);
      }
    };

    const removeQueuedJob = async (job: JobSummary) => {
      if (actionLock.current) return;
      actionLock.current = true;
      setActing(true);
      setError('');
      try {
        await apiPost<JobSummary>(ctx, '/api/dsh-knot/cancel', { jobId: job.id, queuedOnly: true }, 15_000);
        if (alive.current) {
          setDismissedQueuedIds((current) => (current.includes(job.id) ? current : [...current.slice(-49), job.id]));
          setTurns((current) => current.filter((item) => item.id !== job.id));
        }
      } catch (error) {
        if (alive.current) setError(errorMessage(error));
      } finally {
        actionLock.current = false;
        if (alive.current) setActing(false);
      }
      void refreshState();
    };

    const copyPrompt = async () => {
      if (copyTimer.current) clearTimeout(copyTimer.current);
      try {
        await navigator.clipboard.writeText(
          `Use agent_continue on agent "${agent.id}" session "${sessionId}" to continue our previous discussion.`,
        );
        if (!alive.current) return;
        setCopiedOk(true);
        setCopyStatus(t('copiedContinue'));
      } catch {
        if (!alive.current) return;
        setCopiedOk(false);
        setCopyStatus(t('chatCopyError'));
      }
      copyTimer.current = setTimeout(() => {
        copyTimer.current = null;
        if (!alive.current) return;
        setCopiedOk(false);
        setCopyStatus('');
      }, 2600);
    };

    const toolStateClass = (toolStatus: ToolStatus): string =>
      toolStatus === 'completed'
        ? 'dk-chat-activity-state is-ok'
        : toolStatus === 'failed'
          ? 'dk-chat-activity-state is-err'
          : toolStatus === 'running'
            ? 'dk-chat-activity-state is-run'
            : 'dk-chat-activity-state';

    const renderAssistant = (key: string | undefined, children: unknown[]) =>
      h(
        'div',
        { ...(key ? { key } : {}), className: 'dk-chat-assistant' },
        h('span', { className: 'dk-chat-mark', 'aria-hidden': true }, icons.knot(13)),
        h('div', { className: 'dk-chat-assistant-body' }, ...children),
      );

    const renderThoughtBlock = (key: string, text: string, streaming = false) =>
      h(
        'details',
        { key, className: 'dk-chat-activity' },
        h('summary', null, icons.chevronRight(13, 'dk-chat-activity-chevron'), h('span', null, t('chatThought'))),
        h(MarkdownText, {
          className: 'dk-chat-thought',
          text,
          streaming,
          labels: MARKDOWN_LABELS[lang],
          variant: 'compact',
          omitHtml: true,
        }),
      );

    const renderToolGroup = (key: string, toolItems: ToolActivitySummary[]) => {
      const running = toolItems.filter((tool) => tool.status === 'running');
      const single = toolItems.length === 1 ? toolItems[0] : undefined;
      return h(
        'details',
        { key, className: 'dk-chat-activity' },
        h(
          'summary',
          null,
          icons.chevronRight(13, 'dk-chat-activity-chevron'),
          h('span', null, `${t('chatToolActivity')} · ${toolItems.length}`),
          running.length
            ? h(
                'span',
                { className: 'dk-chat-activity-state is-run', role: 'status' },
                `· ${t('chatToolRunning')} ${running.map(({ name, title }) => title ?? name).join(', ')}`,
              )
            : single
              ? h('span', { className: 'dk-chat-activity-name dk-mono' }, `· ${single.title ?? single.name}`)
              : null,
        ),
        h(
          'ul',
          null,
          toolItems.map((tool) =>
            h(
              'li',
              { key: tool.id },
              h('span', { className: 'dk-chat-activity-name dk-mono' }, tool.title ?? tool.name),
              h('span', { className: toolStateClass(tool.status) }, t(TOOL_STATUS_LABEL[tool.status])),
              tool.inputPreview
                ? h(CommandText, {
                    className: 'dk-chat-activity-input',
                    text: tool.inputPreview,
                    label: t('chatToolInput'),
                  })
                : null,
            ),
          ),
        ),
      );
    };

    const renderTextBlock = (key: string, text: string, streaming = false) =>
      h(
        'div',
        { key, className: 'dk-chat-markdown' },
        h(MarkdownText, { text, streaming, labels: MARKDOWN_LABELS[lang], omitHtml: true }),
      );

    interface MatchedLiveTurn {
      startIndex: number;
      endIndex: number;
      persistedTurn: TranscriptMessage[];
    }

    const matchTurnInHistory = (job: JobSummary, nextJob?: JobSummary): MatchedLiveTurn | undefined => {
      if (!history?.length) return undefined;
      // The daemon echoes Knot's client ID even for repeated or truncated prompts.
      if (job.remoteMessageId) {
        const startIndex = history.findIndex(
          (item) => item.role === 'user' && item.remoteMessageId === job.remoteMessageId,
        );
        if (startIndex < 0) return undefined;
        const next = history.findIndex((item, index) => index > startIndex && item.role === 'user');
        const endIndex = next < 0 ? history.length : next;
        return { startIndex, endIndex, persistedTurn: history.slice(startIndex, endIndex) };
      }
      if (!historyJob) return undefined;
      const observed = historyJob.id === job.id;
      const completedQueued = job.wasQueued && job.status === 'completed';
      const baseline = job.historyBaseline;
      if (!baseline) {
        if (!completedQueued || !job.prompt || !job.text) return undefined;
        let match: MatchedLiveTurn | undefined;
        for (let startIndex = 0; startIndex < history.length; startIndex++) {
          const user = history[startIndex];
          if (user?.role !== 'user' || user.text !== job.prompt) continue;
          const nextUser = history.findIndex((message, index) => index > startIndex && message.role === 'user');
          const endIndex = nextUser < 0 ? history.length : nextUser;
          const response = history.slice(startIndex + 1, endIndex);
          if (response.map(({ text }) => text).join('') !== job.text) continue;
          if (match) return undefined;
          match = { startIndex, endIndex, persistedTurn: [user, ...response] };
        }
        return match;
      }
      // Prefer the next job's pre-run tail even when this job triggered the history read.
      const nextTail = nextJob?.historyBaseline?.lastId;
      const nextBoundary = history.findIndex((message) => message.id === nextTail) + 1;
      let endIndex = nextBoundary || (observed ? history.length : 0);
      if (!endIndex || (!observed && isRunning(job))) return undefined;
      const boundary = history.findIndex((message) => message.id === baseline.lastId);
      if (baseline.length > 0 && boundary < 0) return undefined;
      const turnStart = history.findIndex((message, index) => index > boundary && message.role === 'user');
      if (turnStart < 0 || turnStart >= endIndex || history[turnStart]?.text !== job.prompt) return undefined;
      if (completedQueued && !nextBoundary) {
        const nextUser = history.findIndex((message, index) => index > turnStart && message.role === 'user');
        if (nextUser >= 0) endIndex = nextUser;
      }
      const lastTurnAssistant = history.slice(turnStart + 1, endIndex);
      const lastMessage = history[endIndex - 1];
      // A session may be advanced outside Knot. Multiple new prompts do not identify this job.
      if (lastTurnAssistant.some((message) => message.role === 'user')) return undefined;
      const match = { startIndex: turnStart, endIndex, persistedTurn: history.slice(turnStart, endIndex) };
      if (lastMessage?.role === 'user') return match;
      if (observed && (isAvailableAndRunning(job) || !historyJob.settled)) return undefined;

      const joinedAssistantText = lastTurnAssistant.map((item) => item.text).join('');
      const replyMatches =
        lastMessage?.role === 'assistant' &&
        Boolean(job.text) &&
        (lastMessage.text === job.text ||
          joinedAssistantText === job.text ||
          (Boolean(lastMessage.text) && job.text.endsWith(lastMessage.text)));
      // Never attach a previous/persisted assistant answer to a failed or cancelled run that produced no reply.
      const contentMatches =
        (job.status === 'completed' || Boolean(job.text)) &&
        (replyMatches || (job.status === 'completed' && !job.text && lastTurnAssistant.length > 0));
      return contentMatches ? match : undefined;
    };

    const liveJob = (isExecuting(observedJob) ? observedJob : listedRunning) ?? observedJob;
    const liveIsOwnTurn = Boolean(liveJob && turns.some(({ id }) => id === liveJob.id));
    const fallbackJobs = jobs.filter(
      (job) =>
        belongsToSession(job) &&
        !isQueuedJob(job) &&
        !dismissedQueuedIds.includes(job.id) &&
        !turnById.has(job.id) &&
        job.id !== liveJob?.id &&
        (!agent.supportsSessionMessages ||
          (!history?.length && (!!historyError || !!history) && !job.summary) ||
          job.status === 'failed' ||
          (job.status === 'cancelled' && !!job.error) ||
          (job.wasQueued && (job.status === 'completed' || Boolean(job.error)) && !isRunning(job))),
    );

    type TurnSegment =
      | { kind: 'thought'; text: string }
      | { kind: 'commentary'; text: string }
      | { kind: 'tool'; tool: ToolActivitySummary }
      | { kind: 'text'; text: string };

    const mergeToolDetails = (live: ToolActivitySummary, persisted?: ToolActivitySummary): ToolActivitySummary => {
      const name = live.name && live.name !== 'tool' ? live.name : persisted?.name || live.name;
      const title = live.title || persisted?.title;
      const inputPreview = live.inputPreview || persisted?.inputPreview;
      return {
        ...persisted,
        ...live,
        name,
        status: live.status,
        ...(title ? { title } : {}),
        ...(inputPreview ? { inputPreview } : {}),
      };
    };

    const mergeTurnSegments = (live: TurnSegment[], persisted: TurnSegment[]): TurnSegment[] => {
      if (!persisted.length) return live;
      if (!live.length) return persisted;
      const liveAnswer = live.filter((segment) => segment.kind === 'text').map((segment) => segment.text);
      const finalTextIndex = persisted.findLastIndex((segment) => segment.kind === 'text');
      const finalText = persisted[finalTextIndex];
      // History can store the full answer across tools in one row. Keep the live fragments at their original positions.
      if (liveAnswer.length > 1 && finalText?.kind === 'text' && finalText.text.trim() === liveAnswer.join('').trim()) {
        persisted = persisted.filter((_, index) => index !== finalTextIndex);
      }
      const thoughtsMatch = (a: string, b: string): boolean => {
        const ta = a.trim();
        const tb = b.trim();
        return Boolean(ta && tb && (ta === tb || ta.includes(tb) || tb.includes(ta)));
      };
      const matchWeight = (p: TurnSegment, l: TurnSegment): number => {
        if (p.kind === 'tool' && l.kind === 'tool') return p.tool.id === l.tool.id ? 3 : 0;
        if (p.kind === 'text' && (l.kind === 'text' || l.kind === 'commentary')) {
          return p.text.trim() && p.text.trim() === l.text.trim() ? 2 : 0;
        }
        if (p.kind === 'thought' && l.kind === 'thought') return thoughtsMatch(p.text, l.text) ? 1 : 0;
        return 0;
      };
      const P = persisted.length;
      const L = live.length;
      const dp: number[][] = Array.from({ length: P + 1 }, () => new Array<number>(L + 1).fill(0));
      for (let i = P - 1; i >= 0; i--) {
        for (let j = L - 1; j >= 0; j--) {
          let best = Math.max(dp[i + 1]![j]!, dp[i]![j + 1]!);
          const weight = matchWeight(persisted[i]!, live[j]!);
          if (weight > 0) best = Math.max(best, weight + dp[i + 1]![j + 1]!);
          dp[i]![j] = best;
        }
      }
      const anchors: Array<[number, number]> = [];
      let pi = 0;
      let li = 0;
      while (pi < P && li < L) {
        const weight = matchWeight(persisted[pi]!, live[li]!);
        if (weight > 0 && dp[pi]![li] === weight + dp[pi + 1]![li + 1]!) {
          anchors.push([pi, li]);
          pi++;
          li++;
        } else if (dp[pi + 1]![li]! >= dp[pi]![li + 1]!) {
          pi++;
        } else {
          li++;
        }
      }

      const persistedToolById = new Map<string, ToolActivitySummary>();
      for (const seg of persisted) {
        if (seg.kind === 'tool' && !persistedToolById.has(seg.tool.id)) persistedToolById.set(seg.tool.id, seg.tool);
      }
      const liveToolIds = new Set<string>();
      for (const seg of live) {
        if (seg.kind === 'tool') liveToolIds.add(seg.tool.id);
      }
      const emittedToolIds = new Set<string>();
      const merged: TurnSegment[] = [];

      const emitGap = (pStart: number, pEnd: number, lStart: number, lEnd: number) => {
        const unmatchedP = persisted.slice(pStart, pEnd);
        const unmatchedL = live.slice(lStart, lEnd);
        const persistedTexts = unmatchedP
          .filter((seg): seg is { kind: 'text'; text: string } => seg.kind === 'text')
          .map((seg) => seg.text.trim())
          .filter(Boolean);
        const joinedPersisted = persistedTexts.join('');
        const joinedPersistedLines = persistedTexts.join('\n');

        for (const seg of unmatchedP) {
          if (seg.kind === 'tool') {
            // Tools with a live timeline position are emitted at their live slot (merged with persisted details).
            if (liveToolIds.has(seg.tool.id) || emittedToolIds.has(seg.tool.id)) continue;
            emittedToolIds.add(seg.tool.id);
          }
          merged.push(seg);
        }
        for (const seg of unmatchedL) {
          if (seg.kind === 'tool') {
            if (emittedToolIds.has(seg.tool.id)) continue;
            emittedToolIds.add(seg.tool.id);
            merged.push({ kind: 'tool', tool: mergeToolDetails(seg.tool, persistedToolById.get(seg.tool.id)) });
            continue;
          }
          if (
            (seg.kind === 'text' || seg.kind === 'commentary') &&
            persistedTexts.length > 0 &&
            (seg.text.trim() === joinedPersisted || seg.text.trim() === joinedPersistedLines)
          ) {
            continue;
          }
          merged.push(seg);
        }
      };

      let prevP = 0;
      let prevL = 0;
      for (const [anchorP, anchorL] of anchors) {
        emitGap(prevP, anchorP, prevL, anchorL);
        const pSeg = persisted[anchorP]!;
        const lSeg = live[anchorL]!;
        if (pSeg.kind === 'tool' && lSeg.kind === 'tool') {
          if (!emittedToolIds.has(lSeg.tool.id)) {
            emittedToolIds.add(lSeg.tool.id);
            merged.push({ kind: 'tool', tool: mergeToolDetails(lSeg.tool, pSeg.tool) });
          }
        } else if (pSeg.kind === 'thought' && lSeg.kind === 'thought') {
          merged.push({
            kind: 'thought',
            text: pSeg.text.trim().length > lSeg.text.trim().length ? pSeg.text : lSeg.text,
          });
        } else {
          merged.push(lSeg);
        }
        prevP = anchorP + 1;
        prevL = anchorL + 1;
      }
      emitGap(prevP, P, prevL, L);
      return merged;
    };

    const renderJob = (job: JobSummary, matchedTurn?: MatchedLiveTurn) => {
      const active = isAvailableAndRunning(job);
      const approval = active ? job.pendingApproval : undefined;
      const releaseAvailable = active && job.remoteStop === 'unconfirmed';
      const released = job.remoteStop === 'unconfirmed-released';
      const status =
        job.remoteStop === 'pending'
          ? 'chatStopping'
          : job.remoteStop === 'unconfirmed'
            ? 'chatStopUnconfirmed'
            : approval
              ? 'wantsApproval'
              : 'chatPreparing';
      const terminalNotice = !released && (job.status === 'failed' || (job.status === 'cancelled' && !job.remoteStop));
      const persistedTurn = matchedTurn?.persistedTurn ?? [];
      const persistedUser = persistedTurn.find((item) => item.role === 'user');
      const persistedAssistant = persistedTurn.filter((item) => item.role === 'assistant');
      const persistedError = persistedAssistant.findLast((item) => item.error)?.error;
      const persistedText = persistedAssistant.map((item) => item.text).join('');
      const liveIncludesHistory = !!job.text && !!persistedText && job.text.startsWith(persistedText);
      const historyExtendsLive =
        !!job.text && persistedText.length > job.text.length && persistedText.startsWith(job.text);
      const promptText = persistedUser?.text ?? job.prompt;

      const liveToolById = new Map<string, ToolActivitySummary>((job.tools ?? []).map((tool) => [tool.id, tool]));
      const effectiveTimeline: TimelineEntry[] = job.timeline?.length
        ? job.timeline
        : [
            ...(job.thought ? [{ kind: 'thought' as const, text: job.thought }] : []),
            ...(job.tools ?? []).map((tool) => ({ kind: 'tool' as const, toolId: tool.id })),
            ...(job.text ? [{ kind: 'text' as const, text: job.text }] : []),
          ];
      const liveSegments: TurnSegment[] = [];
      for (const entry of effectiveTimeline) {
        if (entry.kind === 'tool') {
          const tool = liveToolById.get(entry.toolId);
          if (tool) liveSegments.push({ kind: 'tool', tool });
        } else if (entry.text) {
          liveSegments.push(entry);
        }
      }
      if (job.text && !liveSegments.some((segment) => segment.kind === 'text')) {
        liveSegments.push({ kind: 'text', text: job.text });
      }
      const persistedSegments: TurnSegment[] = [];
      for (const msg of persistedAssistant) {
        if (msg.thought) persistedSegments.push({ kind: 'thought', text: msg.thought });
        if (!liveIncludesHistory && msg.text.trim()) persistedSegments.push({ kind: 'text', text: msg.text });
        for (const tool of msg.tools ?? []) persistedSegments.push({ kind: 'tool', tool });
      }
      const mergedSegments = mergeTurnSegments(
        historyExtendsLive ? liveSegments.filter((segment) => segment.kind !== 'text') : liveSegments,
        persistedSegments,
      );

      const contentParts: unknown[] = [];
      let pendingTools: ToolActivitySummary[] = [];
      const flushTools = (suffix: string) => {
        if (pendingTools.length > 0) {
          contentParts.push(renderToolGroup(`tools-${suffix}`, pendingTools));
          pendingTools = [];
        }
      };
      mergedSegments.forEach((segment, index) => {
        if (segment.kind === 'tool') {
          pendingTools.push(segment.tool);
          return;
        }
        flushTools(`seg-${index}`);
        if (segment.kind === 'thought') {
          contentParts.push(renderThoughtBlock(`thought-${index}`, segment.text, active));
        } else {
          contentParts.push(renderTextBlock(`${segment.kind}-${index}`, segment.text, active));
        }
      });
      flushTools('tail');

      const hasPrompt = Boolean(promptText);
      const hasAssistantContent = Boolean(
        contentParts.length > 0 || active || approval || terminalNotice || released || persistedError,
      );
      if (!hasPrompt && !hasAssistantContent) return null;
      const assistantParts = [
        ...contentParts,
        active
          ? h(
              'div',
              { key: 'status', className: 'dk-chat-status' },
              h('span', { className: 'dk-dot dk-dot-live', 'aria-hidden': true }),
              h('span', { role: 'status' }, t(status)),
              h(
                'button',
                {
                  type: 'button',
                  className: 'dk-btn dk-btn-sm',
                  disabled: acting || job.remoteStop === 'pending',
                  onClick: () => void actOnJob('cancel', job),
                },
                icons.stop(11),
                t('stopTask'),
              ),
            )
          : null,
        releaseAvailable || released
          ? h(
              'div',
              { key: 'stop-recovery', className: 'dk-warnbox' },
              released ? h('div', { role: 'status' }, t('chatStopUnconfirmedReleased')) : null,
              h('div', { className: 'dk-muted' }, t('chatRemoteMayRun')),
              releaseAvailable
                ? h(
                    'button',
                    {
                      type: 'button',
                      className: 'dk-btn dk-btn-sm',
                      disabled: acting,
                      onClick: () => void actOnJob('cancel', job, { releaseUnconfirmed: true }),
                    },
                    t('chatReleaseLocalSession'),
                  )
                : null,
            )
          : null,
        approval
          ? h(
              'div',
              { key: 'approval', className: 'dk-warnbox' },
              h('div', { style: { fontWeight: 600, fontSize: '12.5px' } }, t('wantsApproval')),
              h('pre', { className: 'dk-pre dk-mono' }, approval.text ?? approval.requestId),
              h(
                'div',
                { style: { display: 'flex', flexWrap: 'wrap', gap: '6px' } },
                agent.supportsRespond !== false && approval.questions?.length
                  ? renderApprovalQuestions(
                      h,
                      t,
                      approval,
                      acting,
                      (choice) => void actOnJob('respond', job, { requestId: approval.requestId, choice }),
                    )
                  : agent.supportsRespond !== false && approval.choices.length
                    ? approval.choices.map((choice) =>
                        h(
                          'button',
                          {
                            key: choice,
                            type: 'button',
                            className: /deny|reject|no/i.test(choice)
                              ? 'dk-btn dk-btn-sm dk-btn-danger-armed'
                              : 'dk-btn dk-btn-sm dk-btn-primary',
                            disabled: acting,
                            onClick: () => void actOnJob('respond', job, { requestId: approval.requestId, choice }),
                          },
                          choice,
                        ),
                      )
                    : h('div', { className: 'dk-muted' }, t('approveRemotely')),
              ),
            )
          : null,
        persistedError && persistedError !== job.error
          ? h('div', { key: 'remote-error', className: 'dk-errbox', role: 'alert' }, persistedError)
          : null,
        terminalNotice
          ? h(
              'div',
              {
                key: 'terminal',
                className: job.status === 'failed' ? 'dk-errbox' : 'dk-muted',
                role: 'status',
              },
              t(job.status === 'failed' ? 'chatFailed' : 'chatCancelled'),
              job.error ? ` · ${job.error}` : '',
            )
          : null,
      ];
      return h(
        'div',
        { key: job.id, className: 'dk-chat-turn' },
        hasPrompt ? h(UserMessageBubble, { className: 'dk-chat-user' }, promptText) : null,
        hasAssistantContent ? renderAssistant(undefined, assistantParts) : null,
      );
    };

    const renderConversation = () => {
      const displayJobs = [
        ...fallbackJobs.sort(compareJobOrder).slice(-20),
        ...turns.filter((job) => !isQueuedJob(job) && !dismissedQueuedIds.includes(job.id)),
        ...(liveJob && !liveIsOwnTurn && !isQueuedJob(liveJob) && !dismissedQueuedIds.includes(liveJob.id)
          ? [liveJob]
          : []),
      ].sort(compareJobOrder);
      if (!history?.length) return displayJobs.map((job) => renderJob(job));
      const boundaryJobs = [...displayJobs, ...jobs.filter(belongsToSession)]
        .filter((job) => job.historyBaseline?.lastId)
        .sort(compareJobOrder);
      const matches = displayJobs.map((job) =>
        matchTurnInHistory(
          job,
          boundaryJobs.find((next) => compareJobOrder(next, job) > 0),
        ),
      );
      const matchedJobIndexes = new Map<number, number>();
      matches.forEach((match, index) => {
        if (match) matchedJobIndexes.set(match.startIndex, index);
      });
      const items: unknown[] = [];
      let nextJobIndex = 0;
      let assistantBatch: TranscriptMessage[] = [];
      const flushAssistantBatch = () => {
        if (!assistantBatch.length) return;
        const first = assistantBatch[0]!;
        const parts: unknown[] = [];
        for (const msg of assistantBatch) {
          if (msg.error) parts.push(h('div', { key: msg.id, className: 'dk-errbox', role: 'alert' }, msg.error));
          if (msg.thought) parts.push(renderThoughtBlock(`${msg.id}-thought`, msg.thought));
          if (msg.text.trim()) parts.push(renderTextBlock(`${msg.id}-text`, msg.text));
          if (msg.tools?.length) parts.push(renderToolGroup(`${msg.id}-tools`, msg.tools));
        }
        if (parts.length) items.push(renderAssistant(first.id, parts));
        assistantBatch = [];
      };
      for (let index = 0; index < history.length; index++) {
        const matchedJobIndex = matchedJobIndexes.get(index);
        if (matchedJobIndex !== undefined && matchedJobIndex >= nextJobIndex) {
          flushAssistantBatch();
          while (nextJobIndex < matchedJobIndex) {
            items.push(renderJob(displayJobs[nextJobIndex]!));
            nextJobIndex++;
          }
          const match = matches[matchedJobIndex]!;
          items.push(renderJob(displayJobs[nextJobIndex++]!, match));
          index = match.endIndex - 1;
          continue;
        }
        const message = history[index]!;
        if (message.role === 'user') {
          flushAssistantBatch();
          items.push(h(UserMessageBubble, { key: message.id, className: 'dk-chat-user' }, message.text));
        } else {
          assistantBatch.push(message);
        }
      }
      flushAssistantBatch();
      for (; nextJobIndex < displayJobs.length; nextJobIndex++) {
        items.push(renderJob(displayJobs[nextJobIndex]!));
      }
      return items;
    };

    const firstPrompt = history
      ?.find((message) => message.role === 'user')
      ?.text.trim()
      .slice(0, 64);

    return h(
      'section',
      { className: 'dk-chat-thread', 'aria-label': title || t('chatHeading') },
      h(
        'div',
        { className: 'dk-chat-thread-header' },
        h(
          'div',
          { className: 'dk-chat-thread-left' },
          h(
            'h2',
            { title: title || sessionId },
            (title === untitled(sessionId, t) ? undefined : title) ||
              firstPrompt ||
              (sessionId ? untitled(sessionId, t) : t('chatNewSession')),
          ),
          h('span', { className: 'dk-chat-thread-agent', title: agent.id }, agent.paseoProvider ?? agent.id),
          updatePill,
        ),
        sessionId
          ? h(
              'button',
              {
                type: 'button',
                className: 'dk-btn dk-btn-sm dk-btn-ghost',
                onClick: () => void copyPrompt(),
              },
              copiedOk ? icons.check(13) : icons.copy(13),
              copiedOk ? t('copiedShort') : t('continuePrompt'),
            )
          : null,
      ),
      h(
        'div',
        {
          className: 'dk-chat-log',
          ref: log,
          onScroll: ({ currentTarget }: { currentTarget: HTMLDivElement }) => {
            if (waitForScroll) return;
            followTail.current = currentTarget.scrollHeight - currentTarget.scrollTop - currentTarget.clientHeight < 12;
            view.current.top = followTail.current ? undefined : currentTarget.scrollTop;
            view.current.firstId = followTail.current ? undefined : history?.[0]?.id;
            view.current.before = before;
            if (followTail.current) {
              setNewMessages(false);
              view.current.lastUpdate = latestUpdate;
            }
          },
        },
        h(
          'div',
          { className: 'dk-chat-messages' },
          before && olderError
            ? h('div', { className: 'dk-errbox', role: 'alert' }, connectionError(olderError, t))
            : null,
          before && history && history.length >= VIEW_LIMIT
            ? h('div', { className: 'dk-muted' }, t('pageLimit'))
            : before
              ? h(
                  'button',
                  {
                    type: 'button',
                    className: 'dk-btn dk-btn-sm',
                    disabled: loadingOlder,
                    onClick: () => void loadOlder(),
                  },
                  t(olderError ? 'retry' : 'older'),
                )
              : null,
          remoteRunning && (!activeJob || (transcript.awaitingApproval && activeJob.remoteStop === 'unconfirmed'))
            ? h(
                'div',
                { className: 'dk-muted', role: 'status' },
                t(transcript?.awaitingApproval ? 'remoteApproval' : 'remoteRunning'),
              )
            : null,
          historyPending ? h('div', { className: 'dk-muted', role: 'status' }, t('chatHistoryLoading')) : null,
          historyError
            ? h(
                'div',
                { className: 'dk-errbox', role: 'alert' },
                h('span', null, connectionError(historyError, t)),
                h(
                  'button',
                  {
                    type: 'button',
                    className: 'dk-btn dk-btn-sm',
                    style: { alignSelf: 'flex-start' },
                    disabled: Boolean(sending),
                    onClick: () => setHistoryAttempts((attempts) => attempts + 1),
                  },
                  t('retry'),
                ),
              )
            : null,
          session && !agent.supportsSessionMessages
            ? h('div', { className: 'dk-infobox' }, t('chatHistoryUnavailable'))
            : null,
          !sessionId && !turns.length && !sending
            ? h(
                'div',
                { className: 'dk-chat-welcome' },
                h('span', { className: 'dk-chat-welcome-mark', 'aria-hidden': true }, icons.knot(18)),
                h('div', { className: 'dk-chat-welcome-title' }, agent.paseoProvider ?? agent.id),
                h('div', { className: 'dk-muted', style: { marginTop: '4px' } }, t('chatEmpty')),
              )
            : null,
          renderConversation(),
          sending && submission.current && !jobs.some((job) => job.id === `chat-${submission.current?.id}`)
            ? h(
                'div',
                { className: 'dk-chat-turn' },
                h(UserMessageBubble, { className: 'dk-chat-user' }, submission.current.message),
                h('div', { role: 'status', className: 'dk-muted dk-delivery' }, t('chatSending')),
              )
            : null,
        ),
      ),
      h(
        'form',
        {
          className: 'dk-chat-form',
          onSubmit: (event: { preventDefault(): void }) => {
            event.preventDefault();
            void send();
          },
        },
        h(
          'div',
          { className: 'dk-chat-form-inner' },
          newMessages
            ? h('button', { type: 'button', className: 'dk-btn dk-jump', onClick: jumpToLatest }, t('newMessages'))
            : null,
          sendFailure
            ? h(
                'div',
                { className: 'dk-errbox', role: 'alert' },
                h('span', null, t('sendUnknown'), ' · ', connectionError(sendFailure, t)),
                h(
                  'button',
                  {
                    type: 'button',
                    className: 'dk-btn dk-btn-sm',
                    disabled: composerBlocked || acting || sending,
                    onClick: send,
                  },
                  t('retrySend'),
                ),
              )
            : null,
          copyStatus
            ? h('div', { className: 'dk-muted', role: 'status', style: { paddingLeft: '6px' } }, copyStatus)
            : null,
          error || jobError
            ? h('div', { className: 'dk-errbox', role: 'alert' }, error || `${t('chatJobError')}: ${jobError}`)
            : null,
          queuedJobs.length > 0
            ? h(
                'div',
                { className: 'dk-chat-queue', role: 'region', 'aria-label': t('chatQueueHeading') },
                h(
                  'div',
                  { className: 'dk-chat-queue-head' },
                  h('span', null, `${t('chatQueueHeading')} (${queuedJobs.length})`),
                ),
                h(
                  'div',
                  { className: 'dk-chat-queue-list' },
                  queuedJobs.map((queuedJob) =>
                    h(
                      'div',
                      { key: queuedJob.id, className: 'dk-chat-queue-item' },
                      h(
                        'span',
                        { className: 'dk-chat-queue-text', title: queuedJob.prompt ?? '' },
                        queuedJob.prompt ?? '',
                      ),
                      h(
                        'button',
                        {
                          type: 'button',
                          className: 'dk-btn dk-btn-sm dk-btn-ghost',
                          disabled: acting,
                          onClick: () => void removeQueuedJob(queuedJob),
                        },
                        t('chatQueueRemove'),
                      ),
                    ),
                  ),
                ),
              )
            : null,
          h(
            'div',
            { className: 'dk-chat-composer-box' },
            h('textarea', {
              ref: composerRef,
              className: 'dk-chat-textarea',
              rows: 1,
              'aria-label': t('chatPlaceholder'),
              placeholder: t('chatPlaceholder'),
              value: input,
              readOnly: sending,
              onInput: (event: { target: HTMLTextAreaElement }) => {
                view.current.draft = event.target.value;
                if (submission.current) submission.current.failure = undefined;
                setInput(event.target.value);
                setSendFailure(undefined);
              },
              onKeyDown: (event: {
                key: string;
                shiftKey: boolean;
                nativeEvent: KeyboardEvent;
                preventDefault(): void;
              }) => {
                if (
                  event.key === 'Enter' &&
                  !event.shiftKey &&
                  !event.nativeEvent.isComposing &&
                  event.nativeEvent.keyCode !== 229
                ) {
                  event.preventDefault();
                  void send();
                }
              },
            }),
            h(
              'div',
              { className: 'dk-chat-composer-bar' },
              h('span', { className: 'dk-chat-hint' }, t(canQueue ? 'chatQueueHint' : 'chatComposerHint')),
              h(
                'button',
                {
                  type: 'submit',
                  className: 'dk-send-circle',
                  title: t(sending ? 'chatSending' : canQueue ? 'chatQueue' : 'chatSend'),
                  'aria-label': t(sending ? 'chatSending' : canQueue ? 'chatQueue' : 'chatSend'),
                  disabled: Boolean(sending || acting || composerBlocked || !input.trim()),
                },
                icons.send(15),
              ),
            ),
          ),
        ),
      ),
    );
  };
}
