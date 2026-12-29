
\set ON_ERROR_STOP on

CREATE DATABASE onefold;

\connect onefold

CREATE TABLE activity (
    id BIGSERIAL PRIMARY KEY,
    author TEXT NOT NULL,
    content TEXT NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE maintainer (
    id BIGSERIAL PRIMARY KEY,
    author TEXT NOT NULL,
    content TEXT NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE users (
    id BIGSERIAL PRIMARY KEY,
    user_name TEXT UNIQUE NOT NUll,
    google_sub TEXT UNIQUE NOT NULL,
    email TEXT UNIQUE NOT NULL,
    role TEXT NOT NULL DEFAULT 'user',
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE discussions (
    id BIGSERIAL PRIMARY KEY,
    parent_id BIGINT,
    user_id BIGINT NOT NULL REFERENCES users(id),
    user_name TEXT NOT NULL REFERENCES users(user_name),
    message TEXT NOT NULL,
    approval TEXT NOT NULL DEFAULT 'unchecked',
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    likes INTEGER NOT NULL DEFAULT 0 CHECK (likes >= 0)
);

CREATE TABLE handoff (
    id BIGSERIAL PRIMARY KEY,
    author TEXT NOT NULL,
    content TEXT NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE offerings (
    id BIGSERIAL PRIMARY KEY,
    name TEXT NOT NULL,
    reason TEXT NOT NULL,
    received TEXT NOT NULL,
    needed TEXT NOT NULL,
    status TEXT NOT NULL,
    approval TEXT NOT NULL DEFAULT 'unchecked', 
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE contributions (
	id BIGSERIAL PRIMARY KEY,
	offerings_id BIGINT NOT NULL REFERENCES offerings(id),
	user_id BIGINT NOT NULL REFERENCES users(id),
    user_name TEXT NOT NULL REFERENCES users(user_name),
	content TEXT NOT NULL,
	created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE offers (
    id BIGSERIAL PRIMARY KEY,
    user_id BIGINT NOT NULL REFERENCES users(id),
    user_name TEXT NOT NULL REFERENCES users(user_name),
    request TEXT NOT NULL,
    message TEXT NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE inbox (
    id BIGSERIAL PRIMARY KEY,
    from_user BIGINT NOT NULL REFERENCES users(id), 
    user_name TEXT NOT NULL REFERENCES users(user_name),
    to_user BIGINT NOT NULL REFERENCES users(id),
    receiver_name TEXT NOT NULL REFERENCES users(user_name),
    message TEXT NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE sessions (
    id BIGSERIAL PRIMARY KEY,
    user_id BIGINT NOT NULL REFERENCES users(id),
    token_hash TEXT UNIQUE NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    expires_at TIMESTAMPTZ NOT NULL
);

CREATE TABLE memberships (
    id BIGSERIAL PRIMARY KEY,
    sub_id TEXT UNIQUE NOT NULL,
    user_id BIGINT NOT NULL REFERENCES users(id),
    type TEXT NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    ends_in TIMESTAMPTZ NOT NULL
);

CREATE TABLE worksnaps (
    id BIGSERIAL PRIMARY KEY,
    heading TEXT NOT NULL,
    summary TEXT NOT NULL,
    data TEXT NOT NULL,
    approval TEXT NOT NULL DEFAULT 'unchecked',
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE FUNCTION reset_approval() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
    NEW.approval  := 'unchecked';
    RETURN NEW;
END;
$$;

CREATE TRIGGER offerings_approval
BEFORE UPDATE OF name, reason, received, needed, status
ON offerings
FOR EACH ROW
EXECUTE FUNCTION reset_approval();

CREATE TRIGGER worksnaps_approval
BEFORE UPDATE OF heading, summary, data
ON worksnaps
FOR EACH ROW
EXECUTE FUNCTION reset_approval();
