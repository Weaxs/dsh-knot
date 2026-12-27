import type { AgentFormState } from './shared.js';
export function connectionFields(form: AgentFormState) {
  return {
    sourceId: form.source?.id,
    sourceRevision: form.source?.revision,
    transport: form.transport,
    endpoint: form.endpoint.trim(),
    encryptedOverlay: form.encryptedOverlay,
    token: form.token,
    clearToken: form.clearToken,
  };
}

export function withEndpoint(form: AgentFormState, input: string): AgentFormState {
  const next = {
    ...form,
    endpoint: input,
    model: '',
    paseoProvider: '',
    encryptedOverlay: false,
    token: '',
    clearToken: false,
  };
  if (!input.trim()) return next;
  try {
    const url = new URL(/^(https?|wss?):\/\//i.test(input.trim()) ? input.trim() : `http://${input.trim()}`);
    if (url.username || url.password || url.hash || url.search) return { ...next, endpoint: '' };
    if (!form.editing && !form.manualId) {
      next.id = isLoopbackEndpoint(url.hostname)
        ? [next.kind, url.port || '6767'].join('-')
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

export function isLoopbackEndpoint(address: string): boolean {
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
