CREATE TABLE account (
    id uuid PRIMARY KEY,
    display_name text NOT NULL CHECK (char_length(display_name) BETWEEN 2 AND 48),
    active boolean NOT NULL DEFAULT true,
    demo boolean NOT NULL DEFAULT false,
    principal_kind text NOT NULL DEFAULT 'member' CHECK (principal_kind IN ('member', 'staff')),
    policy_revision bigint NOT NULL DEFAULT 0,
    created_at timestamptz NOT NULL DEFAULT statement_timestamp()
);

CREATE TABLE credential (
    account_id uuid PRIMARY KEY REFERENCES account(id),
    email text UNIQUE NOT NULL CHECK (email = lower(email) AND char_length(email) <= 254),
    password_hash text NOT NULL,
    updated_at timestamptz NOT NULL DEFAULT statement_timestamp()
);

CREATE TABLE community (
    id uuid PRIMARY KEY,
    name text NOT NULL,
    kind text NOT NULL CHECK (kind IN ('campus', 'local_association')),
    demo boolean NOT NULL DEFAULT false
);

CREATE TABLE membership (
    account_id uuid NOT NULL REFERENCES account(id),
    community_id uuid NOT NULL REFERENCES community(id),
    status text NOT NULL CHECK (status IN ('requested', 'active', 'expired', 'revoked')),
    evidence_class text CHECK (evidence_class IN ('institutional_affiliation', 'demo_affiliation')),
    evidence_source text CHECK (evidence_source IN ('manual_institutional_review', 'synthetic_fixture')),
    issued_by uuid REFERENCES account(id),
    issued_at timestamptz,
    expires_at timestamptz,
    revoked_at timestamptz,
    PRIMARY KEY (account_id, community_id),
    CHECK (status <> 'active' OR
           (evidence_class IS NOT NULL AND evidence_source IS NOT NULL AND issued_at IS NOT NULL
            AND expires_at IS NOT NULL AND expires_at > issued_at AND revoked_at IS NULL)),
    CHECK (status <> 'requested' OR
           (evidence_class IS NULL AND issued_at IS NULL AND expires_at IS NULL AND revoked_at IS NULL)),
    CHECK (status <> 'revoked' OR revoked_at IS NOT NULL)
);
CREATE INDEX membership_community_idx ON membership (community_id, account_id, expires_at);

CREATE TABLE account_block (
    blocker_id uuid NOT NULL REFERENCES account(id),
    blocked_id uuid NOT NULL REFERENCES account(id),
    created_at timestamptz NOT NULL DEFAULT statement_timestamp(),
    PRIMARY KEY (blocker_id, blocked_id),
    CHECK (blocker_id <> blocked_id)
);
CREATE INDEX account_block_reverse_idx ON account_block (blocked_id, blocker_id);

CREATE TABLE staff_grant (
    account_id uuid NOT NULL REFERENCES account(id),
    capability text NOT NULL,
    community_id uuid REFERENCES community(id),
    expires_at timestamptz NOT NULL,
    revoked_at timestamptz,
    UNIQUE NULLS NOT DISTINCT (account_id, capability, community_id)
);

CREATE TABLE identity_session (
    token_hash bytea PRIMARY KEY CHECK (octet_length(token_hash) = 32),
    csrf_hash bytea NOT NULL CHECK (octet_length(csrf_hash) = 32),
    account_id uuid NOT NULL REFERENCES account(id),
    created_at timestamptz NOT NULL DEFAULT statement_timestamp(),
    last_seen_at timestamptz NOT NULL DEFAULT statement_timestamp(),
    expires_at timestamptz NOT NULL,
    revoked_at timestamptz
);
CREATE INDEX identity_session_account_idx ON identity_session (account_id) WHERE revoked_at IS NULL;
CREATE INDEX identity_session_expiry_idx ON identity_session (expires_at);

