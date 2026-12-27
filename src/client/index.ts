import { makeActivity, makeIcon } from './activity.js';
import { makeDashboard } from './dashboard.js';
import { DICTS } from './locale.js';
import {
  type ChatPrimitives,
  type ClientContext,
  type ClientLocale,
  type ClientSlots,
  getClientService,
  type ReactModule,
} from './shared.js';
import { injectStyles } from './styles.js';

// DSH Web client entry for @weaxs/dsh-knot.
// Uses host-provided `react` (declared in peerDependencies) and DSH native `--dsw-*` tokens.
declare function require(id: string): unknown;

const NS = 'dsh-knot';
const PANEL_ID = 'dsh-knot';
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
