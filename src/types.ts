export const MAX_JOB_TEXT_LENGTH = 2_000_000;
export const MAX_JOB_THOUGHT_LENGTH = 16_000;

export type TransportKind = 'direct' | 'local';
export type AgentKind = 'paseo';

export const NETWORKS = ['direct', 'tailscale', 'headscale', 'wireguard', 'lan', 'local'] as const;
export interface AgentConfig {
  id: string;
  kind: AgentKind;
  transport?: TransportKind;
  network?: (typeof NETWORKS)[number];
  host?: string;
  port?: number;
  tls?: boolean;
  encryptedOverlay?: boolean;
  basePath?: string;
  token?: string;
  tokenEnv?: string;
  model?: string;
  dshCwd?: string;
  paseoProvider?: string;
  connectTimeoutMs?: number;
}

export interface DoctorStep {
  name: string;
  ok: boolean;
  detail: string;
  hint?: string;
  transportFailure?: boolean;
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

export interface McpConfig {
  enabled?: boolean;
  host?: string;
  port?: number;
  token?: string;
  tokenEnv?: string;
  allowSessions?: string[];
  maxEventBytes?: number;
}

export interface PluginConfig {
  agents?: AgentConfig[];
  mcp?: McpConfig;
  jobTimeoutMs?: number;
}

export interface AgentApprovalQuestion {
  text: string;
  options: string[];
  multiSelect?: boolean;
  allowEmpty?: boolean;
}

export interface AgentEvent {
  remoteMessageId?: string;
  type: 'text' | 'thought' | 'tool' | 'approval' | 'final' | 'error';
  text?: string;
  interim?: boolean;
  alreadyStreamed?: boolean;
  retractText?: string;
  name?: string;
  title?: string;
  phase?: 'pending' | 'start' | 'end' | 'interrupted';
  failed?: boolean;
  inputPreview?: string;
  requestId?: string;
  choices?: string[];
  questions?: AgentApprovalQuestion[];
  stopReason?: string;
  sessionId?: string;
}

export interface AgentSession {
  id: string;
  title?: string;
  cwd?: string;
  updatedAt?: string | number;
  running?: boolean;
}

export interface AgentTranscriptMessage {
  remoteMessageId?: string;
  error?: string;
  id: string;
  role: 'user' | 'assistant';
  text: string;
  thought?: string;
  tools?: AgentToolActivity[];
}

export interface MessagePage {
  awaitingApproval?: boolean;
  messages: AgentTranscriptMessage[];
  before?: string;
  running?: boolean;
}

export interface AgentAdapter {
  readonly id: string;
  readonly kind?: AgentKind;
  health(signal?: AbortSignal, onProviderLoading?: () => void): Promise<Record<string, unknown>>;
  listSessions(signal?: AbortSignal): Promise<AgentSession[]>;
  listSessionPage?(cursor?: string, signal?: AbortSignal): Promise<{ sessions: AgentSession[]; next?: string }>;
  getMessagePage?(sessionId: string, before?: string, signal?: AbortSignal): Promise<MessagePage>;
  getSessionMessages?(sessionId: string, signal?: AbortSignal): Promise<AgentTranscriptMessage[]>;
  prompt(sessionId: string | undefined, text: string, signal?: AbortSignal): AsyncIterable<AgentEvent>;
  cancel(sessionId: string, signal?: AbortSignal): Promise<void>;
  promptTerminalForCancel?(sessionId: string): Promise<unknown> | undefined;
  hasUnconfirmedTurn?(sessionId: string): boolean;
  releaseUnconfirmedTurn?(sessionId: string): void;
  respond?(sessionId: string, requestId: string, choice: string, signal?: AbortSignal): Promise<void>;
  isSessionBusy?(sessionId: string): boolean;
  close(): Promise<void>;
}

export type JobStatus = 'queued' | 'running' | 'completed' | 'failed' | 'cancelled';

export interface AgentToolActivity {
  id: string;
  name: string;
  title?: string;
  status: 'pending' | 'running' | 'completed' | 'failed' | 'interrupted';
  inputPreview?: string;
}

export type AgentTimelineEntry =
  | { kind: 'thought'; text: string }
  | { kind: 'commentary'; text: string }
  | { kind: 'text'; text: string }
  | { kind: 'tool'; toolId: string };

export interface SessionHistoryBaseline {
  length: number;
  lastId?: string;
}

export interface AgentJob {
  remoteMessageId?: string;
  id: string;
  agentId: string;
  sessionId?: string;
  prompt?: string;
  status: JobStatus;
  queued?: boolean;
  wasQueued?: true;
  sequence?: number;
  outputVersion?: number;
  createdAt: number;
  updatedAt: number;
  text: string;
  thought?: string;
  tools?: AgentToolActivity[];
  timeline?: AgentTimelineEntry[];
  historyBaseline?: SessionHistoryBaseline;
  error?: string;
  remoteStop?: 'pending' | 'unconfirmed' | 'unconfirmed-released';
  pendingApproval?: { requestId: string; choices: string[]; questions?: AgentApprovalQuestion[]; text?: string };
}