CREATE TABLE identity_recovery (
    token_hash bytea PRIMARY KEY CHECK (octet_length(token_hash) = 32),
    account_id uuid NOT NULL REFERENCES account(id),
    expires_at timestamptz NOT NULL,
    used_at timestamptz
);
CREATE UNIQUE INDEX identity_recovery_active_idx ON identity_recovery (account_id) WHERE used_at IS NULL;
CREATE INDEX identity_recovery_expiry_idx ON identity_recovery (expires_at);

CREATE TABLE identity_rate_window (
    bucket_hash bytea NOT NULL CHECK (octet_length(bucket_hash) = 32),
    window_start timestamptz NOT NULL,
    attempt_count integer NOT NULL CHECK (attempt_count > 0),
    PRIMARY KEY (bucket_hash, window_start)
);
CREATE INDEX identity_rate_window_expiry_idx ON identity_rate_window (window_start);

CREATE TABLE identity_staff_audit (
    id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    staff_id uuid NOT NULL REFERENCES account(id),
    capability text NOT NULL,
    community_id uuid REFERENCES community(id),
    resource_id uuid NOT NULL,
    action text NOT NULL,
    created_at timestamptz NOT NULL DEFAULT statement_timestamp()
);

CREATE FUNCTION identity_membership_revision() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    UPDATE account SET policy_revision = policy_revision + 1
      WHERE id = COALESCE(NEW.account_id, OLD.account_id);
    RETURN NULL;
END;
$$;

CREATE TRIGGER identity_membership_revision_trigger AFTER INSERT OR UPDATE OR DELETE ON membership
    FOR EACH ROW EXECUTE FUNCTION identity_membership_revision();

CREATE FUNCTION identity_block_revision() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    UPDATE account SET policy_revision = policy_revision + 1
      WHERE id IN (COALESCE(NEW.blocker_id, OLD.blocker_id), COALESCE(NEW.blocked_id, OLD.blocked_id));
    RETURN NULL;
END;
$$;

CREATE TRIGGER identity_block_revision_trigger AFTER INSERT OR DELETE ON account_block
    FOR EACH ROW EXECUTE FUNCTION identity_block_revision();

CREATE FUNCTION identity_revoke_staff_scope() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    UPDATE account SET policy_revision = policy_revision + 1
      WHERE id = COALESCE(NEW.account_id, OLD.account_id);
    UPDATE identity_session SET revoked_at = statement_timestamp()
      WHERE account_id = COALESCE(NEW.account_id, OLD.account_id) AND revoked_at IS NULL;
    RETURN NULL;
END;
$$;

CREATE TRIGGER identity_revoke_staff_scope_trigger AFTER INSERT OR UPDATE OR DELETE ON staff_grant
    FOR EACH ROW EXECUTE FUNCTION identity_revoke_staff_scope();

CREATE FUNCTION identity_revoke_account_session() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    UPDATE identity_session SET revoked_at = statement_timestamp()
      WHERE account_id = NEW.id AND revoked_at IS NULL;
    UPDATE identity_recovery SET used_at = statement_timestamp()
      WHERE account_id = NEW.id AND used_at IS NULL;
    RETURN NULL;
END;
$$;

CREATE TRIGGER identity_revoke_account_session_trigger AFTER UPDATE OF active, principal_kind ON account
    FOR EACH ROW WHEN (OLD.active IS DISTINCT FROM NEW.active OR OLD.principal_kind IS DISTINCT FROM NEW.principal_kind)
    EXECUTE FUNCTION identity_revoke_account_session();

CREATE FUNCTION identity_revoke_credential_session() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    UPDATE identity_session SET revoked_at = statement_timestamp()
      WHERE account_id = NEW.account_id AND revoked_at IS NULL;
    UPDATE identity_recovery SET used_at = statement_timestamp()
      WHERE account_id = NEW.account_id AND used_at IS NULL;
    RETURN NULL;
END;
$$;

CREATE TRIGGER identity_revoke_credential_session_trigger AFTER UPDATE OF password_hash ON credential
    FOR EACH ROW WHEN (OLD.password_hash IS DISTINCT FROM NEW.password_hash)
    EXECUTE FUNCTION identity_revoke_credential_session();
