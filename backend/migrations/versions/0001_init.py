"""Команды, сотрудники, данные спортсменов, журнал аудита."""
from alembic import op

revision = "0001"
down_revision = None

UPGRADE = """
CREATE TABLE teams (
    id BIGINT GENERATED ALWAYS AS IDENTITY,
    public_id TEXT NOT NULL,
    name TEXT NOT NULL,
    sport TEXT NOT NULL DEFAULT '',
    link_id TEXT NOT NULL,
    link_key BYTEA NOT NULL,
    link_key_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    rev BIGINT NOT NULL DEFAULT 0,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    CONSTRAINT teams_pkey PRIMARY KEY (id),
    CONSTRAINT teams_public_id_key UNIQUE (public_id),
    CONSTRAINT teams_link_id_key UNIQUE (link_id),
    CONSTRAINT teams_public_id_check CHECK (public_id ~ '^[A-Za-z0-9_-]{8,40}$'),
    CONSTRAINT teams_name_check CHECK (length(name) BETWEEN 1 AND 60),
    CONSTRAINT teams_sport_check CHECK (length(sport) <= 40),
    CONSTRAINT teams_link_id_check CHECK (link_id ~ '^[A-Za-z0-9_-]{4,40}$')
);

CREATE TABLE users (
    id BIGINT GENERATED ALWAYS AS IDENTITY,
    email TEXT NOT NULL,
    name TEXT NOT NULL,
    password_hash TEXT,
    password_set_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    CONSTRAINT users_pkey PRIMARY KEY (id),
    CONSTRAINT users_email_check CHECK (length(email) BETWEEN 3 AND 254),
    CONSTRAINT users_name_check CHECK (length(name) BETWEEN 1 AND 60)
);
CREATE UNIQUE INDEX users_email_key ON users (lower(email));

CREATE TABLE memberships (
    team_id BIGINT NOT NULL,
    user_id BIGINT NOT NULL,
    roles TEXT[] NOT NULL,
    active BOOLEAN NOT NULL DEFAULT true,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    CONSTRAINT memberships_pkey PRIMARY KEY (team_id, user_id),
    CONSTRAINT memberships_team_id_fkey FOREIGN KEY (team_id) REFERENCES teams (id) ON DELETE CASCADE,
    CONSTRAINT memberships_user_id_fkey FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE,
    CONSTRAINT memberships_roles_check
        CHECK (cardinality(roles) >= 1 AND roles <@ ARRAY['doctor', 'coach', 'psych', 'admin']::text[])
);
CREATE INDEX memberships_user_id_idx ON memberships (user_id);

CREATE TABLE sessions (
    id BIGINT GENERATED ALWAYS AS IDENTITY,
    token_hash BYTEA NOT NULL,
    user_id BIGINT NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    last_seen_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    expires_at TIMESTAMPTZ NOT NULL,
    CONSTRAINT sessions_pkey PRIMARY KEY (id),
    CONSTRAINT sessions_token_hash_key UNIQUE (token_hash),
    CONSTRAINT sessions_user_id_fkey FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE
);
CREATE INDEX sessions_user_id_idx ON sessions (user_id);
CREATE INDEX sessions_expires_at_idx ON sessions (expires_at);

CREATE TABLE password_links (
    id BIGINT GENERATED ALWAYS AS IDENTITY,
    token_hash BYTEA NOT NULL,
    user_id BIGINT NOT NULL,
    purpose TEXT NOT NULL,
    created_by BIGINT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    expires_at TIMESTAMPTZ NOT NULL,
    CONSTRAINT password_links_pkey PRIMARY KEY (id),
    CONSTRAINT password_links_token_hash_key UNIQUE (token_hash),
    CONSTRAINT password_links_user_id_fkey FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE,
    CONSTRAINT password_links_created_by_fkey FOREIGN KEY (created_by) REFERENCES users (id) ON DELETE SET NULL,
    CONSTRAINT password_links_purpose_check CHECK (purpose IN ('invite', 'reset'))
);
CREATE INDEX password_links_user_id_idx ON password_links (user_id);
CREATE INDEX password_links_created_by_idx ON password_links (created_by);

CREATE TABLE login_failures (
    id BIGINT GENERATED ALWAYS AS IDENTITY,
    email_key BYTEA NOT NULL,
    ip INET NOT NULL,
    at TIMESTAMPTZ NOT NULL DEFAULT now(),
    CONSTRAINT login_failures_pkey PRIMARY KEY (id)
);
CREATE INDEX login_failures_email_key_at_idx ON login_failures (email_key, at);
CREATE INDEX login_failures_ip_at_idx ON login_failures (ip, at);

CREATE TABLE athletes (
    id BIGINT GENERATED ALWAYS AS IDENTITY,
    team_id BIGINT NOT NULL,
    public_id TEXT NOT NULL,
    profile BYTEA NOT NULL,
    rev BIGINT NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    CONSTRAINT athletes_pkey PRIMARY KEY (id),
    CONSTRAINT athletes_team_id_public_id_key UNIQUE (team_id, public_id),
    CONSTRAINT athletes_team_id_id_key UNIQUE (team_id, id),
    CONSTRAINT athletes_team_id_fkey FOREIGN KEY (team_id) REFERENCES teams (id) ON DELETE CASCADE,
    CONSTRAINT athletes_public_id_check CHECK (public_id ~ '^[A-Za-z0-9_-]{1,40}$')
);

CREATE TABLE day_records (
    athlete_id BIGINT NOT NULL,
    day DATE NOT NULL,
    team_id BIGINT NOT NULL,
    payload BYTEA,
    rev BIGINT NOT NULL,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    CONSTRAINT day_records_pkey PRIMARY KEY (athlete_id, day),
    CONSTRAINT day_records_team_id_athlete_id_fkey
        FOREIGN KEY (team_id, athlete_id) REFERENCES athletes (team_id, id) ON DELETE CASCADE,
    CONSTRAINT day_records_day_check CHECK (day >= DATE '2000-01-01')
);
CREATE INDEX day_records_team_id_rev_idx ON day_records (team_id, rev);
CREATE INDEX day_records_team_id_athlete_id_idx ON day_records (team_id, athlete_id);

CREATE TABLE consents (
    athlete_id BIGINT NOT NULL,
    kind TEXT NOT NULL,
    given BOOLEAN NOT NULL,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    CONSTRAINT consents_pkey PRIMARY KEY (athlete_id, kind),
    CONSTRAINT consents_athlete_id_fkey FOREIGN KEY (athlete_id) REFERENCES athletes (id) ON DELETE CASCADE,
    CONSTRAINT consents_kind_check CHECK (kind IN ('health', 'coach', 'research'))
);

CREATE TABLE decisions (
    id BIGINT GENERATED ALWAYS AS IDENTITY,
    team_id BIGINT NOT NULL,
    athlete_id BIGINT,
    rule TEXT NOT NULL,
    status TEXT NOT NULL,
    decided_by TEXT NOT NULL,
    decided_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    CONSTRAINT decisions_pkey PRIMARY KEY (id),
    CONSTRAINT decisions_team_id_athlete_id_rule_key UNIQUE NULLS NOT DISTINCT (team_id, athlete_id, rule),
    CONSTRAINT decisions_team_id_fkey FOREIGN KEY (team_id) REFERENCES teams (id) ON DELETE CASCADE,
    CONSTRAINT decisions_team_id_athlete_id_fkey
        FOREIGN KEY (team_id, athlete_id) REFERENCES athletes (team_id, id) ON DELETE CASCADE,
    CONSTRAINT decisions_rule_check
        CHECK (rule IN ('load', 'model', 'low', 'sleep', 'self', 'hrv', 'crp', 'vitd', 'team-food')),
    CONSTRAINT decisions_status_check CHECK (status IN ('accepted', 'declined')),
    CONSTRAINT decisions_target_check CHECK ((rule = 'team-food') = (athlete_id IS NULL))
);

CREATE TABLE audit_events (
    id BIGINT GENERATED ALWAYS AS IDENTITY,
    team_id BIGINT NOT NULL,
    at TIMESTAMPTZ NOT NULL DEFAULT now(),
    kind TEXT NOT NULL,
    code TEXT NOT NULL,
    actor_id BIGINT,
    actor_name TEXT NOT NULL,
    actor_role TEXT NOT NULL,
    athlete_id BIGINT,
    meta JSONB NOT NULL DEFAULT '{}'::jsonb,
    CONSTRAINT audit_events_pkey PRIMARY KEY (id),
    CONSTRAINT audit_events_team_id_fkey FOREIGN KEY (team_id) REFERENCES teams (id) ON DELETE CASCADE,
    CONSTRAINT audit_events_actor_id_fkey FOREIGN KEY (actor_id) REFERENCES users (id) ON DELETE SET NULL,
    CONSTRAINT audit_events_athlete_id_fkey FOREIGN KEY (athlete_id) REFERENCES athletes (id) ON DELETE SET NULL,
    CONSTRAINT audit_events_kind_check CHECK (kind IN
        ('role', 'staff', 'consent', 'access', 'decision', 'checkin', 'athlete', 'data', 'report', 'system')),
    CONSTRAINT audit_events_meta_check CHECK (jsonb_typeof(meta) = 'object')
);
CREATE INDEX audit_events_team_id_id_idx ON audit_events (team_id, id);
CREATE INDEX audit_events_athlete_id_at_idx ON audit_events (athlete_id, at);
CREATE INDEX audit_events_actor_id_idx ON audit_events (actor_id);

CREATE TABLE key_check (
    id SMALLINT NOT NULL,
    sealed BYTEA NOT NULL,
    CONSTRAINT key_check_pkey PRIMARY KEY (id),
    CONSTRAINT key_check_single_check CHECK (id = 1)
);
"""

TABLES = (
    "key_check", "audit_events", "decisions", "consents", "day_records", "athletes",
    "login_failures", "password_links", "sessions", "memberships", "users", "teams",
)


def upgrade() -> None:
    op.execute(UPGRADE)


def downgrade() -> None:
    op.execute("DROP TABLE " + ", ".join(TABLES))
