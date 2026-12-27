export interface ReactModule {
  createElement(type: unknown, props?: Record<string, unknown> | null, ...children: unknown[]): unknown;
  useState<T>(initial: T | (() => T)): [T, (next: T | ((prev: T) => T)) => void];
  useEffect(effect: () => undefined | (() => void), deps?: readonly unknown[]): void;
  useCallback<T extends (...args: never[]) => unknown>(fn: T, deps: readonly unknown[]): T;
  useRef<T>(initial: T): { current: T };
}

export interface ChatPrimitives {
  Button: unknown;
  CommandText: unknown;
  MarkdownText: unknown;
  UserMessageBubble: unknown;
}

export interface ClientLocale {
  register?(ns: string, dicts: Record<string, Record<string, string>>): () => void;
  bind?(ns: string): (key: string) => string;
  current?: string;
}

export interface ClientSlots {
  inject?(name: string, factory: () => () => void): () => void;
  register?(meta: Record<string, unknown>, render: (props: Record<string, unknown>) => unknown): () => void;
}

export interface ClientConnection {
  fetch?(input: string, init?: RequestInit): Promise<Response>;
}

export interface ClientContext {
  locale?: ClientLocale;
  slots?: ClientSlots;
  connection?: ClientConnection;
  get?(name: string): unknown;
  effect?(fn: () => (() => void) | undefined, label?: string): void;
}

export interface AgentConnectionState {
  status: 'unverified' | 'connected' | 'error';
  checkedAt?: number;
  lastSuccessAt?: number;
  failedStep?: string;
  error?: string;
  hint?: string;
  steps?: DoctorStep[];
}

export interface AgentSummary {
  id: string;
  revision: string;
  kind: 'paseo';
  transport?: 'direct' | 'local';
  network?: Network;
  host?: string;
  basePath?: string;
  port?: number;
  tls?: boolean;
  encryptedOverlay?: boolean;
  dshCwd?: string;
  paseoProvider?: string;
  model?: string;
  hasToken?: boolean;
  supportsRespond?: boolean;
  supportsSessionMessages?: boolean;
  connection?: AgentConnectionState;
}

export const networks = ['direct', 'tailscale', 'headscale', 'wireguard', 'lan', 'local'] as const;
export type Network = (typeof networks)[number];

export interface AgentFormState {
  network: Network;
  source?: AgentSummary;
  editing: boolean;
  revision?: string;
  confirmedJobIds?: string[];
  peers?: Array<{ id: string; revision: string }>;
  manualId?: boolean;
  hasToken: boolean;
  clearToken: boolean;
  id: string;
  kind: 'paseo';
  transport: 'direct' | 'local';
  endpoint: string;
  encryptedOverlay: boolean;
  token: string;
  model: string;
  dshCwd: string;
  paseoProvider: string;
}

export type ToolStatus = 'pending' | 'running' | 'completed' | 'failed' | 'interrupted';

export interface ToolActivitySummary {
  id: string;
  name: string;
  title?: string;
  status: ToolStatus;
  inputPreview?: string;
}

export type TimelineEntry =
  | { kind: 'thought'; text: string }
  | { kind: 'commentary'; text: string }
  | { kind: 'text'; text: string }
  | { kind: 'tool'; toolId: string };

export interface JobSummary {
  remoteMessageId?: string;
  id: string;
  agentId: string;
  sessionId?: string;
  prompt?: string;
  status: 'queued' | 'running' | 'completed' | 'failed' | 'cancelled';
  queued?: boolean;
  wasQueued?: true;
  sequence?: number;
  version?: string;
  summary?: boolean;
  approval?: boolean;
  createdAt: number;
  updatedAt: number;
  text: string;
  thought?: string;
  error?: string;
  remoteStop?: 'pending' | 'unconfirmed' | 'unconfirmed-released';
  pendingApproval?: {
    requestId: string;
    choices: string[];
    text?: string;
    questions?: Array<{ text: string; options: string[]; multiSelect?: boolean; allowEmpty?: boolean }>;
  };
  tools?: ToolActivitySummary[];
  timeline?: TimelineEntry[];
  historyBaseline?: { length: number; lastId?: string };
}

export interface LocalSessionSummary {
  sessionId: string;
  title?: string;
  cwd?: string;
  shared: boolean;
}

export interface DoctorStep {
  name: string;
  ok: boolean;
  detail: string;
  hint?: string;
}

export interface KnotState {
  localDirectory?: string;
  update?: { packageName: string; version: string };
  version: string;
  agents: AgentSummary[];
  jobs: JobSummary[];
  mcp: {
    enabled: boolean;
    address: { host: string; port: number } | null;
    allowSessions: string[];
    pendingRevocation?: boolean;
    listUnavailable?: boolean;
    localSessions: LocalSessionSummary[];
  };
}

