-- Seller proposals refer to the last change of buying terms. Digest settings remain private.
ALTER TABLE want_request ADD COLUMN terms_revision bigint NOT NULL DEFAULT 1,
    ADD COLUMN terms_updated_at timestamptz NOT NULL DEFAULT statement_timestamp();
UPDATE want_request SET terms_revision=revision,terms_updated_at=updated_at;
CREATE FUNCTION want_track_terms() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    IF ROW(NEW.title,NEW.keywords,NEW.category_ids,NEW.min_price_minor,NEW.max_price_minor,NEW.conditions,
        NEW.public_scope,NEW.campus_ids,NEW.pickup_zone_ids,NEW.radius_zone_id,NEW.radius_km,NEW.deadline)
       IS DISTINCT FROM ROW(OLD.title,OLD.keywords,OLD.category_ids,OLD.min_price_minor,OLD.max_price_minor,
        OLD.conditions,OLD.public_scope,OLD.campus_ids,OLD.pickup_zone_ids,OLD.radius_zone_id,OLD.radius_km,OLD.deadline) THEN
        NEW.terms_revision:=NEW.revision;
        NEW.terms_updated_at:=statement_timestamp();
    END IF;
    RETURN NEW;
END $$;
CREATE TRIGGER want_track_terms BEFORE UPDATE ON want_request FOR EACH ROW EXECUTE FUNCTION want_track_terms();
