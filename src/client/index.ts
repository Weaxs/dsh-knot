// DSH Web client entry for @weaxs/dsh-knot.
// Uses host-provided `react` (declared in peerDependencies) and DSH native `--dsw-*` tokens.
declare function require(id: string): unknown;

interface ReactModule {
  createElement(type: unknown, props?: Record<string, unknown> | null, ...children: unknown[]): unknown;
  useState<T>(initial: T | (() => T)): [T, (next: T | ((prev: T) => T)) => void];
  useEffect(effect: () => undefined | (() => void), deps?: readonly unknown[]): void;
  useCallback<T extends (...args: never[]) => unknown>(fn: T, deps: readonly unknown[]): T;
  useRef<T>(initial: T): { current: T };
}

interface ChatPrimitives {
  Button: unknown;
  CommandText: unknown;
  MarkdownText: unknown;
  UserMessageBubble: unknown;
}

interface ClientLocale {
  register?(ns: string, dicts: Record<string, Record<string, string>>): () => void;
  bind?(ns: string): (key: string) => string;
  current?: string;
}

interface ClientSlots {
  inject?(name: string, factory: () => () => void): () => void;
  register?(meta: Record<string, unknown>, render: (props: Record<string, unknown>) => unknown): () => void;
}

interface ClientConnection {
  fetch?(input: string, init?: RequestInit): Promise<Response>;
}

interface ClientContext {
  locale?: ClientLocale;
  slots?: ClientSlots;
  connection?: ClientConnection;
  get?(name: string): unknown;
  effect?(fn: () => (() => void) | undefined, label?: string): void;
}

interface AgentConnectionState {
  status: 'unverified' | 'connected' | 'error';
  checkedAt?: number;
  failedStep?: string;
  error?: string;
  hint?: string;
  steps?: DoctorStep[];
}