export interface RemoteSessionItem {
  running?: boolean;
  id: string;
  title?: string;
  updatedAt?: string | number;
}

export interface TranscriptMessage {
  remoteMessageId?: string;
  error?: string;
  id: string;
  role: 'user' | 'assistant';
  text: string;
  thought?: string;
  tools?: ToolActivitySummary[];
}

export function formatSessionTime(value: string | number | undefined, lang: Language): string {
  if (value === undefined || value === null || value === '') return '';
  let ms = typeof value === 'number' ? value : Number(value);
  if (Number.isFinite(ms)) {
    if (ms > 0 && ms < 1e12) ms *= 1000;
  } else {
    ms = Date.parse(String(value));
  }
  if (!Number.isFinite(ms) || ms <= 0) return '';
  const diffSec = Math.floor((Date.now() - ms) / 1000);
  if (diffSec >= 0 && diffSec < 60) return lang === 'zh-CN' ? '刚刚' : 'now';
  if (diffSec >= 60 && diffSec < 3600) {
    const mins = Math.floor(diffSec / 60);
    return lang === 'zh-CN' ? `${mins}分钟前` : `${mins}m`;
  }
  if (diffSec >= 3600 && diffSec < 86_400) {
    const hrs = Math.floor(diffSec / 3600);
    return lang === 'zh-CN' ? `${hrs}小时前` : `${hrs}h`;
  }
  const date = new Date(ms);
  const now = new Date();
  const mm = String(date.getMonth() + 1).padStart(2, '0');
  const dd = String(date.getDate()).padStart(2, '0');
  return date.getFullYear() === now.getFullYear() ? `${mm}-${dd}` : `${date.getFullYear()}-${mm}-${dd}`;
}

export const KNOT_PATH = 'M9 15l-1 1a4.45 4.45 0 1 1 0-8l8 8a4.45 4.45 0 1 0 0-8l-1 1';

export function makeIcons(React: ReactModule) {
  const h = React.createElement;
  const svg = (paths: unknown[], size = 14, className = '') =>
    h(
      'svg',
      {
        xmlns: 'http://www.w3.org/2000/svg',
        width: size,
        height: size,
        viewBox: '0 0 24 24',
        fill: 'none',
        stroke: 'currentColor',
        strokeWidth: '1.8',
        strokeLinecap: 'round',
        strokeLinejoin: 'round',
        className: className ? `dk-icon ${className}` : 'dk-icon',
        'aria-hidden': true,
      },
      ...paths,
    );
  return {
    refresh: (spin = false, size = 13) =>
      svg(
        [h('path', { key: 'a', d: 'M21 12a9 9 0 1 1-2.64-6.36' }), h('path', { key: 'b', d: 'M21 3v6h-6' })],
        size,
        spin ? 'dk-spin' : '',
      ),
    plus: (size = 14) => svg([h('path', { key: 'a', d: 'M12 5v14' }), h('path', { key: 'b', d: 'M5 12h14' })], size),
    chat: (size = 14) =>
      svg(
        [
          h('path', {
            key: 'a',
            d: 'M21 11.5a8.38 8.38 0 0 1-.9 3.8 8.5 8.5 0 0 1-7.6 4.7 8.38 8.38 0 0 1-3.8-.9L3 21l1.9-5.7a8.38 8.38 0 0 1-.9-3.8 8.5 8.5 0 0 1 4.7-7.6 8.38 8.38 0 0 1 3.8-.9h.5a8.48 8.48 0 0 1 8 8v.5z',
          }),
        ],
        size,
      ),
    edit: (size = 13) => svg([h('path', { key: 'a', d: 'M17 3a2.85 2.85 0 1 1 4 4L7.5 20.5 2 22l1.5-5.5Z' })], size),
    trash: (size = 13) =>
      svg(
        [
          h('path', { key: 'a', d: 'M3 6h18' }),
          h('path', { key: 'b', d: 'M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6' }),
          h('path', { key: 'c', d: 'M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2' }),
        ],
        size,
      ),
    chevronRight: (size = 13, className = '') => svg([h('path', { key: 'a', d: 'm9 18 6-6-6-6' })], size, className),
    chevronDown: (size = 13, rotated = false) =>
      svg([h('path', { key: 'a', d: rotated ? 'm18 15-6-6-6 6' : 'm6 9 6 6 6-6' })], size),
    check: (size = 13) => svg([h('path', { key: 'a', d: 'M20 6 9 17l-5-5' })], size),
    alert: (size = 13) =>
      svg(
        [
          h('circle', { key: 'a', cx: '12', cy: '12', r: '9' }),
          h('path', { key: 'b', d: 'M12 8v4' }),
          h('path', { key: 'c', d: 'M12 16h.01' }),
        ],
        size,
      ),
    key: (size = 11) =>
      svg(
        [
          h('circle', { key: 'a', cx: '7.5', cy: '15.5', r: '4.5' }),
          h('path', { key: 'b', d: 'm21 2-9.6 9.6' }),
          h('path', { key: 'c', d: 'm15.5 7.5 3 3L22 7l-3-3' }),
        ],
        size,
      ),
    copy: (size = 13) =>
      svg(
        [
          h('rect', { key: 'a', width: '13', height: '13', x: '9', y: '9', rx: '2' }),
          h('path', { key: 'b', d: 'M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1' }),
        ],
        size,
      ),
    search: (size = 13) =>
      svg([h('circle', { key: 'a', cx: '11', cy: '11', r: '7' }), h('path', { key: 'b', d: 'm20 20-3.5-3.5' })], size),
    panel: (size = 16) =>
      svg(
        [h('rect', { key: 'r', x: 3, y: 4, width: 18, height: 16, rx: 3 }), h('path', { key: 'p', d: 'M9 4v16' })],
        size,
      ),
    arrowLeft: (size = 14) =>
      svg([h('path', { key: 'a', d: 'M19 12H5' }), h('path', { key: 'b', d: 'm12 19-7-7 7-7' })], size),
    arrowUpRight: (size = 13) =>
      svg([h('path', { key: 'a', d: 'M7 17 17 7' }), h('path', { key: 'b', d: 'M7 7h10v10' })], size),
    send: (size = 13) =>
      svg([h('path', { key: 'a', d: 'M12 19V5' }), h('path', { key: 'b', d: 'm5 12 7-7 7 7' })], size),
    stop: (size = 12) => svg([h('rect', { key: 'a', x: '5', y: '5', width: '14', height: '14', rx: '2' })], size),
    sparkles: (size = 13) =>
      svg([h('path', { key: 'a', d: 'M12 3l1.9 5.8L20 11l-6.1 2.2L12 19l-1.9-5.8L4 11l6.1-2.2z' })], size),
    terminal: (size = 13) =>
      svg([h('path', { key: 'a', d: 'm4 17 6-6-6-6' }), h('path', { key: 'b', d: 'M12 19h8' })], size),
    shield: (size = 14) => svg([h('path', { key: 'a', d: 'M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z' })], size),
    knot: (size = 13) => svg([h('path', { key: 'a', d: KNOT_PATH, strokeWidth: 2.4 })], size),
    close: (size = 15) =>
      svg([h('path', { key: 'a', d: 'M18 6 6 18' }), h('path', { key: 'b', d: 'm6 6 12 12' })], size),
  };
}

