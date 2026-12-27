export const STYLE_ID = 'dsh-knot-client-styles';

export const CSS = `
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
}
`;

export function injectStyles(): () => void {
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
