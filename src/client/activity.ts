import {
  apiPost,
  type ClientContext,
  isRunning,
  type JobSummary,
  KNOT_PATH,
  type ReactModule,
  type Translate,
} from './shared.js';
export type Activity = Pick<JobSummary, 'id' | 'status' | 'remoteStop'> & { approval: boolean };

export function makeActivity() {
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

export type ActivityFeed = ReturnType<typeof makeActivity>;

export function makeIcon(React: ReactModule, ctx: ClientContext, activity: ActivityFeed, t: Translate) {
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