export function getClientService<T>(ctx: ClientContext, key: 'locale' | 'slots' | 'connection'): T | undefined {
  if (typeof ctx.get === 'function') return ctx.get(key) as T | undefined;
  return ctx[key] as T | undefined;
}

export class ApiError extends Error {
  constructor(
    readonly status: number,
    message: string,
    readonly step?: DoctorStep,
  ) {
    super(message);
  }
}

export async function apiPost<T>(
  ctx: ClientContext,
  path: string,
  body: Record<string, unknown> = {},
  timeoutMs?: number,
  abortSignal?: AbortSignal,
): Promise<T> {
  const conn = getClientService<ClientConnection>(ctx, 'connection');
  const fetcher = typeof conn?.fetch === 'function' ? conn.fetch.bind(conn) : fetch;
  const controller = timeoutMs && typeof AbortController !== 'undefined' ? new AbortController() : undefined;
  const timer = controller ? setTimeout(() => controller.abort(), timeoutMs) : undefined;
  const signal =
    controller && abortSignal ? AbortSignal.any([controller.signal, abortSignal]) : (controller?.signal ?? abortSignal);
  try {
    const response = await fetcher(path, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body),
      signal,
    });
    const payload = (await response.json().catch((error) => {
      if (response.ok) throw error;
      return {};
    })) as { ok?: boolean; value?: T; error?: string; step?: DoctorStep };
    if (!response.ok || payload.ok === false)
      throw new ApiError(response.status, payload.error ?? `HTTP ${response.status}`, payload.step);
    return payload.value as T;
  } catch (err) {
    if (controller?.signal.aborted) {
      throw new Error(`Request timed out after ${Math.round((timeoutMs ?? 20_000) / 1000)}s`);
    }
    throw err;
  } finally {
    if (timer) clearTimeout(timer);
  }
}

