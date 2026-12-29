
REVOKE CREATE ON SCHEMA public FROM PUBLIC;
GRANT USAGE ON SCHEMA public to agent_role,system_role, website_role, maintainer_role;

CREATE VIEW approved_discussions
WITH (security_barrier = true) AS
SELECT * FROM discussions
WHERE approval = 'passed';

GRANT SELECT ON activity, contributions, maintainer, handoff, offerings, worksnaps TO agent_role;
REVOKE INSERT,UPDATE ON offerings, worksnaps FROM agent_role;
REVOKE SELECT ON discussions FROM agent_role;
GRANT SELECT ON approved_discussions TO agent_role;
GRANT INSERT (name, reason, received, needed, status),
      UPDATE (name, reason, received, needed, status)
ON offerings TO agent_role;
GRANT INSERT (heading, summary, data),
      UPDATE (heading, summary, data)
ON worksnaps TO agent_role;
GRANT USAGE ON SEQUENCE offerings_id_seq, worksnaps_id_seq TO agent_role;

GRANT SELECT ON activity, handoff, maintainer, discussions, contributions, offerings TO system_role;
GRANT INSERT ON activity, handoff, maintainer, discussions TO system_role;
GRANT USAGE ON SEQUENCE discussions_id_seq, activity_id_seq, handoff_id_seq, maintainer_id_seq TO system_role;

REVOKE SELECT ON activity, maintainer, handoff, offers FROM website_role;
REVOKE INSERT ON users, discussions FROM website_role;
REVOKE UPDATE ON discussions FROM website_role;
GRANT SELECT ON offerings,contributions,worksnaps TO website_role;
GRANT SELECT, INSERT ON inbox TO website_role;
GRANT SELECT ON users,discussions TO website_role;
GRANT INSERT ON offers TO website_role;
GRANT INSERT (google_sub, user_name, email)
ON users TO website_role;
GRANT INSERT (parent_id, user_id, user_name, message),
      UPDATE (likes)
ON discussions TO website_role;
GRANT SELECT, INSERT, DELETE ON sessions TO website_role;
GRANT USAGE ON SEQUENCE users_id_seq, discussions_id_seq, inbox_id_seq, offers_id_seq, sessions_id_seq TO website_role;

GRANT SELECT ON activity, offers TO maintainer_role;
GRANT INSERT ON contributions TO maintainer_role;
GRANT INSERT,SELECT ON handoff, maintainer TO maintainer_role;
GRANT USAGE ON handoff_id_seq, maintainer_id_seq, contributions_id_seq TO maintainer_role;
GRANT SELECT, UPDATE (approval) ON offerings, discussions, worksnaps TO maintainer_role; 
GRANT SELECT (id, user_name) ON users TO maintainer_role;

