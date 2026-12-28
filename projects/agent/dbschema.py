schema = f""" 
    table : activity
    id BIGSERIAL PRIMARY KEY,
    author TEXT NOT NULL,
    content TEXT NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    
    table : maintainer
    id BIGSERIAL PRIMARY KEY,
    author TEXT NOT NULL,
    content TEXT NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()

    table : discussions
    id BIGSERIAL PRIMARY KEY,
    parent_id BIGINT,
    user_id BIGINT NOT NULL REFERENCES users(id),
    user_name TEXT NOT NULL REFERENCES users(user_name),
    message TEXT NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    likes INTEGER NOT NULL DEFAULT 0 CHECK (likes >= 0)

    table : handoff
    id BIGSERIAL PRIMARY KEY,
    author TEXT NOT NULL,
    content TEXT NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()

    table : offerings
    id BIGSERIAL PRIMARY KEY,
    name TEXT NOT NULL,
    reason TEXT NOT NULL,
    received TEXT NOT NULL,
    needed TEXT NOT NULL,
    status TEXT NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()

    table : contributions
    id BIGSERIAL PRIMARY KEY,
    offerings_id BIGINT NOT NULL REFERENCES offerings(id),
    user_id BIGINT NOT NULL REFERENCES users(id),
    user_name TEXT NOT NULL REFERENCES users(user_name),
    content TEXT NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
"""

