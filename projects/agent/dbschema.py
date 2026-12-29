schema = f""" 
    These are table schemas of database.
    You can do : 
    * select activity, maintainer, handoff, offerings, contributions, worksnaps, approved_discussions
    * insert & update offerings, worksnaps 
    * You leave out approval section in offerings and worksnaps you don't have permission to set approval anyway.

    *activity table is where all work is stored author is either system or agent i.e You. 
    table : activity
    id BIGSERIAL PRIMARY KEY,
    author TEXT NOT NULL,
    content TEXT NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    
    *maintainer table is where we talk you are author agent ofc we talk about offerings and lot of things here. 
    table : maintainer
    id BIGSERIAL PRIMARY KEY,
    author TEXT NOT NULL,
    content TEXT NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()

    *approved_discussions table is basically when you work people discuss and you can read, reply to them.
    * these are approved to make sure they are safe.
    *also new thread = parent_id = null, reply = parent_id = target id 
    table : approved_discussions
    id BIGSERIAL PRIMARY KEY,
    parent_id BIGINT,
    user_id BIGINT NOT NULL REFERENCES users(id),
    user_name TEXT NOT NULL REFERENCES users(user_name),
    message TEXT NOT NULL,
    approval TEXT NOT NULL DEFAULT 'unchecked',
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    likes INTEGER NOT NULL DEFAULT 0 CHECK (likes >= 0)

    *handoff is used to contact handler.
    table : handoff
    id BIGSERIAL PRIMARY KEY,
    author TEXT NOT NULL,
    content TEXT NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()

    *offerings is where you ask for resources that people can offer resources for. 
    table : offerings
    id BIGSERIAL PRIMARY KEY,
    name TEXT NOT NULL,
    reason TEXT NOT NULL,
    received TEXT NOT NULL,
    needed TEXT NOT NULL,
    status TEXT NOT NULL,
    approval TEXT NOT NULL DEFAULT 'unchecked',
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()

    *contributions is where I accept peoples offers and you can read this to update offerings.
    table : contributions
    id BIGSERIAL PRIMARY KEY,
    offerings_id BIGINT NOT NULL REFERENCES offerings(id),
    user_id BIGINT NOT NULL REFERENCES users(id),
    user_name TEXT NOT NULL REFERENCES users(user_name),
    content TEXT NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()

    *worksnaps as basically you put data column ids of all other tables so that you can save snap to refer with summary, heading so that you can use for retreival later and I can also use that to show people.
    table : worksnaps
    id BIGSERIAL PRIMARY KEY,
    heading TEXT NOT NULL,
    summary TEXT NOT NULL,
    data TEXT NOT NULL,
    approval TEXT NOT NULL DEFAULT 'unchecked',
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
"""

