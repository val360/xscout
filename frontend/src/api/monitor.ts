import { useCallback, useEffect, useRef, useState } from 'react';

export type Post = {
  id: string;
  handle: string;
  createdAt: string;
  text: string;
  reason: string | null;
  url: string;
};

export type Feed = {
  accounts: { handle: string; errors: string[] }[];
  alerts: Post[];
  recaps: { day: string; summary: string; posts: Post[] }[];
  running: boolean;
  sources: string[];
  lastCheck: string | null;
  emailEnabled: boolean;
  emailFailed: boolean;
};

const preference = 'xscout.monitor.notifications';

function notificationsEnabled() {
  try {
    return 'Notification' in window && Notification.permission === 'granted' &&
      localStorage.getItem(preference) === 'on';
  } catch {
    return false;
  }
}

function notify(previous: Feed, next: Feed) {
  const seen = new Set(previous.alerts.map((post) => post.id));
  for (const post of next.alerts) {
    if (seen.has(post.id)) continue;
    const alert = new Notification(`@${post.handle} · ${post.reason}`, {
      body: post.text, tag: `xscout-${post.id}`,
    });
    alert.onclick = () => window.open(post.url, '_blank', 'noopener,noreferrer');
  }
  const recap = next.recaps[0];
  if (recap && recap.day !== previous.recaps[0]?.day) {
    const alert = new Notification('X Monitor · Daily recap', {
      body: recap.summary, tag: `xscout-${recap.day}`,
    });
    alert.onclick = () => {
      window.focus();
      window.location.hash = 'monitor';
    };
  }
}

async function request(path = '', init?: RequestInit) {
  const response = await fetch(`/api/monitor${path}`, init);
  if (!response.ok) {
    const body = await response.json().catch(() => ({}));
    throw new Error(body.error ?? 'Unable to reach X Monitor. Try refreshing the feed.');
  }
  return response;
}

export function changeAccount(handle: string, remove = false) {
  return remove
    ? request(`/accounts/${encodeURIComponent(handle)}`, { method: 'DELETE' })
    : request('/accounts', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ handle }),
      });
}

// Mounted above all views so a user who opts in still gets alerts on the canvas.
export function useMonitor(visible: boolean) {
  const [enabled, setEnabled] = useState(notificationsEnabled);
  const [notificationError, setNotificationError] = useState('');
  const [data, setData] = useState<Feed>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const previous = useRef<Feed | null>(null);
  const active = useRef<AbortController | null>(null);

  const refresh = useCallback(async () => {
    active.current?.abort();
    const controller = new AbortController();
    active.current = controller;
    setBusy(true);
    try {
      const response = await request('', { signal: controller.signal });
      const feed: Feed = await response.json();
      if (controller.signal.aborted) return;
      setData(feed);
      setError('');
      if (previous.current && enabled && notificationsEnabled()) {
        try {
          notify(previous.current, feed);
        } catch {
          setNotificationError('This browser cannot display desktop notifications.');
          setEnabled(false);
        }
      }
      previous.current = feed;
    } catch (err) {
      if (!controller.signal.aborted) setError((err as Error).message);
    } finally {
      if (!controller.signal.aborted) setBusy(false);
    }
  }, [enabled]);

  const polling = visible || enabled;
  useEffect(() => {
    if (!polling) return;
    void refresh();
    const timer = window.setInterval(refresh, 60_000);
    return () => {
      window.clearInterval(timer);
      active.current?.abort();
    };
  }, [polling, refresh]);

  async function toggleNotifications() {
    setNotificationError('');
    try {
      if (!enabled && await Notification.requestPermission() !== 'granted') {
        setNotificationError('Allow notifications in your browser settings first.');
        return;
      }
      localStorage.setItem(preference, enabled ? 'off' : 'on');
      setEnabled(!enabled);
    } catch {
      setNotificationError('This browser cannot enable notifications.');
    }
  }

  return { data, busy, error, refresh, enabled, notificationError, toggleNotifications };
}
