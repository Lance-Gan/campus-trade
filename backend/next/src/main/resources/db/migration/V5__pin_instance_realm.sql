CREATE TABLE instance_realm (
    singleton boolean PRIMARY KEY DEFAULT true CHECK (singleton),
    demo boolean NOT NULL
);
INSERT INTO instance_realm(demo) VALUES (${demoRealm});
DO $$
BEGIN
    IF EXISTS (SELECT FROM account WHERE demo <> (SELECT demo FROM instance_realm))
        OR EXISTS (SELECT FROM listing WHERE demo <> (SELECT demo FROM instance_realm))
        OR EXISTS (SELECT FROM community WHERE demo <> (SELECT demo FROM instance_realm)) THEN
        RAISE EXCEPTION 'The selected realm conflicts with existing records';
    END IF;
    EXECUTE format('REVOKE INSERT, UPDATE, DELETE ON instance_realm FROM %I', current_database() || '_app');
END $$;
