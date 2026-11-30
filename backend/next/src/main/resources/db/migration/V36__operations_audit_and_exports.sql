-- Existing receipts are preserved. Reason codes describe the purpose without disclosing case evidence.
ALTER TABLE identity_staff_audit ADD COLUMN receipt_id uuid NOT NULL DEFAULT gen_random_uuid() UNIQUE,
    ADD COLUMN reason_code text CHECK (reason_code ~ '^[A-Z][A-Z0-9_]{1,63}$');
CREATE INDEX operations_audit_scope_time ON identity_staff_audit(community_id, created_at DESC,id DESC);

CREATE TABLE operations_export (
    id uuid PRIMARY KEY,
    performed_by uuid NOT NULL REFERENCES account,
    community_id uuid REFERENCES community,
    demo boolean NOT NULL,
    from_day date NOT NULL,
    through_day date NOT NULL CHECK (through_day >= from_day AND through_day-from_day < 93),
    observed_at timestamptz NOT NULL,
    purpose text NOT NULL CHECK (purpose IN ('RECONCILIATION','SERVICE_REVIEW')),
    row_count integer NOT NULL CHECK (row_count BETWEEN 1 AND 93),
    sha256 text NOT NULL CHECK (sha256 ~ '^[a-f0-9]{64}$')
);
DO $$ BEGIN
    EXECUTE format('REVOKE UPDATE, DELETE, TRUNCATE ON operations_export, identity_staff_audit FROM %I', current_database() || '_app');
END $$;
