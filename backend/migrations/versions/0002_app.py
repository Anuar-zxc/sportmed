"""Приложение на телефоне: коды входа и телефоны, решение на день, согласия, данные самим спортсменом."""
from alembic import op

revision = "0002"
down_revision = "0001"

UPGRADE = """
CREATE TABLE phones (
    id BIGINT GENERATED ALWAYS AS IDENTITY,
    athlete_id BIGINT,
    user_id BIGINT,
    code_hash BYTEA,
    code_expires_at TIMESTAMPTZ,
    key_hash BYTEA,
    device TEXT,
    connected_at TIMESTAMPTZ,
    last_seen_at TIMESTAMPTZ,
    CONSTRAINT phones_pkey PRIMARY KEY (id),
    CONSTRAINT phones_athlete_id_key UNIQUE (athlete_id),
    CONSTRAINT phones_user_id_key UNIQUE (user_id),
    CONSTRAINT phones_code_hash_key UNIQUE (code_hash),
    CONSTRAINT phones_key_hash_key UNIQUE (key_hash),
    CONSTRAINT phones_athlete_id_fkey FOREIGN KEY (athlete_id) REFERENCES athletes (id) ON DELETE CASCADE,
    CONSTRAINT phones_user_id_fkey FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE,
    CONSTRAINT phones_owner_check CHECK (num_nonnulls(athlete_id, user_id) = 1),
    CONSTRAINT phones_code_check CHECK (num_nulls(code_hash, code_expires_at) IN (0, 2)),
    CONSTRAINT phones_key_check CHECK (num_nulls(key_hash, device, connected_at, last_seen_at) IN (0, 4)),
    CONSTRAINT phones_device_check CHECK (length(device) BETWEEN 1 AND 60)
);

CREATE TABLE clearances (
    athlete_id BIGINT NOT NULL,
    day DATE NOT NULL,
    team_id BIGINT NOT NULL,
    status TEXT,
    comment BYTEA,
    decided_by TEXT NOT NULL,
    by_doctor BOOLEAN NOT NULL,
    decided_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    rev BIGINT NOT NULL,
    CONSTRAINT clearances_pkey PRIMARY KEY (athlete_id, day),
    CONSTRAINT clearances_team_id_athlete_id_fkey
        FOREIGN KEY (team_id, athlete_id) REFERENCES athletes (team_id, id) ON DELETE CASCADE,
    CONSTRAINT clearances_status_check CHECK (status IN ('ok', 'light', 'rest', 'doctor'))
);
CREATE INDEX clearances_team_id_rev_idx ON clearances (team_id, rev);
CREATE INDEX clearances_team_id_athlete_id_idx ON clearances (team_id, athlete_id);

ALTER TABLE consents
    ADD COLUMN by_athlete BOOLEAN NOT NULL DEFAULT false,
    ADD COLUMN version TEXT,
    ADD CONSTRAINT consents_version_check CHECK (length(version) <= 20),
    DROP CONSTRAINT consents_kind_check,
    ADD CONSTRAINT consents_kind_check CHECK (kind IN ('health', 'coach', 'research', 'personal', 'adult'));
"""

DOWNGRADE = """
DELETE FROM consents WHERE kind IN ('personal', 'adult');
ALTER TABLE consents
    DROP COLUMN by_athlete,
    DROP COLUMN version,
    DROP CONSTRAINT consents_kind_check,
    ADD CONSTRAINT consents_kind_check CHECK (kind IN ('health', 'coach', 'research'));
DROP TABLE clearances, phones;
"""


def upgrade() -> None:
    op.execute(UPGRADE)


def downgrade() -> None:
    op.execute(DOWNGRADE)
