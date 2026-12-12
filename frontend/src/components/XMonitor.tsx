import { useState } from 'react';
import { changeAccount, type Feed, type Post, type useMonitor } from '../api/monitor';
import { Bell, Plus, Radio, X } from 'lucide-react';
import { TopBar } from './TopBar';
import './XMonitor.css';

const dateTime = new Intl.DateTimeFormat('en-US', {
  timeZone: 'America/New_York', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit',
});
const dayLabel = new Intl.DateTimeFormat('en-US', {
  timeZone: 'America/New_York', weekday: 'long', month: 'short', day: 'numeric',
});

function PostRow({ post }: { post: Post }) {
  return (
    <a className="xm-post" href={post.url} target="_blank" rel="noopener noreferrer">
      <div className="xm-post__body">
        <div className="xm-post__meta">
          <strong>@{post.handle}</strong>
          {post.reason && <span className="xm-tag" data-type={post.reason}>{post.reason}</span>}
          <time dateTime={post.createdAt}>{dateTime.format(new Date(post.createdAt))} ET</time>
        </div>
        <p>{post.text}</p>
      </div>
      <svg viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.6" aria-label="Open on X">
        <path d="M5 15 15 5M5 5h10v10" />
      </svg>
    </a>
  );
}

function Inbox({ feed, active }: { feed: Feed; active: boolean }) {
  const [recaps, setRecaps] = useState(false);
  const empty = recaps ? !feed.recaps.length : !feed.alerts.length;
  return (
    <section className="xm-panel xm-inbox" aria-label="Monitor inbox">
      <div className="xm-tabs">
        <button aria-pressed={!recaps} onClick={() => setRecaps(false)}>
          Alerts <span className="chip">{feed.alerts.length}</span>
        </button>
        <button aria-pressed={recaps} onClick={() => setRecaps(true)}>Daily recaps</button>
      </div>
      {empty ? (
        <div className="xm-empty">
          <Bell />
          <h3>{recaps ? 'No recaps yet' : 'No alerts yet'}</h3>
          <p>{recaps
            ? 'At 9 PM ET, get a short summary and links to every post collected that day.'
            : !feed.accounts.length ? 'Add an account to start watching.'
            : !active ? 'Connect a source and start the monitor to receive alerts.'
            : 'Trade calls, watchlists, drops, alerts and deadlines will appear here.'}</p>
        </div>
      ) : recaps ? feed.recaps.map((recap) => (
        <article className="xm-recap" key={recap.day}>
          <h3>{dayLabel.format(new Date(`${recap.day}T12:00:00Z`))}</h3>
          <p>{recap.summary}</p>
          {recap.posts.length > 0 && (
            <details>
              <summary>View {recap.posts.length} {recap.posts.length === 1 ? 'post' : 'posts'}</summary>
              {recap.posts.map((post) => <PostRow key={post.id} post={post} />)}
            </details>
          )}
        </article>
      )) : feed.alerts.map((post) => <PostRow key={post.id} post={post} />)}
    </section>
  );
}

function Watchlist({ accounts, refresh }: { accounts: Feed['accounts']; refresh: () => Promise<void> }) {
  const [handle, setHandle] = useState('');
  const [pending, setPending] = useState(false);
  const [error, setError] = useState('');
  async function change(value: string, remove = false) {
    setPending(true);
    setError('');
    try {
      await changeAccount(value, remove);
      if (!remove) setHandle('');
      await refresh();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setPending(false);
    }
  }
  return (
    <section className="xm-panel xm-side">
      <h3>Watchlist <span className="chip">{accounts.length}</span></h3>
      <form onSubmit={(event) => { event.preventDefault(); void change(handle); }}>
        <input
          placeholder="@handle" aria-label="X handle" autoComplete="off" spellCheck={false}
          value={handle} onChange={(event) => setHandle(event.target.value)} disabled={pending}
        />
        <button className="button button--primary" disabled={pending || !handle.trim()}>
          <Plus /> Add
        </button>
      </form>
      {error && <p role="alert">{error}</p>}
      {accounts.map((account) => (
        <div key={account.handle} className="xm-account">
          <span className="xm-avatar" aria-hidden="true">{account.handle[0].toUpperCase()}</span>
          <div>
            <strong>@{account.handle}</strong>
            {account.errors.map((item) => <p role="alert" key={item}>{item}</p>)}
          </div>
          <button
            className="icon-button icon-button--danger" disabled={pending}
            aria-label={`Remove @${account.handle}`} title="Remove from watchlist"
            onClick={() => void change(account.handle, true)}
          >
            <X />
          </button>
        </div>
      ))}
    </section>
  );
}

