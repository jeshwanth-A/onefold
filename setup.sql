create database onefold;

\c onefold

create table activity (
    id bigserial primary key,
    author text not null,
    content text not null,
    created_at timestamptz not null default now()
);
