
REVOKE CREATE ON SCHEMA public FROM PUBLIC;
GRANT USAGE ON SCHEMA public to agent_role,system_role, website_role, maintainer_role;

GRANT SELECT ON activity, contributions, maintainer, handoff, offerings, discussions TO agent_role;
GRANT INSERT, UPDATE ON offerings TO agent_role;
GRANT USAGE ON SEQUENCE offerings_id_seq TO agent_role;

GRANT SELECT ON activity, handoff, maintainer, discussions, contributions, offerings TO system_role;
GRANT INSERT ON activity, handoff, maintainer, discussions TO system_role;
GRANT USAGE ON SEQUENCE discussions_id_seq, activity_id_seq, handoff_id_seq, maintainer_id_seq TO system_role;

GRANT SELECT ON activity,maintainer,handoff,discussions,offerings,contributions TO website_role;
GRANT SELECT, INSERT ON users,offers,inbox,discussions TO website_role;
GRANT UPDATE ON discussions TO website_role;
GRANT SELECT, INSERT, DELETE ON sessions TO website_role;
GRANT USAGE ON SEQUENCE users_id_seq,discussions_id_seq, inbox_id_seq, offers_id_seq, sessions_id_seq TO website_role;



