-- Only the migration owner can modify the schema ledger and grant public demo preview.
DO $$
DECLARE
    runtime_role text := current_database() || '_app';
    writable text;
BEGIN
    IF current_database() NOT IN ('ctnext_dev', 'ctnext_test') THEN
        RAISE EXCEPTION 'Expected an isolated CampusTrade Next database';
    END IF;
    EXECUTE format('REVOKE ALL PRIVILEGES ON flyway_schema_history FROM %I', runtime_role);
    EXECUTE format('REVOKE UPDATE, DELETE ON identity_staff_audit, listing_review_action, trade_event,
        trade_command_receipt, consumed_listing FROM %I', runtime_role);
    EXECUTE format('REVOKE INSERT, UPDATE, DELETE ON listing FROM %I', runtime_role);
    SELECT string_agg(quote_ident(column_name), ', ' ORDER BY ordinal_position)
        INTO writable FROM information_schema.columns
        WHERE table_schema = 'public' AND table_name = 'listing'
          AND is_generated = 'NEVER' AND column_name <> 'preview_revision';
    EXECUTE format('GRANT INSERT (%s), UPDATE (%s) ON listing TO %I', writable, writable, runtime_role);
END $$;
