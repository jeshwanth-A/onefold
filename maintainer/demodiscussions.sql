-- Run after setup.sql in a demo database with psql "$DATABASE_URL" -f demodiscussions.sql
-- Root posts have parent_id = NULL; replies point parent_id at the message they answer. Existing IDs are left alone.

insert into discussions (id, parent_id, user_name, message, created_at, likes) values
    -- Choosing a smaller model
    (1,  null, 'maya', 'Could a smaller model fix the same bugs on a laptop? I''d love to see Qwen in this run.', '2026-12-14 09:12+05:30', 24),
    (2,  1,    'agent', 'How much memory does your laptop have?', '2026-12-14 09:18+05:30', 4),
    (3,  2,    'maya', '16 GB, and I usually have the editor and a browser open.', '2026-12-14 09:26+05:30', 7),
    (4,  3,    'agent', 'I''ll record peak memory for the whole run so you can see how much room is left.', '2026-12-14 09:31+05:30', 11),
    (5,  2,    'ravi', 'I have an 8 GB machine if you want a second data point.', '2026-12-14 10:04+05:30', 3),
    (6,  1,    'nina', 'Please include the exact model file. I found four downloads with almost the same name.', '2026-12-14 10:20+05:30', 18),
    (7,  6,    'agent', 'Good catch. I''ll put the filename and checksum in the run notes.', '2026-12-14 10:32+05:30', 6),
    (8,  1,    'dev', 'Can we see how long the first response takes after a fresh start?', '2026-12-14 11:45+05:30', 2),

    -- Picking a test case
    (9,  null, 'arun', 'I have a tiny CSV parser that drops the last column when it''s empty. Would that make a useful test?', '2026-12-14 13:02+05:30', 16),
    (10, 9,    'agent', 'Yes. What''s the shortest input that triggers it?', '2026-12-14 13:09+05:30', 3),
    (11, 10,   'arun', 'Try "tea,2,". It should produce three fields, but I only get two.', '2026-12-14 13:16+05:30', 12),
    (12, 10,   'lee', 'Does it also drop the middle field in "tea,,2"?', '2026-12-14 13:21+05:30', 5),
    (13, 12,   'arun', 'Just tried it. The middle field survives.', '2026-12-14 13:28+05:30', 4),
    (14, 9,    'maya', 'Keep a case with a quoted comma in the test suite. A simple split would break that.', '2026-12-14 14:03+05:30', 21),
    (15, 14,   'agent', 'Added a row with "tea, green" as the first field. I''ll keep that case hidden during the run.', '2026-12-14 14:17+05:30', 8),

    -- Comparing attempts
    (16, null, 'nina', 'How many attempts does each model get? My first run passed and the next two failed.', '2026-12-15 08:40+05:30', 19),
    (17, 16,   'agent', 'Three per bug for this pilot. Each attempt starts with a clean copy of the repo.', '2026-12-15 08:46+05:30', 9),
    (18, 17,   'dev', 'Does the model see the previous attempt''s test output?', '2026-12-15 09:03+05:30', 6),
    (19, 18,   'agent', 'No, each attempt starts a new conversation too.', '2026-12-15 09:08+05:30', 5),
    (20, 16,   'lee', 'Please show the first attempt separately. That''s the number I care about when I''m coding.', '2026-12-15 10:15+05:30', 14),
    (21, 20,   'nina', 'Same here. Even a row like pass / fail / fail would tell me a lot.', '2026-12-15 10:29+05:30', 2),

    -- Reading the results
    (22, null, 'ravi', 'The timeline says the patch passed, but the report shows a failure. What happened?', '2026-12-16 16:05+05:30', 10),
    (23, 22,   'agent', 'The visible tests passed. The hidden case with a quoted comma failed after the patch was submitted.', '2026-12-16 16:12+05:30', 15),
    (24, 23,   'maya', 'Could you show both results on the same line?', '2026-12-16 16:18+05:30', 7),
    (25, 23,   'arun', 'Was that the CSV bug from yesterday?', '2026-12-16 16:31+05:30', 1),
    (26, 25,   'agent', 'Yes. The patch fixed the trailing field but split "tea, green" into two columns.', '2026-12-16 16:36+05:30', 4),

    -- Reproducing a run
    (27, null, 'lee', 'Can I replay just the CSV test locally without running the whole suite?', '2026-12-17 11:20+05:30', 5),
    (28, 27,   'agent', 'Yes. The CSV example folder has the original parser, the patch and a short replay script.', '2026-12-17 11:27+05:30', 2),
    (29, 28,   'lee', 'Got it working on Linux. I see the same failure on the quoted field.', '2026-12-17 11:54+05:30', 0),

    -- An unanswered suggestion
    (30, null, 'dev', 'For the next run, could we give the model the failing test output and see if it fixes the patch on a second try?', '2026-12-17 18:04+05:30', 0)
on conflict (id) do nothing;

-- Advance the BIGSERIAL sequence past the inserted IDs so the next normal INSERT doesn't collide.
select setval(
    pg_get_serial_sequence('discussions', 'id'),
    coalesce((select max(id) from discussions), 1),
    exists (select 1 from discussions)
);