export function formatDirectEndpoint(agent: AgentSummary): string {
  const scheme = `ws${agent.tls ? 's' : ''}`;
  const hostname = agent.host ?? '127.0.0.1';
  const host = hostname.includes(':') && !hostname.startsWith('[') ? `[${hostname}]` : hostname;
  const port = agent.port;
  const omitPort = (agent.tls && port === 443) || (!agent.tls && port === 80) || !port;
  return `${scheme}://${host}${omitPort ? '' : `:${port}`}${agent.basePath ?? ''}`;
}

export type Language = 'zh-CN' | 'en';
export type Translate = (key: string) => string;

export const MARKDOWN_LABELS = {
  'zh-CN': { code: { copyLabel: '复制', copiedLabel: '已复制' }, footnotes: '脚注' },
  en: { code: { copyLabel: 'Copy', copiedLabel: 'Copied' }, footnotes: 'Footnotes' },
};

export const TOOL_STATUS_LABEL: Record<ToolStatus, string> = {
  pending: 'chatToolPending',
  running: 'chatToolRunning',
  completed: 'chatToolCompleted',
  failed: 'chatToolFailed',
  interrupted: 'chatToolInterrupted',
};

export function isQueuedJob(job?: JobSummary): boolean {
  return Boolean(job?.queued && job.status === 'queued');
}

export function needsApproval(job: JobSummary) {
  return job.status === 'running' && Boolean(job.approval || job.pendingApproval);
}

export const VIEW_LIMIT = 2000;
export function mergeRows<T extends { id: string }>(first: T[], second: T[], keep: 'oldest' | 'latest') {
  const rows = Array.from(new Map([...first, ...second].map((row) => [row.id, row])).values());
  return keep === 'oldest' ? rows.slice(0, VIEW_LIMIT) : rows.slice(-VIEW_LIMIT);
}

export function isRunning(job?: Pick<JobSummary, 'status' | 'remoteStop'>): boolean {
  return (
    job?.status === 'queued' ||
    job?.status === 'running' ||
    job?.remoteStop === 'pending' ||
    job?.remoteStop === 'unconfirmed'
  );
}

export function compareJobOrder(a: JobSummary, b: JobSummary): number {
  return a.createdAt - b.createdAt || (a.sequence ?? 0) - (b.sequence ?? 0);
}

export function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

export function untitled(id: string, t: Translate) {
  return [t('untitled'), id.slice(-5)].join(' · ');
}

export function connectionError(message: string, t: Translate) {
  if (message.includes('configured provider is still starting')) return t('startingProviders');
  if (message.includes('configured provider is unavailable')) return t('unavailableProvider');
  if (/gateway credentials require https/i.test(message)) return t('privateRoute');
  if (/HTTP 40[13]|unauthorized|incorrect password|authentication failed/i.test(message)) return t('checkToken');
  if (/ECONNREFUSED|ENOTFOUND|ETIMEDOUT|EAI_AGAIN|Transport closed|Paseo connection closed/i.test(message))
    return t('unreachable');
  return message;
}

export function retain<K, V>(map: Map<K, V>, key: K, value: V) {
  map.delete(key);
  map.set(key, value);
  if (map.size > 100) map.delete(map.keys().next().value!);
}

export function preferenceScope(agent: AgentSummary) {
  return JSON.stringify([agent.id, formatDirectEndpoint(agent), agent.paseoProvider, agent.dshCwd]);
}

export function renderApprovalQuestions(
  h: ReactModule['createElement'],
  t: Translate,
  approval: NonNullable<JobSummary['pendingApproval']>,
  disabled: boolean,
  respond: (choice: string) => void,
) {
  const questions = approval.questions ?? [];
  return h(
    'form',
    {
      key: approval.requestId,
      className: 'dk-field',
      onSubmit: (event: { preventDefault(): void; currentTarget: HTMLFormElement }) => {
        event.preventDefault();
        if (disabled) return;
        const data = new FormData(event.currentTarget);
        const answers = questions.map((_, index) => String(data.get(String(index)) ?? ''));
        respond(JSON.stringify(answers));
      },
    },
    ...questions.map((question, index) =>
      h(
        'label',
        { key: index, className: 'dk-field' },
        h('span', null, question.text),
        question.options.length ? h('small', null, question.options.join(' · ')) : null,
        h('input', {
          name: String(index),
          className: 'dk-input',
          maxLength: 4000,
          required: !question.allowEmpty,
          disabled,
          placeholder: question.multiSelect ? t('multipleAnswers') : undefined,
        }),
      ),
    ),
    h(
      'div',
      { style: { display: 'flex', gap: '6px' } },
      h('button', { type: 'submit', className: 'dk-btn dk-btn-sm dk-btn-primary', disabled }, t('answerQuestions')),
      h(
        'button',
        { type: 'button', className: 'dk-btn dk-btn-sm', disabled, onClick: () => respond('deny') },
        t('dismissQuestions'),
      ),
    ),
  );
}