interface AgentSummary {
  id: string;
  revision: string;
  kind: 'dsh' | 'paseo';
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

const networks = ['direct', 'tailscale', 'headscale', 'wireguard', 'lan', 'local'] as const;
type Network = (typeof networks)[number];

interface AgentFormState {
  network: Network;
  source?: AgentSummary;
  editing: boolean;
  manualKind?: boolean;
  manualId?: boolean;
  hasToken: boolean;
  clearToken: boolean;
  id: string;
  kind: 'dsh' | 'paseo';
  transport: 'direct' | 'local';
  endpoint: string;
  host: string;
  port: string;
  encryptedOverlay: boolean;
  token: string;
  model: string;
  dshCwd: string;
  paseoProvider: string;
}

type ToolStatus = 'pending' | 'running' | 'completed' | 'failed' | 'interrupted';

interface ToolActivitySummary {
  id: string;
  name: string;
  title?: string;
  status: ToolStatus;
  inputPreview?: string;
}

type TimelineEntry =
  | { kind: 'thought'; text: string }
  | { kind: 'commentary'; text: string }
  | { kind: 'text'; text: string }
  | { kind: 'tool'; toolId: string };

interface JobSummary {
  id: string;
  agentId: string;
  sessionId?: string;
  prompt?: string;
  status: 'queued' | 'running' | 'completed' | 'failed' | 'cancelled';
  queued?: boolean;
  wasQueued?: true;
  sequence?: number;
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

interface LocalSessionSummary {
  sessionId: string;
  title?: string;
  cwd?: string;
  shared: boolean;
}

interface DoctorStep {
  name: string;
  ok: boolean;
  detail: string;
  hint?: string;
}

interface KnotState {
  update?: { packageName: string; version: string };
  version: string;
  agents: AgentSummary[];
  jobs: JobSummary[];
  mcp: {
    enabled: boolean;
    address: { host: string; port: number } | null;
    allowSessions: string[];
    localSessions: LocalSessionSummary[];
  };
}

interface RemoteSessionItem {
  id: string;
  title?: string;
  updatedAt?: string | number;
}

interface TranscriptMessage {
  id: string;
  role: 'user' | 'assistant';
  text: string;
  thought?: string;
  tools?: ToolActivitySummary[];
}

const NS = 'dsh-knot';
const PANEL_ID = 'dsh-knot';
const STYLE_ID = 'dsh-knot-client-styles';

const DICTS: Record<string, Record<string, string>> = {
  'zh-CN': {
    title: '远端助手',
    unread: '未读结果',
    sendUnknown: '发送未确认',
    checkProgress: '正在验证，成功后保存…',
    retrySend: '重试发送',
    copyFailed: '复制失败，请检查剪贴板权限',
    applyName: '保存',
    sessionActions: '会话操作',
    copyId: '复制会话 ID',
    unpin: '取消置顶',
    pin: '置顶',
    rename: '重命名',
    newMessages: '↓ 新消息',
    connect: '连接并对话',
    addressHint: '可粘贴 dsh 启动链接，令牌会自动填入下方。',
    'direct-transport': '直接连接',
    'local-transport': '本地连接',
    'gateway-health': '连接检测',
    duplicateName: '助手名称已存在，请换一个名称',
    missingToken: '请在助手设置中填写 dsh 启动令牌',
    checkToken: '认证失败，请检查密码或启动令牌后重试。',
    unreachable: '无法连接助手，请检查地址和远端服务。',
    privateRoute: '请使用 HTTPS 或 WSS，或确认当前连接经过加密私网。',
    review: '待审批',
    done: '已完成',
    untitled: '未命名对话',
    expand: '展开会话列表',
    collapse: '收起会话列表',
    subtitle: '在私网连接 Paseo 助手和远端 DSH。',
    replyTag: '回复',
    liveTag: '运行中',
    youTag: '你',
    localNode: '本机 dsh',
    checkAll: '检测全部连接',
    checking: '检测中…',
    refresh: '刷新',
    kpiAgents: '已验证连通',
    kpiAgentsSub: '已配置',
    kpiPending: '待你确认审批',
    kpiPendingSub: '需手动放行命令',
    kpiRunning: '后台运行任务',
    kpiRunningSub: '完成后自动通知',
    kpiShared: '已共享本地对话',
    kpiSharedSub: '只读 · 自动脱敏',
    statusConnected: '已连通',
    statusUnverified: '未检测',
    statusFailed: '连接失败',
    attentionTitle: '需要你处理与后台任务',
    attentionEmpty: '当前没有待确认的审批或运行中的后台任务。',
    wantsApproval: '请求权限确认',
    answerQuestions: '提交回答',
    dismissQuestions: '拒绝回答',
    multipleAnswers: '多项答案用逗号分隔',
    approveRemotely: '请前往远端网关确认审批',
    runningNow: '正在后台执行',
    queuedNow: '排队等待中',
    stopTask: '停止',
    agentsHeading: '远端助手',
    agentsEmpty: '尚未配置远端助手，点击右上角「+ 添加助手」即可直接配置。',
    addAgent: '+ 添加助手',
    editAgent: '编辑',
    deleteAgent: '删除',
    confirmDeleteAgent: '确认删除?',
    cancelBtn: '取消',
    modalAddTitle: '添加远端助手',
    modalEditTitle: '编辑远端助手',
    fieldId: '助手 ID',
    fieldTransport: '连接方式',
    direct: '公网直连',
    tailscale: 'Tailscale',
    headscale: 'Headscale',
    wireguard: 'WireGuard',
    lan: '局域网',
    local: '本机',
    directHint: '使用带认证的 WSS / HTTPS 地址。反向代理需支持 WebSocket。',
    tailscaleHint: '两台设备需在同一网络。优先粘贴 Tailscale Serve 地址。',
    headscaleHint: '使用已加入 Headscale 的节点域名或私网 IP，无需切换控制服务器。',
    wireguardHint: '填写隧道内的地址和端口，确认路由覆盖目标 IP。',
    lanHint: '填写局域网内可访问的 WSS / HTTPS 地址，普通局域网需要 TLS。',
    localHint: '连接运行 dsh 的这台机器。留空端口使用默认值。',
    machine: '使用已有连接',
    newMachine: '连接其他机器',
    editConnection: '编辑连接',
    service: '服务',
    needDirectory: '填写远端已有的工作目录，再查找助手。',
    needPassword: '请填写公网服务的访问凭证。',
    renewPassword: '首次确认加密私网时，请重新输入连接凭证。',
    needTls: '此连接需要 WSS 或 HTTPS 地址。',
    needOverlay: '请使用 TLS，或确认已通过加密私网连接。',
    unavailableProvider: '此助手在当前目录不可用，请重新查找助手。',
    fieldEndpoint: '服务地址',
    fieldHost: '本机地址',
    fieldPort: '本机网关端口（可选）',
    fieldEncryptedOverlay: '我已确认此地址通过加密私网连接（如 Tailscale、Headscale 或 WireGuard）',
    fieldToken: 'dsh 启动令牌',
    fieldTokenKeep: '地址不变时留空可保留原凭证',
    fieldClearToken: '清除已保存的凭证',
    fieldModel: '默认模型（可选）',
    fieldPaseoProvider: '可用助手',
    loadPaseoProviders: '查找助手',
    loadingPaseoProviders: '读取中…',
    noPaseoProviders: '未找到可用助手。请检查远端目录，并在 Paseo 启用助手。',
    choosePaseoProvider: '选择助手',
    fieldPaseoPassword: 'Paseo 密码',
    fieldPaseoCwd: 'Paseo 主机上的工作目录',
    tokenConfigured: '已配密钥',
    deletedAgentToast: '已移除该助手',
    chatWithAgent: '对话',
    details: '连接详情',
    retest: '重测',
    hide: '收起',
    historyHeading: '远端历史对话',
    loadingHistory: '正在加载远端会话…',
    historyErrorTitle: '加载远端历史会话失败',
    retry: '重试',
    noHistory: '该助手暂无可列出的历史会话',
    noHistoryMatch: '没有匹配的会话',
    searchPlaceholder: '搜索标题或会话 ID…',
    continuePrompt: '复制指令',
    copiedContinue: '已复制，粘贴到 dsh 主对话框即可继续',
    chatHeading: '对话',
    chatNewSession: '新建对话',
    chatEmpty: '发条消息开始对话，或从历史中选择一个会话。',
    chatPlaceholder: '给远端助手发消息…',
    chatComposerHint: 'Enter 发送 · Shift+Enter 换行',
    chatQueueHint: 'Enter 加入队列 · Shift+Enter 换行',
    chatSend: '发送',
    chatQueue: '加入队列',
    chatSending: '发送中…',
    chatQueueHeading: '待发送队列',
    chatQueueRemove: '移除',
    chatFailed: '执行失败',
    chatCancelled: '已停止',
    chatStopping: '正在停止远端任务…',
    chatStopUnconfirmed: '尚未确认远端任务已停止',
    chatStopUnconfirmedReleased: '本地会话已释放，远端停止尚未确认',
    chatReleaseLocalSession: '释放本地会话',
    chatRemoteMayRun: '原远端任务可能仍在运行。',
    chatBack: '助手设置',
    updateLabel: '新版本',
    updateTip: '点击前往插件页更新',
    chatPreparing: '正在生成…',
    chatThought: '思考',
    chatToolActivity: '执行过程',
    chatToolInput: '工具参数',
    chatToolPending: '等待执行',
    chatToolRunning: '执行中',
    chatToolCompleted: '已完成',
    chatToolFailed: '失败',
    chatToolInterrupted: '已中断',
    chatHistoryError: '无法读取会话消息',
    chatHistoryLoading: '正在读取会话消息…',
    chatHistoryUnavailable: '该网关未提供历史消息读取',
    chatJobError: '无法读取任务进度',
    chatCopyError: '无法复制续聊指令',
    copiedShort: '已复制',
    closeBtn: '关闭',
    diagHeading: '连接诊断',
    shareHeading: '共享给远端的本地对话',
    shareSub: '独立只读 MCP 端口 · 默认拒绝 · 自动脱敏',
    mcpDisabled: '只读 MCP 尚未开启（可在插件设置中启用 mcp.enabled）',
    copyYaml: '复制接入配置',
    copiedYaml: '已复制 YAML',
    sharedOn: '已共享',
    sharedOff: '仅本地',
    noLocalSessions: '暂无可列出的本地会话',
  },
  en: {
    title: 'Remote Agents',
    unread: 'Unread results',
    sendUnknown: 'Delivery unconfirmed',
    checkProgress: 'Checking before saving…',
    retrySend: 'Retry send',
    copyFailed: 'Clipboard unavailable',
    applyName: 'Save',
    sessionActions: 'Conversation actions',
    copyId: 'Copy session ID',
    unpin: 'Unpin',
    pin: 'Pin',
    rename: 'Rename',
    newMessages: '↓ New messages',
    connect: 'Connect and chat',
    addressHint: 'Paste a dsh launch link to fill in the token below.',
    'direct-transport': 'Direct connection',
    'local-transport': 'Local connection',
    'gateway-health': 'Connection check',
    duplicateName: 'This name is already in use',
    missingToken: 'Add the dsh launch token in agent settings',
    checkToken: 'Check the password or launch token and try again.',
    unreachable: 'Check the address and make sure the remote service is running.',
    privateRoute: 'Use HTTPS or WSS, or confirm that the private network is encrypted.',
    review: 'Approval needed',
    done: 'Completed',
    untitled: 'Untitled chat',
    expand: 'Show conversations',
    collapse: 'Hide conversations',
    subtitle: 'Connect to Paseo agents and remote dsh over a private network.',
    replyTag: 'REPLY',
    liveTag: 'LIVE',
    youTag: 'YOU',
    localNode: 'local dsh',
    checkAll: 'Test all connections',
    checking: 'Testing…',
    refresh: 'Refresh',
    kpiAgents: 'Verified Connected',
    kpiAgentsSub: 'configured',
    kpiPending: 'Pending Approvals',
    kpiPendingSub: 'Manual approval required',
    kpiRunning: 'Running Jobs',
    kpiRunningSub: 'Notifies on completion',
    kpiShared: 'Shared Local Chats',
    kpiSharedSub: 'Read-only · Redacted',
    statusConnected: 'Connected',
    statusUnverified: 'Unverified',
    statusFailed: 'Failed',
    attentionTitle: 'Needs Attention & Active Jobs',
    attentionEmpty: 'No pending approvals or running remote jobs.',
    wantsApproval: 'requests approval',
    answerQuestions: 'Submit answers',
    dismissQuestions: 'Dismiss questions',
    multipleAnswers: 'Separate multiple answers with commas',
    approveRemotely: 'Approve in remote gateway',
    runningNow: 'working in background',
    queuedNow: 'queued',
    stopTask: 'Stop',
    agentsHeading: 'Remote Agents',
    agentsEmpty: 'No remote agents configured yet. Click "+ Add Agent" above.',
    addAgent: '+ Add Agent',
    editAgent: 'Edit',
    deleteAgent: 'Remove',
    confirmDeleteAgent: 'Confirm?',
    cancelBtn: 'Cancel',
    modalAddTitle: 'Add Remote Agent',
    modalEditTitle: 'Edit Remote Agent',
    fieldId: 'Agent ID',
    fieldTransport: 'Transport',
    direct: 'Public',
    tailscale: 'Tailscale',
    headscale: 'Headscale',
    wireguard: 'WireGuard',
    lan: 'LAN',
    local: 'Local',
    directHint: 'Use authenticated WSS / HTTPS. Enable WebSocket forwarding on your proxy.',
    tailscaleHint: 'Join both devices to the same tailnet. Prefer a Tailscale Serve URL.',
    headscaleHint: 'Use an enrolled node name or private IP. Keep your existing control server.',
    wireguardHint: 'Use the tunnel address and port. Check the route to the destination IP.',
    lanHint: 'Use a WSS / HTTPS address reachable on the LAN. Ordinary LANs require TLS.',
    localHint: 'Connect on the dsh host. Leave the port blank for the default.',
    machine: 'Use a saved connection',
    newMachine: 'Connect another machine',
    editConnection: 'Edit connection',
    service: 'Service',
    needDirectory: 'Enter an existing directory on the remote host to find agents.',
    needPassword: 'Enter credentials for the public endpoint.',
    renewPassword: 'Re-enter credentials when first confirming a private route.',
    needTls: 'This connection requires WSS or HTTPS.',
    needOverlay: 'Use TLS or confirm the encrypted private route.',
    unavailableProvider: 'This agent is unavailable in this directory. Find agents again.',
    fieldEndpoint: 'Service URL',
    fieldHost: 'Local host',
    fieldPort: 'Local gateway port (optional)',
    fieldEncryptedOverlay:
      'I verified that this endpoint uses an encrypted private network (e.g. Tailscale, Headscale, or WireGuard)',
    fieldToken: 'dsh launch token',
    fieldTokenKeep: 'Leave blank to keep the token for the same endpoint',
    fieldClearToken: 'Clear saved credentials',
    fieldModel: 'Model override (optional)',
    fieldPaseoProvider: 'Available agents',
    loadPaseoProviders: 'Find agents',
    loadingPaseoProviders: 'Loading…',
    noPaseoProviders: 'Check the directory and enable agents in Paseo.',
    choosePaseoProvider: 'Choose an agent',
    fieldPaseoPassword: 'Paseo daemon password',
    fieldPaseoCwd: 'Working directory on the Paseo host',
    tokenConfigured: 'Token set',
    deletedAgentToast: 'Agent removed',
    chatWithAgent: 'Chat',
    details: 'Details',
    retest: 'Retest',
    hide: 'Hide',
    historyHeading: 'Remote Conversation History',
    loadingHistory: 'Loading remote sessions…',
    historyErrorTitle: 'Failed to load remote sessions',
    retry: 'Retry',
    noHistory: 'No remote sessions returned by this agent',
    noHistoryMatch: 'No matching conversations',
    searchPlaceholder: 'Search title or session ID…',
    continuePrompt: 'Copy prompt',
    copiedContinue: 'Copied — paste into dsh main chat to continue',
    chatHeading: 'Chat',
    chatNewSession: 'New chat',
    chatEmpty: 'Send a message to start a conversation, or select one from history.',
    chatPlaceholder: 'Message remote agent…',
    chatComposerHint: 'Enter to send · Shift+Enter for newline',
    chatQueueHint: 'Enter to queue · Shift+Enter for newline',
    chatSend: 'Send',
    chatQueue: 'Queue message',
    chatSending: 'Sending…',
    chatQueueHeading: 'Queued',
    chatQueueRemove: 'Remove',
    chatFailed: 'Failed',
    chatCancelled: 'Stopped',
    chatStopping: 'Stopping the remote run…',
    chatStopUnconfirmed: 'The remote stop has not been confirmed',
    chatStopUnconfirmedReleased: 'Local session released. Remote stop unconfirmed.',
    chatReleaseLocalSession: 'Release local session',
    chatRemoteMayRun: 'The previous remote task may still be running.',
    chatBack: 'Agent settings',
    updateLabel: 'Update',
    updateTip: 'Open the Plugins page to update',
    chatPreparing: 'Generating…',
    chatThought: 'Thinking',
    chatToolActivity: 'Activity',
    chatToolInput: 'Tool input',
    chatToolPending: 'Pending',
    chatToolRunning: 'Running',
    chatToolCompleted: 'Completed',
    chatToolFailed: 'Failed',
    chatToolInterrupted: 'Interrupted',
    chatHistoryError: 'Could not load conversation messages',
    chatHistoryLoading: 'Loading conversation messages…',
    chatHistoryUnavailable: 'This gateway does not support reading past messages',
    chatJobError: 'Could not load job progress',
    chatCopyError: 'Could not copy the continuation prompt',
    copiedShort: 'Copied',
    closeBtn: 'Close',
    diagHeading: 'Diagnostics',
    shareHeading: 'Local Chats Shared with Remote',
    shareSub: 'Separate read-only MCP · Deny-by-default · Auto-redacted',
    mcpDisabled: 'Read-only MCP is disabled (enable mcp.enabled in plugin settings)',
    copyYaml: 'Copy YAML',
    copiedYaml: 'Copied YAML',
    sharedOn: 'Shared',
    sharedOff: 'Private',
    noLocalSessions: 'No local sessions listed',
  },
};

const CSS = `
.dk-sidebar-icon { color: #695777; }
.dk-host-icon { position: relative; display: inline-flex; }
.dk-host-count { position: absolute; right: -6px; top: -6px; border-radius: 12px; padding: 0 3px; min-width: 13px; color: white; text-align:center; font: 600 10px/14px system-ui; }
.dk-host-popup { position: fixed; z-index: 9998; right: 22px; top: 52px; padding: 12px 18px; border-radius: 12px; background: var(--dsw-alias-label-primary,#222); color: var(--dsw-alias-bg-layer-1,#fff); font: 500 13px/1.5 system-ui; box-shadow: 0 6px 24px #0002; cursor: pointer; }
.dk-unread { font-size: 11px; color: var(--dk-text-2); padding: 4px 10px; }
body[data-ds-dark-theme] .dk-sidebar-icon { color: #b6a1c4; }

.dk-root {
  --dk-canvas: var(--dsw-static-neutral-bluish-75, var(--dsw-alias-bg-layer-0, #f5f6f8));
  --dk-surface: var(--dsw-alias-bg-layer-1, #ffffff);
  --dk-fill: var(--dsw-alias-bg-layer-2, #f1f2f5);
  --dk-hover: var(--dsw-alias-interactive-bg-hover, rgba(15, 23, 42, 0.05));
  --dk-active: rgba(15, 23, 42, 0.075);
  --dk-line: var(--dsw-alias-border-l2, rgba(15, 23, 42, 0.08));
  --dk-line-fine: var(--dsw-alias-border-l3, rgba(15, 23, 42, 0.055));
  --dk-text: var(--dsw-alias-label-primary, #111827);
  --dk-text-2: var(--dsw-alias-label-secondary, #6b7280);
  --dk-text-3: var(--dsw-alias-label-tertiary, #9ca3af);
  --dk-btn-fill: var(--dsw-alias-button-primary-fill, #111827);
  --dk-btn-ink: var(--dsw-alias-label-primary-foreground, #ffffff);
  --dk-ok: #16a34a;
  --dk-warn: #d97706;
  --dk-err: #dc2626;
  --dk-shadow: var(--dsw-shadow-lv1, 0 1px 2px rgba(15, 23, 42, 0.04));
  --dk-shadow-float: 0 2px 14px rgba(15, 23, 42, 0.05), 0 1px 2px rgba(15, 23, 42, 0.04);
  --dk-mono: ui-monospace, 'SF Mono', SFMono-Regular, Menlo, Monaco, monospace;

  height: 100%;
  overflow-y: auto;
  box-sizing: border-box;
  background: var(--dk-canvas);
  color: var(--dk-text);
  font-size: 13.5px;
  line-height: 1.5;
  -webkit-font-smoothing: antialiased;
}
body[data-ds-dark-theme] .dk-root {
  --dk-canvas: var(--dsw-alias-bg-layer-0, #111318);
  --dk-surface: var(--dsw-alias-bg-layer-1, #181b22);
  --dk-fill: var(--dsw-alias-bg-layer-2, #222631);
  --dk-hover: var(--dsw-alias-interactive-bg-hover, rgba(255, 255, 255, 0.06));
  --dk-active: rgba(255, 255, 255, 0.09);
  --dk-line: var(--dsw-alias-border-l2, rgba(255, 255, 255, 0.09));
  --dk-line-fine: var(--dsw-alias-border-l3, rgba(255, 255, 255, 0.055));
  --dk-text: var(--dsw-alias-label-primary, #eef0f4);
  --dk-text-2: var(--dsw-alias-label-secondary, #9ca3af);
  --dk-text-3: var(--dsw-alias-label-tertiary, #6b7280);
  --dk-btn-fill: var(--dsw-alias-button-primary-fill, #f3f4f6);
  --dk-btn-ink: var(--dsw-alias-label-primary-foreground, #111827);
  --dk-ok: #4ade80;
  --dk-warn: #fbbf24;
  --dk-err: #f87171;
  --dk-shadow: 0 1px 2px rgba(0, 0, 0, 0.28);
  --dk-shadow-float: 0 4px 20px rgba(0, 0, 0, 0.35);
}

.dk-root *, .dk-root *::before, .dk-root *::after { box-sizing: border-box; }
.dk-root::-webkit-scrollbar, .dk-chat-log::-webkit-scrollbar, .dk-chat-session-list::-webkit-scrollbar { width: 5px; height: 5px; }
.dk-root::-webkit-scrollbar-thumb, .dk-chat-log::-webkit-scrollbar-thumb, .dk-chat-session-list::-webkit-scrollbar-thumb {
  background: color-mix(in srgb, var(--dk-text) 14%, transparent);
  border-radius: 999px;
}
.dk-root::-webkit-scrollbar-track, .dk-chat-log::-webkit-scrollbar-track, .dk-chat-session-list::-webkit-scrollbar-track { background: transparent; }

.dk-mono { font-family: var(--dk-mono); }
.dk-muted { font-size: 12px; color: var(--dk-text-2); }
.dk-icon { display: inline-flex; align-items: center; justify-content: center; flex-shrink: 0; }
.dk-spin { animation: dk-spin 0.9s linear infinite; }
@keyframes dk-spin { to { transform: rotate(360deg); } }
@keyframes dk-pulse { 0%, 100% { opacity: 1; } 50% { opacity: 0.3; } }

/* Status dots */
.dk-dot { display: inline-block; width: 7px; height: 7px; border-radius: 50%; flex-shrink: 0; background: var(--dk-text-3); }
.dk-dot-ok { background: var(--dk-ok); }
.dk-dot-warn { background: var(--dk-warn); }
.dk-dot-err { background: var(--dk-err); }
.dk-dot-live { background: #3b82f6; animation: dk-pulse 1.3s ease-in-out infinite; }

/* Native quiet buttons */
.dk-btn {
  display: inline-flex; align-items: center; justify-content: center; gap: 6px;
  height: 30px; padding: 0 11px; border-radius: 8px; font-family: inherit;
  font-size: 12.5px; font-weight: 500; line-height: 1; white-space: nowrap;
  border: 1px solid var(--dk-line); background: var(--dk-surface); color: var(--dk-text);
  cursor: pointer; transition: background-color 0.12s ease, border-color 0.12s ease, color 0.12s ease, opacity 0.12s ease;
}
.dk-btn:hover:not(:disabled) { background: var(--dk-hover); }
.dk-btn:focus-visible { outline: 2px solid color-mix(in srgb, var(--dk-text) 30%, transparent); outline-offset: 1px; }
.dk-btn:disabled { opacity: 0.4; cursor: not-allowed; }
.dk-btn-sm { height: 27px; padding: 0 9px; font-size: 12px; border-radius: 7px; gap: 5px; }
.dk-btn-icon { width: 28px; height: 28px; padding: 0; border-radius: 7px; }
.dk-btn-primary {
  background: var(--dk-btn-fill); color: var(--dk-btn-ink); border-color: transparent;
}
.dk-btn-primary:hover:not(:disabled) { opacity: 0.88; background: var(--dk-btn-fill); }
.dk-btn-ghost { border-color: transparent; background: transparent; color: var(--dk-text-2); }
.dk-btn-ghost:hover:not(:disabled) { background: var(--dk-hover); color: var(--dk-text); }
.dk-btn-danger { border-color: transparent; background: transparent; color: var(--dk-text-3); }
.dk-btn-danger:hover:not(:disabled) { background: color-mix(in srgb, var(--dk-err) 10%, transparent); color: var(--dk-err); }
.dk-btn-danger-armed {
  background: color-mix(in srgb, var(--dk-err) 12%, transparent);
  border-color: color-mix(in srgb, var(--dk-err) 30%, transparent);
  color: var(--dk-err);
}

/* ==================== DASHBOARD (CALM GROUPED SETTINGS) ==================== */
.dk-page { padding: 28px 32px 48px; }
.dk-wrap { max-width: 860px; margin: 0 auto; display: flex; flex-direction: column; gap: 20px; }

.dk-topbar {
  display: flex; align-items: center; justify-content: space-between; gap: 16px; flex-wrap: wrap;
}
.dk-update { display:inline-flex; align-items:center; gap:6px; padding:3px 9px; border:1px solid var(--dk-line); border-radius:9px; background:var(--dk-surface); color:var(--dk-text-2); font-size:12px; line-height:1.4; text-decoration:none; white-space:nowrap; flex-shrink:0; }
.dk-update strong { font-weight:600; color:#b85b00; }
body[data-ds-dark-theme] .dk-update strong { color:#ffb353; }
.dk-update:hover { background:var(--dk-fill); }
@media(max-width:640px) { .dk-update span { display:none; } }
.dk-topbar-left { display: flex; align-items: baseline; gap: 12px; flex-wrap: wrap; }
.dk-title { font-size: 18px; font-weight: 600; letter-spacing: -0.015em; margin: 0; color: var(--dk-text); }
.dk-summary-inline {
  display: inline-flex; align-items: center; gap: 10px; font-size: 12.5px; color: var(--dk-text-2);
}
.dk-summary-item { display: inline-flex; align-items: center; gap: 5px; }
.dk-summary-warn { color: var(--dk-warn); font-weight: 500; }
.dk-topbar-right { display: flex; align-items: center; gap: 6px; }

.dk-group-head {
  display: flex; align-items: center; justify-content: space-between; gap: 10px;
  padding: 0 4px 8px;
}
.dk-group-label { font-size: 12px; font-weight: 500; color: var(--dk-text-2); }

/* Grouped List Surface */
.dk-list {
  background: var(--dk-surface);
  border: 1px solid var(--dk-line);
  border-radius: 12px;
  box-shadow: var(--dk-shadow);
  overflow: hidden;
}
.dk-agent-row {
  border-bottom: 1px solid var(--dk-line-fine);
  transition: background-color 0.12s ease;
}
.dk-agent-row:last-child { border-bottom: 0; }
.dk-agent-main {
  display: flex; align-items: center; justify-content: space-between; gap: 16px;
  padding: 15px 18px;
}
.dk-agent-left { display: flex; align-items: flex-start; gap: 12px; min-width: 0; flex: 1; }
.dk-agent-dot-wrap { display: inline-flex; align-items: center; padding-top: 7px; flex-shrink: 0; }
.dk-agent-info { min-width: 0; flex: 1; display: flex; flex-direction: column; gap: 2px; }
.dk-agent-title-line { display: flex; align-items: center; gap: 8px; min-width: 0; flex-wrap: wrap; }
.dk-agent-name { font-size: 14px; font-weight: 600; color: var(--dk-text); }
.dk-agent-kind {
  font-size: 11px; color: var(--dk-text-2); background: var(--dk-fill);
  padding: 1px 6px; border-radius: 5px;
}
.dk-agent-key { display: inline-flex; align-items: center; color: var(--dk-text-3); }
.dk-agent-sub {
  font-size: 12px; color: var(--dk-text-2);
  overflow: hidden; text-overflow: ellipsis; white-space: nowrap;
}
.dk-agent-actions { display: flex; align-items: center; gap: 2px; flex-shrink: 0; }
.dk-agent-actions .dk-btn-chat-go { margin-left: 6px; }

/* Inline expanded diagnostics */
.dk-diag {
  padding: 10px 18px 14px 37px;
  border-top: 1px solid var(--dk-line-fine);
  background: color-mix(in srgb, var(--dk-fill) 45%, var(--dk-surface));
  display: grid; grid-template-columns: max-content minmax(0, 1fr); gap: 6px 18px; align-items: baseline;
}
.dk-diag-step {
  display: inline-flex; align-items: center; gap: 6px; white-space: nowrap;
  font-size: 12px; font-weight: 500;
}
.dk-diag-ok { color: var(--dk-ok); }
.dk-diag-err { color: var(--dk-err); }
.dk-diag-detail { font-size: 12px; color: var(--dk-text-2); overflow-wrap: anywhere; }
.dk-diag-hint { grid-column: 1 / -1; padding-left: 19px; font-size: 11.5px; color: var(--dk-text-2); }

.dk-row-err {
  margin: 0 18px 14px 37px; padding: 8px 11px; border-radius: 8px; font-size: 12px;
  background: color-mix(in srgb, var(--dk-err) 7%, transparent);
  color: var(--dk-err); display: flex; flex-direction: column; gap: 3px;
}

/* Active jobs / approvals */
.dk-job-row {
  padding: 13px 18px; border-bottom: 1px solid var(--dk-line-fine);
  display: flex; flex-direction: column; gap: 8px;
}
.dk-job-row:last-child { border-bottom: 0; }
.dk-job-top { display: flex; align-items: center; justify-content: space-between; gap: 10px; flex-wrap: wrap; }
.dk-pre {
  margin: 0; padding: 9px 11px; border-radius: 8px;
  background: var(--dk-fill); font-size: 12px; color: var(--dk-text);
  overflow-x: auto; white-space: pre-wrap; word-break: break-word;
}

/* MCP Share */
.dk-mcp-footnote {
  display: flex; align-items: center; gap: 8px; padding: 2px 4px;
  font-size: 12px; color: var(--dk-text-3);
}
.dk-mcp-row {
  display: flex; align-items: center; justify-content: space-between; gap: 12px;
  padding: 12px 18px; border-bottom: 1px solid var(--dk-line-fine);
}
.dk-mcp-row:last-child { border-bottom: 0; }
.dk-switch {
  display: inline-flex; align-items: center; gap: 6px; padding: 4px 10px; border-radius: 999px;
  font-size: 12px; font-weight: 500; border: 0; cursor: pointer; font-family: inherit;
  transition: background-color 0.14s ease, color 0.14s ease;
}
.dk-switch.is-on { background: color-mix(in srgb, var(--dk-ok) 13%, transparent); color: var(--dk-ok); }
.dk-switch.is-off { background: var(--dk-fill); color: var(--dk-text-2); }

.dk-empty {
  padding: 40px 24px; text-align: center; display: flex; flex-direction: column; align-items: center; gap: 12px;
  color: var(--dk-text-2); font-size: 13px;
}

.dk-errbox {
  background: color-mix(in srgb, var(--dk-err) 8%, var(--dk-surface));
  border: 1px solid color-mix(in srgb, var(--dk-err) 22%, transparent);
  border-radius: 10px; padding: 10px 13px; color: var(--dk-err); font-size: 12.5px;
  display: flex; flex-direction: column; gap: 6px;
}
.dk-warnbox {
  background: color-mix(in srgb, var(--dk-warn) 8%, var(--dk-surface));
  border: 1px solid color-mix(in srgb, var(--dk-warn) 26%, transparent);
  border-radius: 10px; padding: 12px 14px; display: flex; flex-direction: column; gap: 8px;
}
.dk-infobox {
  background: var(--dk-fill); border-radius: 8px; padding: 9px 12px;
  font-size: 12px; color: var(--dk-text-2); line-height: 1.5;
}

/* Inputs & Modal */
.dk-input {
  width: 100%; height: 34px; padding: 0 11px; border-radius: 8px; font-size: 13px; font-family: inherit;
  border: 1px solid var(--dk-line); background: var(--dk-surface); color: var(--dk-text); outline: none;
  transition: border-color 0.14s ease;
}
.dk-input:focus { border-color: color-mix(in srgb, var(--dk-text) 45%, transparent); }
.dk-input:disabled { opacity: 0.55; background: var(--dk-fill); cursor: not-allowed; }
.dk-modal-bg {
  position: fixed; inset: 0; z-index: 9990;
  background: rgba(0, 0, 0, 0.36); backdrop-filter: blur(4px);
  display: flex; align-items: center; justify-content: center; padding: 20px;
}
.dk-modal {
  width: 100%; max-width: 500px; max-height: 88vh; overflow-y: auto;
  background: var(--dk-surface); border: 1px solid var(--dk-line); border-radius: 14px;
  padding: 20px 22px; box-shadow: 0 18px 48px rgba(0, 0, 0, 0.22);
  display: flex; flex-direction: column; gap: 14px;
}
.dk-fields { min-width: 0; padding: 0; border: 0; margin: 0; display: flex; flex-direction: column; gap: 14px; }
.dk-modal-head { display: flex; align-items: center; justify-content: space-between; gap: 10px; }
.dk-modal-title { font-size: 15px; font-weight: 600; margin: 0; }
.dk-hint { color:var(--dk-text-2); font-size:12px; padding:9px 12px; border-radius:8px; background:var(--dk-fill); }
.dk-confirm { display:flex; gap:8px; align-items:center; font-size:12px; }
.dk-modal .dk-field { min-width:0; }
.dk-modal .dk-muted:empty { display:none; }
.dk-modal-foot { display: flex; justify-content: flex-end; gap: 8px; padding-top: 6px; }
.dk-field { display: flex; flex-direction: column; gap: 5px; font-size: 12px; font-weight: 500; color: var(--dk-text-2); }
.dk-field-row { display: grid; grid-template-columns: 1fr 1fr; gap: 10px; }

.dk-toast {
  position: fixed; top: 16px; left: 50%; transform: translateX(-50%); z-index: 9999;
  padding: 7px 14px; border-radius: 999px; font-size: 12.5px; font-weight: 500;
  background: var(--dk-btn-fill); color: var(--dk-btn-ink); box-shadow: 0 8px 24px rgba(0, 0, 0, 0.18);
}

/* ==================== NATIVE TWO-PANE CHAT ==================== */
.dk-chat-page {
  display: grid;
  position: relative;
  grid-template-columns: min(var(--dk-history-width), 50%) 0 minmax(0, 1fr);
  height: 100%;
  overflow: hidden;
  background: var(--dk-surface);
}

/* Left Rail */
.dk-divider {
  position: relative; z-index: 1; width: 10px; margin-left: -5px;
  cursor: col-resize; touch-action: none; user-select: none;
}
.dk-divider:is(:hover, :focus-visible, :active)::after {
  content: ''; position: absolute; inset: 0 4px; background: var(--dk-text-3);
}
.dk-chat-rail {
  min-height: 0;
  background: var(--dk-canvas);
  border-right: 1px solid var(--dk-line);
  display: flex; flex-direction: column; overflow: hidden;
}
.dk-rail-top {
  height: 48px; padding: 0 10px;
  display: flex; align-items: center; justify-content: space-between; gap: 6px;
  flex-shrink: 0;
}
.dk-rail-controls {
  padding: 0 10px 10px; display: flex; flex-direction: column; gap: 8px; flex-shrink: 0;
}
.dk-machine { color:var(--dk-text-3); font-size:12px; margin:12px 8px 4px; white-space:nowrap; overflow:hidden; text-overflow:ellipsis; flex-shrink:0; }
button.dk-agent-pick { flex-shrink: 0; height: 34px; color: var(--dk-text); }
.dk-agent-pick .dk-chat-session-title { font-weight: 600; }
.dk-history { padding-left: 10px; margin: 0 0 6px 11px; border-left: 1px solid var(--dk-line); }
.dk-attention { flex-shrink: 0; max-height: 30%; overflow: auto; border-bottom: 1px solid var(--dk-line); padding-bottom: 6px; }
.dk-attention .dk-chat-session-time, .dk-count { color: var(--dk-warn); }
.dk-chat-page .dk-toggle { position: absolute; z-index: 1; top: 9px; left: calc(min(var(--dk-history-width), 50%) + 10px); }
.dk-notice { position: absolute; top: 54px; right: 12px; width: min(300px, 85%); z-index: 2; background: var(--dk-surface); box-shadow: var(--dk-shadow-float); border-radius: 9px; }
.dk-count { position: absolute; top: -6px; right: -5px; font-size: 11px; background: var(--dk-surface); }
.dk-chat-page.dk-collapsed { grid-template-columns: minmax(0, 1fr); grid-template-rows: minmax(0, 1fr); }
.dk-collapsed .dk-chat-rail, .dk-collapsed .dk-divider { display: none; }
.dk-collapsed .dk-toggle { left: 10px; }
.dk-chat-page .dk-chat-thread-header { padding-left: 50px; }
.dk-search-row { display: flex; align-items: center; gap: 4px; }
.dk-search-wrap { position: relative; flex: 1; min-width: 0; display: flex; align-items: center; }
.dk-search-icon {
  position: absolute; left: 9px; color: var(--dk-text-3); pointer-events: none;
  display: inline-flex; align-items: center;
}
.dk-search-input {
  width: 100%; height: 30px; padding: 0 8px 0 28px; border-radius: 8px; font-size: 12px; font-family: inherit;
  border: 1px solid transparent; background: var(--dk-hover); color: var(--dk-text); outline: none;
  transition: background-color 0.14s ease, border-color 0.14s ease;
}
.dk-search-input:focus { background: var(--dk-surface); border-color: var(--dk-line); }
.dk-search-input::placeholder { color: var(--dk-text-3); }

.dk-chat-session-list {
  flex: 1; min-height: 0; overflow-y: auto; padding: 2px 8px 12px;
  display: flex; flex-direction: column; gap: 2px;
}
.dk-chat-session {
  display: flex; align-items: center; justify-content: space-between; gap: 8px;
  width: 100%; text-align: left; font-family: inherit;
  padding: 8px 10px; border-radius: 8px; border: 0;
  background: transparent; color: var(--dk-text-2); cursor: pointer;
  transition: background-color 0.1s ease, color 0.1s ease;
}
.dk-chat-session:hover { background: var(--dk-hover); color: var(--dk-text); }
.dk-chat-session[aria-current="true"] { background: var(--dk-active); color: var(--dk-text); }
.dk-chat-session-title {
  font-size: 13px; font-weight: 400; line-height: 1.35; min-width: 0; flex: 1;
  overflow: hidden; text-overflow: ellipsis; white-space: nowrap;
}
.dk-chat-session[aria-current="true"] .dk-chat-session-title { font-weight: 500; }
.dk-chat-session-time {
  font-size: 11px; color: var(--dk-text-3); flex-shrink: 0; font-variant-numeric: tabular-nums;
}
.dk-session-row { position: relative; }
.dk-session-row .dk-more { position: absolute; right: 2px; top: 3px; opacity: 0; font-size: 10px; }
.dk-session-row:is(:hover,:focus-within) .dk-more, .dk-more[aria-expanded=true] { opacity: 1; }
.dk-session-row:is(:hover,:focus-within) .dk-chat-session-time { visibility: hidden; }
.dk-session-row:is(:hover,:focus-within) .dk-chat-session { padding-right: 30px; }
@media (hover: none) {
  .dk-session-row .dk-more { opacity: 1; }
  .dk-session-row .dk-chat-session { padding-right: 30px; }
  .dk-session-row .dk-chat-session-time { display: none; }
}
.dk-pin { color: var(--dk-text-3); font-size: 8px; }
.dk-actions, .dk-rename { display: flex; align-items: center; gap: 3px; padding: 4px; }
.dk-actions { flex-direction: column; align-items: stretch; background: var(--dk-surface); border-radius: 9px; box-shadow: var(--dk-shadow); }
.dk-actions .dk-btn { justify-content: flex-start; }
.dk-rename input { min-width: 0; }
.dk-sessions-empty { padding: 24px 12px; text-align: center; font-size: 12px; color: var(--dk-text-3); }

/* Right Thread Pane */
.dk-chat-thread {
  display: grid; grid-template-rows: 48px minmax(0, 1fr) auto;
  min-width: 0; min-height: 0; background: var(--dk-surface);
}
.dk-chat-thread-header {
  height: 48px; padding: 0 22px;
  border-bottom: 1px solid var(--dk-line-fine);
  display: flex; align-items: center; justify-content: space-between; gap: 14px;
}
.dk-chat-thread-left { display: flex; align-items: baseline; gap: 10px; min-width: 0; }
.dk-chat-thread-header h2 {
  margin: 0; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap;
  font-size: 14px; font-weight: 600; color: var(--dk-text);
}
.dk-chat-thread-agent { font-size: 12px; color: var(--dk-text-3); max-width: 45%; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }

.dk-chat-log { min-height: 0; overflow-y: auto; display: flex; flex-direction: column; }
.dk-chat-messages {
  display: flex; flex-direction: column; gap: 24px;
  width: 100%; max-width: 720px; margin: 0 auto;
  padding: 28px 24px 36px; flex: 1;
}
.dk-chat-welcome {
  margin: auto; padding: 40px 20px; text-align: center; max-width: 380px;
  display: flex; flex-direction: column; align-items: center; gap: 8px;
}
.dk-chat-welcome-mark {
  width: 40px; height: 40px; border-radius: 50%; background: var(--dk-fill);
  color: var(--dk-text-2); display: inline-flex; align-items: center; justify-content: center;
  margin-bottom: 4px;
}
.dk-chat-welcome-title { font-size: 16px; font-weight: 600; color: var(--dk-text); }

/* Messages: calm, borderless, native */
.dk-chat-user {
  align-self: flex-end; max-width: 78%;
  white-space: pre-wrap; overflow-wrap: anywhere;
  font-size: 14px; line-height: 1.62;
  border-radius: 18px !important;
}
.dk-chat-turn { display: flex; flex-direction: column; gap: 20px; min-width: 0; overflow-wrap: anywhere; }
.dk-chat-assistant {
  display: grid; grid-template-columns: 26px minmax(0, 1fr); gap: 12px; align-items: start;
}
.dk-chat-mark {
  width: 24px; height: 24px; border-radius: 50%; margin-top: 1px;
  background: var(--dk-fill); color: var(--dk-text-2);
  display: inline-flex; align-items: center; justify-content: center;
}
.dk-chat-assistant-body {
  min-width: 0; display: flex; flex-direction: column; gap: 10px;
  font-size: 14px; line-height: 1.72; color: var(--dk-text);
}
.dk-chat-markdown > :first-child { margin-top: 0; }
.dk-chat-markdown > :last-child { margin-bottom: 0; }

/* Quiet inline Thought & Tool disclosure */
.dk-chat-activity { font-size: 12.5px; color: var(--dk-text-2); }
.dk-chat-activity summary {
  list-style: none; cursor: pointer; display: inline-flex; align-items: center; gap: 6px;
  padding: 2px 0; user-select: none; color: var(--dk-text-2);
  transition: color 0.12s ease;
}
.dk-chat-activity summary::-webkit-details-marker { display: none; }
.dk-chat-activity summary:hover { color: var(--dk-text); }
.dk-chat-activity-chevron { transition: transform 0.14s ease; color: var(--dk-text-3); }
.dk-chat-activity[open] .dk-chat-activity-chevron { transform: rotate(90deg); }
.dk-chat-thought {
  margin: 6px 0 2px 5px; padding-left: 12px;
  border-left: 1.5px solid var(--dk-line);
  font-size: 12.5px; line-height: 1.62; color: var(--dk-text-2);
}
.dk-chat-activity ul {
  list-style: none; margin: 6px 0 2px 5px; padding: 0 0 0 12px;
  border-left: 1.5px solid var(--dk-line);
  display: flex; flex-direction: column; gap: 8px;
}
.dk-chat-activity li {
  display: grid; grid-template-columns: minmax(0, 1fr) auto; align-items: baseline; gap: 4px 12px;
}
.dk-chat-activity-name { color: var(--dk-text); font-weight: 500; font-size: 12px; }
.dk-chat-activity-state { font-size: 11.5px; color: var(--dk-text-3); }
.dk-chat-activity-state.is-ok { color: var(--dk-ok); }
.dk-chat-activity-state.is-err { color: var(--dk-err); }
.dk-chat-activity-state.is-run { color: var(--dk-warn); }
.dk-chat-activity-input { grid-column: 1 / -1; min-width: 0; }

.dk-chat-status {
  display: inline-flex; align-items: center; gap: 10px; align-self: flex-start;
  font-size: 12.5px; color: var(--dk-text-2);
}

/* Floating Pill/Rounded Composer */
.dk-chat-form { width: 100%; padding: 4px 24px 18px; background: var(--dk-surface); }
.dk-delivery { align-self: flex-end; font-size: 12px; }
.dk-chat-form-inner .dk-jump { position: absolute; bottom: calc(100% + 10px); left: 50%; transform: translateX(-50%); box-shadow: var(--dk-shadow-float); border-radius: 20px; }
.dk-chat-form-inner { position: relative; max-width: 720px; margin: 0 auto; display: flex; flex-direction: column; gap: 8px; }
.dk-chat-queue {
  background: var(--dk-fill);
  border: 1px solid var(--dk-line);
  border-radius: 14px;
  padding: 8px 12px;
  display: flex; flex-direction: column; gap: 6px;
}
.dk-chat-queue-head {
  display: flex; align-items: center; justify-content: space-between; gap: 8px;
  font-size: 11.5px; font-weight: 600; color: var(--dk-text-2);
}
.dk-chat-queue-list {
  display: flex; flex-direction: column; gap: 4px;
  max-height: min(10rem, 24vh); overflow-y: auto;
}
.dk-chat-queue-list > * { flex-shrink: 0; }
.dk-chat-queue-item {
  display: flex; align-items: center; justify-content: space-between; gap: 10px;
  padding: 4px 6px; border-radius: 8px; background: var(--dk-surface);
  border: 1px solid var(--dk-line-fine);
}
.dk-chat-queue-text {
  min-width: 0; flex: 1; font-size: 12.5px; color: var(--dk-text);
  white-space: nowrap; overflow: hidden; text-overflow: ellipsis;
}
.dk-chat-composer-box {
  background: var(--dk-surface);
  border: 1px solid var(--dk-line);
  border-radius: 20px;
  box-shadow: var(--dk-shadow-float);
  display: flex; flex-direction: column;
  transition: border-color 0.15s ease;
}
.dk-chat-composer-box:focus-within { border-color: color-mix(in srgb, var(--dk-text) 28%, transparent); }
.dk-chat-textarea {
  width: 100%; min-height: 44px; max-height: 160px; resize: none;
  padding: 13px 16px 4px; border: 0; background: transparent; color: var(--dk-text);
  font-size: 14px; line-height: 1.55; font-family: inherit; outline: none;
}
.dk-chat-textarea::placeholder { color: var(--dk-text-3); }
.dk-chat-composer-bar {
  display: flex; align-items: center; justify-content: space-between; gap: 10px;
  padding: 4px 10px 9px 16px;
}
.dk-chat-hint { font-size: 11.5px; color: var(--dk-text-3); }
.dk-send-circle {
  width: 30px; height: 30px; border-radius: 50%; border: 0; padding: 0;
  background: var(--dk-btn-fill); color: var(--dk-btn-ink);
  display: inline-flex; align-items: center; justify-content: center;
  cursor: pointer; flex-shrink: 0; transition: opacity 0.14s ease, transform 0.12s ease;
}
.dk-send-circle:hover:not(:disabled) { opacity: 0.85; }
.dk-send-circle:active:not(:disabled) { transform: scale(0.95); }
.dk-send-circle:disabled { opacity: 0.28; cursor: not-allowed; }

@media (max-width: 760px) {
  .dk-page { padding: 18px 16px 32px; }
  .dk-agent-main { flex-direction: column; align-items: flex-start; gap: 10px; }
  .dk-chat-page { grid-template-columns: minmax(0, 1fr); grid-template-rows: auto minmax(0, 1fr); }
  .dk-divider { display: none; }
  .dk-chat-page .dk-toggle { left: 6px; top: 9px; }
  .dk-rail-top { padding-left: 42px; }
  .dk-chat-page:not(.dk-collapsed) .dk-chat-thread-header { padding-left: 12px; }
  .dk-chat-rail { max-height: min(42vh, 280px); border-right: 0; border-bottom: 1px solid var(--dk-line); }
  .dk-chat-messages { padding: 18px 16px 24px; }
  .dk-chat-form { padding: 4px 14px 14px; }
  .dk-field-row { grid-template-columns: 1fr; }
}
`;

function injectStyles(): () => void {
  if (typeof document === 'undefined') return () => {};
  let el = document.getElementById(STYLE_ID);
  if (!el) {
    el = document.createElement('style');
    el.id = STYLE_ID;
    document.head.appendChild(el);
  }
  el.textContent = CSS;
  return () => {
    document.getElementById(STYLE_ID)?.remove();
  };
}

function formatSessionTime(value: string | number | undefined, lang: Language): string {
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

const KNOT_PATH = 'M9 15l-1 1a4.45 4.45 0 1 1 0-8l8 8a4.45 4.45 0 1 0 0-8l-1 1';

function makeIcons(React: ReactModule) {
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

function getClientService<T>(ctx: ClientContext, key: 'locale' | 'slots' | 'connection'): T | undefined {
  if (typeof ctx.get === 'function') return ctx.get(key) as T | undefined;
  return ctx[key] as T | undefined;
}

class ApiError extends Error {
  constructor(
    readonly status: number,
    message: string,
    readonly step?: DoctorStep,
  ) {
    super(message);
  }
}

async function apiPost<T>(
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

function defaultPortForKind(kind: AgentFormState['kind']): string {
  return kind === 'dsh' ? '18790' : '6767';
}

function formatDirectEndpoint(agent: AgentSummary): string {
  const scheme = (agent.kind === 'paseo' ? 'ws' : 'http') + (agent.tls ? 's' : '');
  const hostname = agent.host ?? '127.0.0.1';
  const host = hostname.includes(':') && !hostname.startsWith('[') ? `[${hostname}]` : hostname;
  const port = agent.port;
  const omitPort = (agent.tls && port === 443) || (!agent.tls && port === 80) || !port;
  return `${scheme}://${host}${omitPort ? '' : `:${port}`}${agent.basePath ?? ''}`;
}

function connectionFields(form: AgentFormState) {
  return {
    sourceId: form.source?.id,
    sourceRevision: form.source?.revision,
    transport: form.transport,
    endpoint: form.transport === 'direct' ? form.endpoint.trim() : undefined,
    host: form.transport === 'local' ? form.host.trim() : undefined,
    port: form.transport === 'local' ? form.port.trim() : undefined,
    encryptedOverlay: form.encryptedOverlay,
    token: form.token,
    clearToken: form.clearToken,
  };
}

function withEndpoint(form: AgentFormState, input: string): AgentFormState {
  const next = { ...form, endpoint: input, paseoProvider: '', encryptedOverlay: false, token: '', clearToken: false };
  if (!input.trim()) return next;
  try {
    const url = new URL(/^(https?|wss?):\/\//i.test(input.trim()) ? input.trim() : `http://${input.trim()}`);
    if (url.username || url.password || url.hash) return next;
    const token = url.searchParams.get('token');
    if (
      token &&
      /^https?:\/\//i.test(input.trim()) &&
      /^https?:$/.test(url.protocol) &&
      [...url.searchParams.keys()].length === 1
    ) {
      next.endpoint = url.origin + url.pathname;
      next.token = token;
      next.clearToken = false;
      if (form.kind !== 'dsh') next.model = '';
      next.kind = 'dsh';
    } else if (!form.editing && !form.manualKind) {
      next.kind = url.port === '18790' && !/^wss?:$/.test(url.protocol) ? 'dsh' : 'paseo';
    }
    if (!form.editing && !form.manualId) {
      next.id = isLoopbackEndpoint(url.hostname)
        ? [next.kind, url.port || defaultPortForKind(next.kind)].join('-')
        : url.hostname
            .replace(/[^a-zA-Z0-9._-]/g, '')
            .replace(/^[._-]+/, '')
            .slice(0, 80);
    }
  } catch {
    // Incomplete addresses remain editable and are validated by the host on save.
  }
  return next;
}

function isLoopbackEndpoint(address: string): boolean {
  const hasScheme = /^(?:https?|wss?):\/\//i.test(address);
  const bareIpv6 = !address.startsWith('[') && address.indexOf(':') !== address.lastIndexOf(':');
  try {
    const { hostname } = new URL(hasScheme ? address : `http://${bareIpv6 ? `[${address}]` : address}`);
    return (
      hostname === 'localhost' ||
      hostname === '[::1]' ||
      /^\[::ffff:7f[\da-f]{2}:[\da-f]+\]$/.test(hostname) ||
      (/^127(?:\.\d{1,3}){3}$/.test(hostname) && (hasScheme || hostname === address.replace(/:\d+$/, '')))
    );
  } catch {
    return false;
  }
}

type Language = 'zh-CN' | 'en';
type Translate = (key: string) => string;

const MARKDOWN_LABELS = {
  'zh-CN': { code: { copyLabel: '复制', copiedLabel: '已复制' }, footnotes: '脚注' },
  en: { code: { copyLabel: 'Copy', copiedLabel: 'Copied' }, footnotes: 'Footnotes' },
};

const TOOL_STATUS_LABEL: Record<ToolStatus, string> = {
  pending: 'chatToolPending',
  running: 'chatToolRunning',
  completed: 'chatToolCompleted',
  failed: 'chatToolFailed',
  interrupted: 'chatToolInterrupted',
};

function isQueuedJob(job?: JobSummary): boolean {
  return Boolean(job?.queued && job.status === 'queued');
}

function isRunning(job?: Pick<JobSummary, 'status' | 'remoteStop'>): boolean {
  return (
    job?.status === 'queued' ||
    job?.status === 'running' ||
    job?.remoteStop === 'pending' ||
    job?.remoteStop === 'unconfirmed'
  );
}

function compareJobOrder(a: JobSummary, b: JobSummary): number {
  return a.createdAt - b.createdAt || (a.sequence ?? 0) - (b.sequence ?? 0);
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

type Activity = Pick<JobSummary, 'id' | 'status' | 'remoteStop'> & { approval: boolean };

function makeActivity() {
  let known: Map<string, Activity> | undefined;
  const unread = new Set<string>();
  let selected: string | undefined;
  function update(items: Activity[]) {
    const next = new Map(items.map((item) => [item.id, item]));
    for (const id of unread) if (!next.has(id)) unread.delete(id);
    for (const item of items) {
      const previous = known?.get(item.id);
      if (known && previous?.status !== item.status && (item.status === 'completed' || item.status === 'failed')) {
        unread.add(item.id);
      }
    }
    known = next;
    return items.find((item) => item.approval)
      ? 'review'
      : unread.size
        ? items.some((item) => unread.has(item.id) && item.status === 'failed')
          ? 'chatFailed'
          : 'done'
        : items.some((item) => isRunning(item))
          ? 'liveTag'
          : '';
  }
  return {
    update,
    unread,
    select(id: string) {
      selected = id;
    },
    takeSelection() {
      const id = selected;
      selected = undefined;
      return id;
    },
  };
}

type ActivityFeed = ReturnType<typeof makeActivity>;

function untitled(id: string, t: Translate) {
  return [t('untitled'), id.slice(-5)].join(' · ');
}

function connectionError(message: string, t: Translate) {
  if (message.includes('configured provider is unavailable')) return t('unavailableProvider');
  if (message.includes('dsh web launch token is required')) return t('missingToken');
  if (/gateway credentials require https/i.test(message)) return t('privateRoute');
  if (/HTTP 40[13]|unauthorized|incorrect password|authentication failed/i.test(message)) return t('checkToken');
  if (/ECONNREFUSED|ENOTFOUND|ETIMEDOUT|EAI_AGAIN/.test(message)) return t('unreachable');
  return message;
}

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

function retain<K, V>(map: Map<K, V>, key: K, value: V) {
  map.delete(key);
  map.set(key, value);
  if (map.size > 100) map.delete(map.keys().next().value!);
}

type SessionPreference = { name?: string; pinned?: boolean };

function sessionPreferences() {
  const entries = new Map<string, SessionPreference>();
  try {
    const saved = JSON.parse(sessionStorage.getItem('dsh-knot:preferences') ?? '[]');
    for (const [key, value] of saved) {
      if (typeof key === 'string' && value && (!value.name || typeof value.name === 'string'))
        retain(entries, key, value);
    }
  } catch {
    // Keep preferences in memory when tab storage is unavailable.
  }
  return entries;
}

function makeRemoteChat(React: ReactModule, ctx: ClientContext, primitives: ChatPrimitives) {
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
    const preferenceKey = (id: string) => JSON.stringify([agent.revision, id]);
    const preference = (id: string) => preferences.get(preferenceKey(id));
    const updatePreference = (id: string, changes: SessionPreference) => {
      retain(preferences, preferenceKey(id), { ...preference(id), ...changes });
      try {
        sessionStorage.setItem('dsh-knot:preferences', JSON.stringify([...preferences]));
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

    const reloadSessions = React.useCallback(() => setRefreshCount((count) => count + 1), []);

    React.useEffect(() => {
      const controller = new AbortController();
      setSessionError('');
      setLoadingSessions(true);
      void apiPost<{ sessions: RemoteSessionItem[] }>(
        ctx,
        '/api/dsh-knot/sessions',
        { agentId: agent.id, revision: agent.revision },
        20_000,
        controller.signal,
      )
        .then(({ sessions: items }) => {
          if (!controller.signal.aborted) setSessions(items);
        })
        .catch((error: unknown) => {
          if (!controller.signal.aborted) setSessionError(errorMessage(error));
        })
        .finally(() => {
          if (!controller.signal.aborted) setLoadingSessions(false);
        });
      return () => controller.abort();
    }, [agent.id, agent.revision, refreshCount]);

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
      const key = item.kind === 'paseo' ? formatDirectEndpoint(item) : item.id;
      const group = machines.get(key) ?? [];
      group.push(item);
      machines.set(key, group);
    }
    const rows: unknown[] = [];
    let historyIndex = 0;
    for (const [endpoint, group] of machines) {
      const first = group[0]!;
      if (first.kind === 'paseo')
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
    const notice = attention.find((job) => job.pendingApproval) ?? unread[0];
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
            job.pendingApproval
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
                      onClick: reloadSessions,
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

function renderApprovalQuestions(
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

function makeChatThread(React: ReactModule, ctx: ClientContext, primitives: ChatPrimitives) {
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
  const views = new Map<string, { draft: string; top?: number; lastUpdate?: number }>();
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
    const [history, setHistory] = React.useState<TranscriptMessage[] | null>(null);
    const [historyJob, setHistoryJob] = React.useState<{ id: string; settled: boolean } | undefined>(undefined);
    const [historyAttempts, setHistoryAttempts] = React.useState(0);
    const [turns, setTurns] = React.useState<JobSummary[]>([]);
    const [dismissedQueuedIds, setDismissedQueuedIds] = React.useState<string[]>([]);
    const belongsToSession = (job: JobSummary) =>
      Boolean(sessionId && job.sessionId === sessionId && job.agentId === agent.id);
    const [initialJob] = React.useState(() =>
      jobs.find((job) => belongsToSession(job) && isRunning(job) && !isQueuedJob(job)),
    );
    const [observedJob, setObservedJob] = React.useState(initialJob);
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
    const canReadHistory = Boolean(agent.supportsSessionMessages && session);
    const isAvailableAndRunning = (job?: JobSummary) =>
      Boolean(job && !unavailableJobIds.includes(job.id) && isRunning(job));
    const isExecuting = (job?: JobSummary) => isAvailableAndRunning(job) && !isQueuedJob(job);
    const completedQueuedJob = jobs.find((job) => belongsToSession(job) && job.wasQueued && job.status === 'completed');
    const historyTarget =
      completedQueuedJob && (!observedJob || compareJobOrder(completedQueuedJob, observedJob) >= 0)
        ? completedQueuedJob
        : observedJob;
    const historyJobRunning = isExecuting(historyTarget);

    React.useEffect(() => {
      alive.current = true;
      return () => {
        alive.current = false;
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
      void apiPost<{ messages: TranscriptMessage[] }>(
        ctx,
        '/api/dsh-knot/session-messages',
        { agentId: agent.id, revision: agent.revision, sessionId: session },
        15_000,
        controller.signal,
      )
        .then(({ messages }) => {
          if (controller.signal.aborted) return;
          setHistoryJob(jobId ? { id: jobId, settled: !historyJobRunning } : undefined);
          setHistory(messages);
        })
        .catch((error: unknown) => {
          if (!controller.signal.aborted) setHistoryError(errorMessage(error));
        });
      return () => controller.abort();
    }, [agent.id, agent.revision, canReadHistory, historyAttempts, historyJobRunning, historyTarget?.id, session]);

    const ownRunning = turns.find(isExecuting);
    const listedRunning = jobs.find(
      (job) =>
        belongsToSession(job) &&
        isExecuting(job) &&
        !turns.some(({ id }) => id === job.id) &&
        (job.id !== observedJob?.id || isExecuting(observedJob)),
    );
    const activeJob = ownRunning ?? (isExecuting(observedJob) ? observedJob : listedRunning);
    const activeId = activeJob?.id;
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
    const historyPending = canReadHistory && !history && !historyError;
    const canQueue = Boolean(activeJob && sessionId && !activeJob.remoteStop);
    const composerBlocked = Boolean(historyPending || (activeJob && !canQueue));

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
      const poll = async () => {
        let delay = 400;
        try {
          const job = await apiPost<JobSummary>(
            ctx,
            '/api/dsh-knot/job',
            { agentId: agent.id, revision: agent.revision, jobId: progressId },
            8_000,
            controller.signal,
          );
          if (controller.signal.aborted) return;
          setJobError('');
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
    const jumpToLatest = () => {
      followTail.current = true;
      restoreTop.current = undefined;
      view.current.top = undefined;
      view.current.lastUpdate = latestUpdate;
      setNewMessages(false);
      if (log.current) log.current.scrollTop = log.current.scrollHeight;
    };
    React.useEffect(() => {
      const el = log.current;
      if (!el || historyPending) return;
      if (followTail.current) jumpToLatest();
      else {
        if (restoreTop.current !== undefined) {
          el.scrollTop = restoreTop.current;
          restoreTop.current = undefined;
        }
        if (latestUpdate > (view.current.lastUpdate ?? latestUpdate)) setNewMessages(true);
      }
    }, [history, historyPending, latestUpdate, sending, sendFailure]);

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
      if (!historyJob || !history?.length) return undefined;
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
        if (msg.text.trim()) persistedSegments.push({ kind: 'text', text: msg.text });
        for (const tool of msg.tools ?? []) persistedSegments.push({ kind: 'tool', tool });
      }
      const mergedSegments = mergeTurnSegments(liveSegments, persistedSegments);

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
      const hasAssistantContent = Boolean(contentParts.length > 0 || active || approval || terminalNotice || released);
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
            if (historyPending) return;
            followTail.current = currentTarget.scrollHeight - currentTarget.scrollTop - currentTarget.clientHeight < 12;
            view.current.top = followTail.current ? undefined : currentTarget.scrollTop;
            if (followTail.current) {
              setNewMessages(false);
              view.current.lastUpdate = latestUpdate;
            }
          },
        },
        h(
          'div',
          { className: 'dk-chat-messages' },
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
                    disabled: Boolean(activeId || turns.length || sending),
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

function makeDashboard(React: ReactModule, ctx: ClientContext, primitives: ChatPrimitives, activity: ActivityFeed) {
  const h = React.createElement;
  const icons = makeIcons(React);
  const Chat = makeRemoteChat(React, ctx, primitives);

  const sessions = new Map<string, string>();
  let lastRevision = '';
  try {
    const saved = JSON.parse(sessionStorage.getItem('dsh-knot:last') ?? 'null');
    if (typeof saved?.revision === 'string' && typeof saved.session === 'string') {
      lastRevision = saved.revision;
      sessions.set(lastRevision, saved.session);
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
    const [saving, setSaving] = React.useState(false);
    const [formError, setFormError] = React.useState('');
    const closeForm = () => {
      if (!saving) {
        catalogRequest.current?.abort();
        setCatalog(null);
        setForm(null);
        setFormError('');
      }
    };
    const [visibleCatalog, setCatalog] = React.useState<{
      providers?: Array<{ id: string; label: string }>;
      error?: string;
    } | null>(null);
    const catalogRequest = React.useRef<AbortController | null>(null);
    const [confirmDeleteId, setConfirmDeleteId] = React.useState<string | null>(null);
    const formAddress = (form?.transport === 'direct' ? form.endpoint : form?.host)?.trim();
    const privateRoute = form && ['tailscale', 'headscale', 'wireguard'].includes(form.network);
    const remote =
      form && !form.source && form.transport === 'direct' && formAddress && !isLoopbackEndpoint(formAddress);
    const insecure = remote && !/^(?:https|wss):\/\//i.test(formAddress);
    const showEncryptedOverlay = insecure && privateRoute;
    const loading = Boolean(visibleCatalog && !visibleCatalog.providers && !visibleCatalog.error);
    const toastTimer = React.useRef<ReturnType<typeof setTimeout> | null>(null);
    const stateRequest = React.useRef(0);
    const hasRunningRef = React.useRef(false);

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
        const next = await apiPost<KnotState>(ctx, '/api/dsh-knot/state', {}, 15_000);
        if (current !== stateRequest.current) return;
        activity.update(
          next.jobs.map(({ id, status, pendingApproval, remoteStop }) => ({
            id,
            status,
            approval: Boolean(pendingApproval),
            remoteStop,
          })),
        );
        for (const job of next.jobs) {
          if (job.agentId === visible.current.agentId && job.sessionId === visible.current.session)
            activity.unread.delete(job.id);
        }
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
          hasRunningRef.current ? 1500 : 5000,
        );
      };
      schedule();
      return () => {
        cancelled = true;
        stateRequest.current++;
        if (timer) clearTimeout(timer);
      };
    }, [refreshState]);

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

    const toggleShare = async (sessionId: string, allow: boolean) => {
      try {
        await apiPost(ctx, '/api/dsh-knot/mcp-share', { sessionId, allow });
        await refreshState();
      } catch (err) {
        showToast(err instanceof Error ? err.message : String(err));
      }
    };

    const openAddForm = (source?: AgentSummary) => {
      setFormError('');
      catalogRequest.current?.abort();
      setCatalog(null);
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
        host: '',
        port: '',
        encryptedOverlay: false,
        token: '',
        model: '',
        dshCwd: source?.dshCwd ?? '',
        paseoProvider: '',
      });
    };

    const openEditForm = (agent: AgentSummary) => {
      setFormError('');
      catalogRequest.current?.abort();
      setCatalog(null);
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
        hasToken: Boolean(agent.hasToken),
        clearToken: false,
        id: agent.id,
        kind: agent.kind,
        transport,
        endpoint: transport === 'direct' && agent.host ? formatDirectEndpoint(agent) : '',
        host: agent.host ?? '127.0.0.1',
        port: agent.port ? String(agent.port) : '',
        encryptedOverlay: agent.encryptedOverlay === true,
        token: '',
        model: agent.model ?? '',
        dshCwd: agent.dshCwd ?? '',
        paseoProvider: agent.paseoProvider ?? '',
      });
    };

    const loadPaseoProviders = async () => {
      if (form?.kind !== 'paseo') return;
      setFormError('');
      catalogRequest.current?.abort();
      const request = new AbortController();
      catalogRequest.current = request;
      setCatalog({});
      try {
        const { providers } = await apiPost<{ providers: Array<{ id: string; label: string }> }>(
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
            const selected =
              !cur.editing && !cur.paseoProvider && providers.length === 1
                ? providers[0]!.id
                : providers.some((p) => p.id === cur.paseoProvider)
                  ? cur.paseoProvider
                  : '';
            return { ...cur, paseoProvider: selected };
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
            create: !form.editing,
            network: form.network,
            ...connectionFields(form),
            kind: form.kind,
            model: form.kind === 'dsh' ? form.model : undefined,
            dshCwd: form.kind === 'paseo' ? form.dshCwd : undefined,
            paseoProvider: form.kind === 'paseo' ? form.paseoProvider : undefined,
          },
          35_000,
        );
        stateRequest.current++;
        setState((prev) =>
          prev ? { ...prev, agents, jobs: prev.jobs.filter((job) => job.agentId !== savedId) } : prev,
        );
        setCatalog(null);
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

    const removeAgent = async (id: string) => {
      if (confirmDeleteId !== id) {
        setConfirmDeleteId(id);
        return;
      }
      setConfirmDeleteId(null);
      try {
        const { agents } = await apiPost<{ agents: AgentSummary[] }>(ctx, '/api/dsh-knot/agent-delete', { id });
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

    const copyYaml = () => {
      const host = state?.mcp.address?.host ?? '127.0.0.1';
      const port = state?.mcp.address?.port ?? 19400;
      const yaml = `mcp_servers:\n  dsh:\n    url: http://${host}:${port}/mcp\n    headers:\n      Authorization: Bearer \${env:DSH_KNOT_TOKEN}\n    trust: untrusted`;
      void navigator.clipboard?.writeText(yaml);
      showToast(t('copiedYaml'));
    };

    const agents = state?.agents ?? [];
    const jobs = state?.jobs ?? [];
    const verifiedCount = agents.filter((a) => a.connection?.status === 'connected').length;
    const pendingApprovals = jobs.filter((j) => j.pendingApproval && j.status === 'running');
    const runningJobs = jobs.filter(isRunning);
    const sharedCount = state?.mcp.allowSessions.length ?? 0;

    const alerts = jobs
      .filter(
        (job) =>
          activity.unread.has(job.id) ||
          (job.status === 'running' && job.pendingApproval) ||
          (job.sessionId && isRunning(job)),
      )
      .sort((a, b) => Number(Boolean(b.pendingApproval)) - Number(Boolean(a.pendingApproval)));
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
      sessions.set(agent.revision, job.sessionId);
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
        alerts.find((job) => job.pendingApproval || activity.unread.has(job.id));
      if (notification) openJob(notification);
      else setChatAgentId((agents.find((agent) => agent.revision === lastRevision) ?? agents[0]!).id);
    }, [state]);
    const chatAgent = agents.find((agent) => agent.id === chatAgentId);
    const remember = (session: string) => {
      if (!chatAgent) return;
      const revision = chatAgent.revision;
      lastRevision = revision;
      visible.current = { agentId: chatAgent.id, session };
      for (const job of alerts)
        if (job.agentId === chatAgent.id && job.sessionId === session) activity.unread.delete(job.id);
      sessions.set(revision, session);
      for (const key of sessions.keys()) if (!agents.some((item) => item.revision === key)) sessions.delete(key);
      try {
        sessionStorage.setItem('dsh-knot:last', JSON.stringify({ revision, session }));
      } catch {
        // The in-memory selection remains available when storage is disabled.
      }
    };
    if (!state && !error) return null;
    if (chatAgentId === null && !error && agents.length) return null;
    const dialog = form ? connectionDialog(form) : null;
    function connectionDialog(form: AgentFormState) {
      const paseo = form.kind === 'paseo';
      const saved = agents.filter((a) => a.kind === 'paseo');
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
      const placeholder = paseo ? `${tunnel ? 'ws' : 'wss'}://${host}/ws` : `https://${host.split(':')[0]}`;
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
        insecure && !privateRoute
          ? 'needTls'
          : showEncryptedOverlay && !form.encryptedOverlay
            ? 'needOverlay'
            : showEncryptedOverlay &&
                form.hasToken &&
                !form.clearToken &&
                !form.token.trim() &&
                !agents.some((a) => a.id === form.id && a.encryptedOverlay && formatDirectEndpoint(a) === form.endpoint)
              ? 'renewPassword'
              : requiresPassword
                ? 'needPassword'
                : paseo && !form.dshCwd.trim()
                  ? 'needDirectory'
                  : '';
      const find = paseo && !form.paseoProvider && !visibleCatalog?.providers?.length;
      const patch = (changes: Partial<AgentFormState>) => {
        setFormError('');
        if (changes.paseoProvider === '' || changes.encryptedOverlay !== undefined) setCatalog(null);
        setForm({ ...form, ...changes });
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
      const providerOptions: Array<[string, string]> = visibleCatalog?.providers?.map((p) => [p.id, p.label]) ?? [];
      if (form.paseoProvider && !providerOptions.some(([id]) => id === form.paseoProvider))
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
                  h(
                    'div',
                    { className: 'dk-field-row' },
                    select(
                      'fieldTransport',
                      form.network,
                      networks.map((n) => [n, t(n)]),
                      (value) => {
                        const network = value as Network;
                        patch({
                          ...reset,
                          network,
                          transport: network === 'local' ? 'local' : 'direct',
                          endpoint: '',
                          host: '127.0.0.1',
                          port: '',
                          id: form.editing || form.manualId ? form.id : network === 'local' ? `${form.kind}-local` : '',
                        });
                      },
                    ),
                    select(
                      'service',
                      form.kind,
                      [
                        ['paseo', 'Paseo'],
                        ['dsh', 'Remote DSH'],
                      ],
                      (value) =>
                        patch({
                          ...reset,
                          kind: value as AgentFormState['kind'],
                          manualKind: true,
                          model: '',
                          port: '',
                          id: local && !form.manualId && !form.editing ? `${value}-local` : form.id,
                        }),
                    ),
                  ),
                  h('div', { className: 'dk-hint' }, t(`${form.network}Hint`)),
                  local
                    ? h(
                        'div',
                        { className: 'dk-field-row' },
                        field('fieldHost', { value: form.host, disabled: true }, () => {}),
                        field(
                          'fieldPort',
                          { type: 'number', placeholder: defaultPortForKind(form.kind), value: form.port },
                          (port) => patch({ ...reset, port }),
                        ),
                      )
                    : field('fieldEndpoint', { value: form.endpoint, placeholder }, (endpoint) => {
                        setFormError('');
                        setCatalog(null);
                        setForm((cur) => (cur ? withEndpoint(cur, endpoint) : null));
                      }),
                  !paseo ? h('div', { className: 'dk-muted' }, t('addressHint')) : null,
                  showEncryptedOverlay
                    ? checkbox('fieldEncryptedOverlay', form.encryptedOverlay, (encryptedOverlay) =>
                        patch({ encryptedOverlay }),
                      )
                    : null,
                  field(
                    paseo ? 'fieldPaseoPassword' : 'fieldToken',
                    {
                      type: 'password',
                      autoComplete: 'new-password',
                      disabled: form.clearToken,
                      placeholder: form.editing && form.hasToken ? t('fieldTokenKeep') : '••••••••',
                      value: form.token,
                    },
                    (token) => patch({ token, paseoProvider: '' }),
                  ),
                  form.editing && form.hasToken
                    ? checkbox('fieldClearToken', form.clearToken, (clearToken) =>
                        patch({ clearToken, token: '', paseoProvider: '' }),
                      )
                    : null,
                ),
            paseo
              ? field('fieldPaseoCwd', { value: form.dshCwd, placeholder: '/home/user/project' }, (dshCwd) =>
                  patch({ dshCwd, paseoProvider: '' }),
                )
              : field('fieldModel', { value: form.model }, (model) => patch({ model })),
            providerOptions.length
              ? select(
                  'fieldPaseoProvider',
                  form.paseoProvider,
                  [['', t('choosePaseoProvider')], ...providerOptions],
                  (paseoProvider) => {
                    setFormError('');
                    setForm({ ...form, paseoProvider });
                  },
                )
              : null,
            !paseo || form.paseoProvider || form.editing
              ? field(
                  'fieldId',
                  { value: suggestedId(form), disabled: form.editing, placeholder: 'hermes-gpu' },
                  (id) => patch({ id, manualId: true }),
                )
              : null,
          ),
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
                    : problem
                      ? t(problem)
                      : '',
              ),
          h(
            'div',
            { className: 'dk-modal-foot' },
            h('button', { className: 'dk-btn', disabled: saving, onClick: closeForm }, t('cancelBtn')),
            !find && paseo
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
                  (!form.source && !local && !form.endpoint.trim()) ||
                  (!find && (!suggestedId(form).trim() || (paseo && !form.paseoProvider))),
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
        initialSession: sessions.get(chatAgent.revision) ?? '',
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
        onAdd: () => openAddForm(chatAgent.kind === 'paseo' ? chatAgent : undefined),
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
        // Connected Remote Agents — Tailscale/Linear grouped list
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
                  const isDeleteArmed = confirmDeleteId === agent.id;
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
                            onClick: () => void removeAgent(agent.id),
                            onBlur: () => setConfirmDeleteId((cur) => (cur === agent.id ? null : cur)),
                          },
                          icons.trash(13),
                          isDeleteArmed ? t('confirmDeleteAgent') : null,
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
                state.mcp.localSessions.length === 0
                  ? h('div', { className: 'dk-empty', style: { padding: '24px' } }, t('noLocalSessions'))
                  : state.mcp.localSessions.map((item) =>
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
                          h('div', { className: 'dk-muted dk-mono', style: { fontSize: '11.5px' } }, item.sessionId),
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
              ),
            ),
        dialog,
      ),
    );
  };
}

function makeIcon(React: ReactModule, ctx: ClientContext, activity: ActivityFeed, t: Translate) {
  return function KnotIcon(props: Record<string, unknown>) {
    const [badge, setBadge] = React.useState('');
    const [count, setCount] = React.useState(0);
    const [popup, setPopup] = React.useState<Activity | null>(null);
    React.useEffect(() => {
      if (props.active) {
        setBadge('');
        setCount(0);
        setPopup(null);
        return;
      }
      const controller = new AbortController();
      let timer: ReturnType<typeof setTimeout>;
      let hide: ReturnType<typeof setTimeout>;
      const poll = async () => {
        try {
          const items = await apiPost<Activity[]>(ctx, '/api/dsh-knot/activity', {}, 10_000, controller.signal);
          if (controller.signal.aborted) return;
          const previous = new Set(activity.unread);
          setBadge(activity.update(items));
          setCount(activity.unread.size);
          const newest = items.find((item) => activity.unread.has(item.id) && !previous.has(item.id));
          if (newest) {
            setPopup(newest);
            clearTimeout(hide);
            hide = setTimeout(() => setPopup(null), 4500);
          }
        } catch {
          // Sidebar notifications are best effort. The panel reports connection errors.
        }
        if (!controller.signal.aborted) timer = setTimeout(poll, 5000);
      };
      void poll();
      return () => {
        controller.abort();
        clearTimeout(timer);
        clearTimeout(hide);
      };
    }, [props.active]);
    const size = typeof props.size === 'number' ? props.size : 16;
    const color =
      badge === 'chatFailed' ? '#c92b35' : badge === 'review' ? '#ad5b00' : badge === 'done' ? '#12804a' : '#3167d5';
    const icon = React.createElement(
      'svg',
      {
        xmlns: 'http://www.w3.org/2000/svg',
        width: size,
        height: size,
        viewBox: '0 0 24 24',
        className: 'dk-sidebar-icon',
        'aria-hidden': true,
      },
      React.createElement('path', {
        d: KNOT_PATH,
        fill: 'none',
        stroke: 'currentColor',
        strokeWidth: '2.4',
        strokeLinecap: 'round',
      }),
      badge ? React.createElement('title', null, t(badge)) : null,
      badge && !count
        ? React.createElement('circle', {
            cx: 20,
            cy: 4,
            r: 4,
            fill: color,
            stroke: 'white',
            strokeWidth: 1.5,
          })
        : null,
    );
    return React.createElement(
      'span',
      { className: 'dk-host-icon' },
      icon,
      count
        ? React.createElement(
            'span',
            {
              className: 'dk-host-count',
              style: { backgroundColor: color },
              'aria-label': [t(badge), t('unread'), count].join(' '),
            },
            count > 9 ? '9+' : count,
          )
        : null,
      popup
        ? React.createElement(
            'span',
            { className: 'dk-host-popup', role: 'status', onClick: () => activity.select(popup.id) },
            t('title'),
            ' · ',
            t(popup.status === 'failed' ? 'chatFailed' : 'done'),
          )
        : null,
    );
  };
}

export const name = NS;
export const inject = ['slots'];

export function apply(ctx: ClientContext): void {
  const React = require('react') as ReactModule;
  const locale = getClientService<ClientLocale>(ctx, 'locale');
  const slots = getClientService<ClientSlots>(ctx, 'slots');
  ctx.effect?.(() => injectStyles(), 'dsh-knot: styles');
  ctx.effect?.(() => locale?.register?.(NS, DICTS), 'dsh-knot: locale');
  const t = locale?.bind?.(NS) ?? ((key: string) => DICTS['zh-CN']?.[key] ?? key);
  const primitives = require('@deepseek-ai/dsh-client-ui-primitives') as ChatPrimitives;
  const activity = makeActivity();
  const Dashboard = makeDashboard(React, ctx, primitives, activity);
  const Icon = makeIcon(React, ctx, activity, t);

  ctx.effect?.(
    () =>
      slots?.inject?.(
        'main',
        () =>
          slots?.register?.({ name: 'main', key: PANEL_ID, locale: NS }, () => React.createElement(Dashboard)) ??
          (() => {}),
      ),
    'dsh-knot: main panel',
  );
  ctx.effect?.(
    () =>
      slots?.inject?.(
        'sidebar.panellist',
        () =>
          slots?.register?.(
            { name: 'sidebar.panellist', id: PANEL_ID, order: 25, label: () => t('title'), locale: NS },
            (props) => React.createElement(Icon, props),
          ) ?? (() => {}),
      ),
    'dsh-knot: sidebar entry',
  );
}
