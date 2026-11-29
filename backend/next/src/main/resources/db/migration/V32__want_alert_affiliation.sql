-- A later eligibility period must never revive a digest row recorded under an earlier affiliation.
ALTER TABLE membership ADD COLUMN access_epoch uuid NOT NULL DEFAULT gen_random_uuid();

CREATE FUNCTION identity_track_membership_access_epoch() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    IF TG_OP = 'UPDATE' THEN
        IF (NEW.account_id, NEW.community_id, NEW.status, NEW.evidence_class, NEW.evidence_source,
            NEW.issued_at, NEW.expires_at, NEW.revoked_at)
            IS NOT DISTINCT FROM (OLD.account_id, OLD.community_id, OLD.status, OLD.evidence_class, OLD.evidence_source,
                OLD.issued_at, OLD.expires_at, OLD.revoked_at) THEN
            NEW.access_epoch := OLD.access_epoch;
            RETURN NEW;
        END IF;
    END IF;
    NEW.access_epoch := gen_random_uuid();
    RETURN NEW;
END $$;

CREATE TRIGGER identity_membership_access_epoch BEFORE INSERT OR UPDATE ON membership
FOR EACH ROW EXECUTE FUNCTION identity_track_membership_access_epoch();

-- Existing rows keep their dedup keys. Campus rows without an authority epoch are no longer deliverable.
ALTER TABLE want_match_alert ADD COLUMN buyer_access_epoch uuid,
    ADD COLUMN seller_access_epoch uuid,
    ADD CHECK ((buyer_access_epoch IS NULL) = (seller_access_epoch IS NULL));
