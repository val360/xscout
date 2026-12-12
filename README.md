# xscout (Stock Watchlist Web App)

xscout is a Flask + React stock watchlist application powered by `yfinance`.
It lets you arrange ticker lists on a React Flow canvas and displays:
- Ticker
- Current price
- Market cap
- Performance columns: **1D**, **5D**, **2W**, **1M**, **3M**, **6M**, **1Y**, **5Y**

Ticker lists are persisted in Postgres (one row per list). The canvas
layout — node positions, edges, viewport — is kept in `localStorage`.

The app fetches live market data from Yahoo Finance through the `yfinance` library.

A **Watts** dashboard (Canvas | Watts in the top bar, also at `/#watts`)
tracks the "what to watch" items from Michael Nicoletos's *Watts Into
Thoughts* note: electricity vs oil, grid connection queues, transformer
lead times, financing conditions, regions with surplus power, data-center
jurisdiction proxies, and intelligence per unit of energy. Live legs are
Yahoo Finance total-return proxies; physical constraints (queue TW, wait
times, token volumes) are dated research snapshots cited on each card.
Each panel can be saved as a ticker list and pinned on the canvas.

**X Monitor** (`/#monitor`) watches X accounts without following them, posting,
messaging, or placing trades. See [monitor setup](#x-monitor-setup) to turn on
collection and notifications.

## Requirements

- Python 3.10+
- Node.js 22+
- Postgres 13+ (Railway-managed in production, local Docker for dev)
- Internet access for Yahoo Finance requests

## Install

```bash
python3 -m venv .venv
.venv/bin/python -m pip install -r requirements.txt
cd frontend
npm install
```

## Database

The app reads `DATABASE_URL`. For local development, start the bundled Postgres via:

```bash
docker compose up -d postgres
export DATABASE_URL=postgresql://xscout:xscout@localhost:5432/xscout
```

Migrations run automatically the first time the app starts and are idempotent.
They are serialised across replicas with a Postgres advisory lock.

Existing browsers that have a canvas saved in `localStorage` are migrated
automatically on first load: each inline list is uploaded to the server,
then the local copy is reduced to layout-only.

## Run

```bash
# Optional: lists + persistence
docker compose up -d postgres
export DATABASE_URL=postgresql://xscout:xscout@localhost:5432/xscout

.venv/bin/python -m xscout
```

Start the Flask API locally (with `DATABASE_URL` exported):

```bash
.venv/bin/python -m xscout
```

In another terminal, start the React frontend dev server:

```bash
cd frontend
npm run dev
```

Then open the Vite URL printed in the terminal, usually <http://localhost:5173>.
Keep the Flask API running at the same time; frontend API requests are proxied to Flask.

If this is your first frontend run, install the frontend dependencies first:

```bash
cd frontend
npm install
```

## Production Build

Build the React app into Flask's static assets:

```bash
cd frontend
npm run build
```

Then run Flask or Gunicorn and open <http://localhost:5000>.

## Deploy With Gunicorn

```bash
.venv/bin/gunicorn --bind 0.0.0.0:${PORT:-8000} xscout.app:app
```

The included `Dockerfile` builds the React frontend and serves it from the same Flask/Gunicorn service. The `Procfile` binds to `$PORT` for platforms that detect web processes.

## X Monitor setup

The web app and monitor worker share `DATABASE_URL`. As with ticker lists,
everyone with app access can read the feed and change the watchlist. Restrict
access to trusted users before enabling paid API reads or private notifications.
The initial list is `@pennycheck`, `@RHouseResearch`, and `@BenKizemchuk`.
Add or remove up to 25 watched handles in X Monitor. Removing an account stops
future checks but preserves its historical alerts.

1. Set at least one source on the **worker** using your hosting provider's secret
   settings. For public posts, set `X_BEARER_TOKEN` to a read-only X API app
   bearer token with access to user lookup and user timelines. X API usage may
   incur charges. This is independent of any Grok subscription or saved bot.
2. Run `.venv/bin/python -m xscout.monitor_worker` alongside Flask. For Railway
   or Docker, use a second service from the same image with start command
   `python -m xscout.monitor_worker` and the same Postgres database. The
   `Procfile` also defines a `worker` process. One always-on worker is enough.
3. Open X Monitor. The screen shows worker and source status. **Refresh feed**
   only reloads Postgres; it doesn't spend X API credits. The inbox updates
   every minute while open. Desktop alerts are opt-in on supported browsers
   over HTTPS or localhost and work across tabs in the app while it is open.
4. Optional email delivery when the browser is closed: set `MONITOR_EMAIL_TO`,
   `MONITOR_EMAIL_FROM`, `MONITOR_SMTP_HOST`, `MONITOR_SMTP_PORT` (implicit
   TLS, default 465), and, if needed, `MONITOR_SMTP_USER` and
   `MONITOR_SMTP_PASSWORD` on the worker. Each scan sends at most one email,
   only if there are alerts or a recap. Delivery is best effort; failures are
   flagged in the UI and do not erase inbox items.

The worker checks each hour from **8 AM through 10 PM America/New_York**,
including weekends and daylight saving changes. Starting mid-hour runs that
hour's check. The first scan covers the current Eastern day; future checks
catch up from the last successful scan per account and source (up to seven
days), including overnight posts. A database lock and unique post IDs prevent
duplicate alerts. The inbox shows the newest 200 alerts and seven recaps.

Public alerts use keyword and ticker rules for trade calls, watchlists,
drops, alerts, and deadlines, not a Grok model. They can miss signals or
flag ordinary discussion. The **9 PM ET** recap groups posts by author with
one highlight each and expandable links to all posts collected that day as
of the scan, including non-alerts. A missed recap can run at the 10 PM check.

### Subscriber-only source

X's public timeline API doesn't provide a reliable subscriber-only flag.
Follower-only visibility is **not** a paid subscription. To include gated
alerts, supply `X_SUBSCRIBER_FEED_URL` for an authorized HTTPS provider that
returns **only subscriber-only post metadata** for the requested account.
This adapter does not connect to Grok or grant access to restricted content.
Leave it unset for public-only monitoring.

The worker sends a GET with `handle` (no `@`), `start_time` (inclusive) and
`end_time` (exclusive) in UTC ISO 8601, plus `pagination_token` for subsequent
pages. Set `X_SUBSCRIBER_FEED_TOKEN` for a separate bearer token if required.
Return JSON such as:

```json
{"data":[{"id":"123456789","created_at":"2026-06-01T14:30:00Z"}],"meta":{"next_token":"optional-next-page"}}
```

Omit `next_token` on the last page. Return `{"data":[]}` for no posts and
a non-2xx status if the account cannot be checked. Every new ID triggers an
alert with a link to X; the adapter ignores gated text. Source failures appear
beside the affected handle and don't advance that source's checkpoint.

## Tests

The default test suite mocks the database and runs without Postgres:

```bash
.venv/bin/python -m unittest discover -s tests
cd frontend
npm run build
```

To exercise the integration tests against a real Postgres, bring up the
local container and point the suite at it:

```bash
docker compose up -d postgres
TEST_DATABASE_URL=postgresql://xscout:xscout@localhost:5432/xscout \
  .venv/bin/python -m unittest discover -s tests
```
