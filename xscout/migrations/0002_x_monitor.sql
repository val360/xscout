CREATE TABLE monitor_accounts (
    id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    handle text NOT NULL CHECK (handle ~ '^[A-Za-z0-9_]{1,15}$'),
    public_checked timestamptz,
    subscriber_checked timestamptz,
    errors text[] NOT NULL DEFAULT '{}'
);
CREATE UNIQUE INDEX monitor_handle ON monitor_accounts (lower(handle));
INSERT INTO monitor_accounts (handle) VALUES
    ('pennycheck'), ('RHouseResearch'), ('BenKizemchuk');

-- Historical alerts and recaps survive removing an account.
CREATE TABLE monitor_posts (
    post_id text PRIMARY KEY,
    handle text NOT NULL,
    posted_at timestamptz NOT NULL,
    excerpt text NOT NULL,
    reason text
);
CREATE INDEX monitor_post_time ON monitor_posts (posted_at DESC);

CREATE TABLE monitor_recaps (
    day date PRIMARY KEY,
    summary text NOT NULL,
    posts jsonb NOT NULL
);

CREATE TABLE monitor_state (
    singleton boolean PRIMARY KEY DEFAULT true CHECK (singleton),
    heartbeat timestamptz,
    last_slot timestamptz,
    sources text[] NOT NULL DEFAULT '{}',
    email_enabled boolean NOT NULL DEFAULT false,
    email_failed boolean NOT NULL DEFAULT false
);
INSERT INTO monitor_state DEFAULT VALUES;