type Monitor = ReturnType<typeof useMonitor>;

function Settings({ feed, monitor }: { feed: Feed; monitor: Monitor }) {
  return (
    <section className="xm-panel xm-side">
      <h3>Monitoring</h3>
      <dl>
        <div><dt>Hourly checks</dt><dd>8 AM – 10 PM ET</dd></div>
        <div><dt>Daily recap</dt><dd>9 PM ET</dd></div>
        <div><dt>Public posts</dt><dd>{feed.sources.includes('public') ? 'Configured' : 'Not connected'}</dd></div>
        <div><dt>Subscriber feed</dt><dd>{feed.sources.includes('subscriber') ? 'Configured' : 'Not connected'}</dd></div>
        <div><dt>Email alerts</dt><dd>{feed.emailEnabled ? 'On' : 'Off'}</dd></div>
      </dl>
      {feed.emailEnabled && feed.emailFailed && <p role="alert">Last email failed. Check SMTP settings.</p>}
      {'Notification' in window && (
        <label>
          <input type="checkbox" checked={monitor.enabled} onChange={monitor.toggleNotifications} />
          Desktop alerts while xscout is open
        </label>
      )}
      {monitor.notificationError && <p role="alert">{monitor.notificationError}</p>}
      <p>Read-only. Adding an account doesn’t follow it on X or place trades.</p>
    </section>
  );
}

export function XMonitor({ monitor }: { monitor: Monitor }) {
  const { data, busy, error, refresh } = monitor;
  const active = !!(data?.running && data.sources.length && data.accounts.length);
  const issues = data?.accounts.some((account) => account.errors.length);
  return (
    <div className="app-shell">
      <TopBar variant="monitor" busy={busy} onRefreshAll={refresh} />
      <main className="xm" aria-label="X Monitor">
        <div className="xm-layout">
          <header className="xm-header">
            <div>
              <p className="section-label"><Radio /> Account activity</p>
              <h2>X Monitor</h2>
              <p>Actionable posts and daily recaps from your watchlist.</p>
            </div>
            {data && (
              <div className="xm-status">
                <strong data-live={active && !issues && !error}>
                  {error ? 'Feed unavailable' : !active ? 'Paused' : issues ? 'Check errors' : 'Monitoring'}
                </strong>
                {data.lastCheck && <span>Last scan: {dateTime.format(new Date(data.lastCheck))} ET</span>}
              </div>
            )}
          </header>
          {error && <div className="banner banner--error" role="alert">{error}</div>}
          {!data && busy && <p role="status">Loading monitor…</p>}
          {data && (
            <>
              {(!data.running || !data.sources.length) && (
                <div className="banner banner--warning">
                  {!data.running ? 'The monitor worker is offline. ' : 'No post sources configured. '}
                  Set <code>X_BEARER_TOKEN</code> for public posts or <code>X_SUBSCRIBER_FEED_URL</code> for
                  authorized subscriber alerts, then run <code>python -m xscout.monitor_worker</code> on the server.
                </div>
              )}
              <Inbox feed={data} active={active} />
              <aside>
                <Watchlist accounts={data.accounts} refresh={refresh} />
                <Settings feed={data} monitor={monitor} />
              </aside>
            </>
          )}
        </div>
      </main>
    </div>
  );
}
