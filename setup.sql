create database onefold;

\c onefold

create table checkpoints(
    id bigserial primary key,
    summary text not null, 
    raw text not null, 
    created_at timestamptz not null default now() 
); 
