create database onefold;

\c onefold

create table activity (
    id bigserial primary key,
    author text not null,
    content text not null,
    created_at timestamptz not null default now()
);

create table discussions ( 
    id bigserial primary key,
    path text not null unique, 
    user_name text not null,
    message text not null, 
    created_at timestamptz not null default now(), 
    likes integer not null DEFAULT 0 CHECK (likes >= 0)
);
