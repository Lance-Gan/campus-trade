-- Category IDs remain stable for published listings, saved filters, requests and historical trades.
ALTER TABLE category ADD COLUMN control_id uuid NOT NULL UNIQUE DEFAULT gen_random_uuid(),
    ADD COLUMN version bigint NOT NULL DEFAULT 1 CHECK (version > 0),
    ADD COLUMN active boolean NOT NULL DEFAULT true,
    DROP CONSTRAINT category_display_order_key,
    ADD CONSTRAINT category_display_position UNIQUE (display_order) DEFERRABLE INITIALLY IMMEDIATE;
CREATE UNIQUE INDEX category_display_name ON category (lower(btrim(name)));

CREATE TABLE ops_notice (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    community_id uuid REFERENCES community(id),
    demo boolean NOT NULL,
    version bigint NOT NULL DEFAULT 1 CHECK (version > 0)
);
CREATE INDEX ops_notice_scope ON ops_notice(demo, community_id, id);

CREATE TABLE ops_notice_revision (
    notice_id uuid NOT NULL REFERENCES ops_notice(id),
    version bigint NOT NULL CHECK (version > 0),
    state text NOT NULL CHECK (state IN ('DRAFT', 'PUBLISHED', 'WITHDRAWN')),
    title text NOT NULL CHECK (char_length(btrim(title)) BETWEEN 1 AND 96),
    body text NOT NULL CHECK (char_length(btrim(body)) BETWEEN 1 AND 600),
    changed_at timestamptz NOT NULL DEFAULT clock_timestamp(),
    PRIMARY KEY (notice_id, version)
);
ALTER TABLE ops_notice ADD FOREIGN KEY (id, version)
    REFERENCES ops_notice_revision(notice_id, version) DEFERRABLE INITIALLY DEFERRED;

CREATE FUNCTION ops_notice_head_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    IF (TG_OP='INSERT' AND (NEW.version<>1 OR (NEW.community_id IS NOT NULL AND NOT EXISTS (
        SELECT FROM community c WHERE c.id=NEW.community_id AND c.kind='campus' AND c.demo=NEW.demo))))
       OR (TG_OP='UPDATE' AND NEW.version<>OLD.version+1) THEN
        RAISE check_violation USING MESSAGE='A notice needs its original audience and consecutive revisions';
    END IF;
    RETURN NEW;
END $$;
CREATE TRIGGER ops_notice_head BEFORE INSERT OR UPDATE ON ops_notice FOR EACH ROW EXECUTE FUNCTION ops_notice_head_guard();

-- One deliberate session reset per surviving human finding, even across keys, retries or reviewers.
CREATE TABLE ops_case_session_end (
    finding_id uuid PRIMARY KEY,
    case_id uuid NOT NULL,
    FOREIGN KEY (case_id, finding_id) REFERENCES trust_casework_event(case_id, id)
);

-- Receipts contain fixed metadata and a digest only. Current authority is checked before replay.
CREATE TABLE ops_control_receipt (
    actor_id uuid NOT NULL REFERENCES account(id),
    command_key uuid NOT NULL,
    fingerprint bytea NOT NULL CHECK (octet_length(fingerprint)=32),
    resource_id uuid NOT NULL,
    result_version bigint NOT NULL CHECK (result_version > 0),
    PRIMARY KEY (actor_id, command_key)
);

DO $$
DECLARE app_role text := current_database() || '_app';
BEGIN
    IF current_database() NOT IN ('ctnext_dev','ctnext_test') THEN RAISE EXCEPTION 'Expected an isolated Next database'; END IF;
    EXECUTE format('REVOKE UPDATE, DELETE ON category, ops_notice, ops_notice_revision, ops_case_session_end, ops_control_receipt FROM %I', app_role);
    EXECUTE format('GRANT UPDATE (name, display_order, version, active) ON category TO %I', app_role);
    EXECUTE format('GRANT UPDATE (version) ON ops_notice TO %I', app_role);
END $$;
