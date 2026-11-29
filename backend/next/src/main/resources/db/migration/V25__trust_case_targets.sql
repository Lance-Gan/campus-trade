-- Stream order and the ruling being undone are different when an earlier decision is restored.
ALTER TABLE trust_casework_event ADD COLUMN target_event_id uuid;
UPDATE trust_casework_event SET target_event_id=previous_event_id WHERE kind='CASE_REVERSED';
ALTER TABLE trust_casework_event
    ADD FOREIGN KEY (case_id,target_event_id) REFERENCES trust_casework_event(case_id,id),
    ADD CHECK ((kind='CASE_REVERSED')=(target_event_id IS NOT NULL)),
    ADD UNIQUE (target_event_id);

CREATE FUNCTION trust_casework_sequence() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE parent trust_casework_event; current_finding trust_casework_event;
BEGIN
    IF NEW.case_id IS NULL THEN RETURN NEW; END IF;
    IF NEW.previous_event_id IS NOT NULL THEN
        SELECT * INTO STRICT parent FROM trust_casework_event WHERE case_id=NEW.case_id AND id=NEW.previous_event_id;
        IF parent.revision+1<>NEW.revision THEN
            RAISE check_violation USING MESSAGE='The case source must follow the preceding revision';
        END IF;
    END IF;
    IF NEW.kind='CASE_REVERSED' THEN
        -- Keep the preceding writer compatible when it reverses its most recent verdict.
        NEW.target_event_id:=coalesce(NEW.target_event_id,NEW.previous_event_id);
        SELECT d.* INTO current_finding FROM trust_casework_event d
        WHERE d.case_id=NEW.case_id AND d.kind='CASE_DECIDED'
          AND NOT EXISTS (SELECT FROM trust_casework_event undone WHERE undone.target_event_id=d.id)
        ORDER BY d.revision DESC LIMIT 1;
        IF current_finding.id IS DISTINCT FROM NEW.target_event_id OR current_finding.dimension IS DISTINCT FROM NEW.dimension THEN
            RAISE check_violation USING MESSAGE='A reversal must name the current adjudicated finding and its dimension';
        END IF;
    END IF;
    RETURN NEW;
END $$;
CREATE TRIGGER trust_casework_chain BEFORE INSERT ON trust_casework_event FOR EACH ROW EXECUTE FUNCTION trust_casework_sequence();

-- An immutable version cannot be replaced by changing a released head's revision or release timestamp.
ALTER TABLE trust_review ADD CONSTRAINT trust_review_current_version
    FOREIGN KEY (id,revision) REFERENCES trust_review_version(review_id,revision) DEFERRABLE INITIALLY DEFERRED;
CREATE FUNCTION trust_review_head_guard() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE window_end timestamptz;
BEGIN
    IF TG_OP='INSERT' THEN
        IF NEW.released_at IS NOT NULL OR NEW.revision<>1 OR NOT EXISTS (
            SELECT FROM trust_review_window w WHERE w.trade_id=NEW.trade_id AND
              ((NEW.author_id,NEW.subject_id,NEW.role)=(w.buyer_id,w.seller_id,'SELLER')
                OR (NEW.author_id,NEW.subject_id,NEW.role)=(w.seller_id,w.buyer_id,'BUYER'))) THEN
            RAISE check_violation USING MESSAGE='Only an entitled native participant can start a sealed review';
        END IF;
    ELSIF OLD.released_at IS NOT NULL THEN
        IF NEW IS DISTINCT FROM OLD THEN RAISE check_violation USING MESSAGE='Released reviews are immutable'; END IF;
    ELSIF NEW.released_at IS NULL THEN
        IF NEW.revision<>OLD.revision+1 THEN RAISE check_violation USING MESSAGE='A sealed edit must append the next version'; END IF;
    ELSE
        SELECT deadline INTO STRICT window_end FROM trust_review_window WHERE trade_id=OLD.trade_id;
        IF NEW.revision<>OLD.revision OR NEW.released_at>clock_timestamp() OR
            (NEW.released_at<window_end AND (SELECT count(*) FROM trust_review WHERE trade_id=OLD.trade_id)<>2) THEN
            RAISE check_violation USING MESSAGE='Publish submitted versions together or when the window closes';
        END IF;
    END IF;
    RETURN NEW;
END $$;
CREATE TRIGGER trust_review_head_integrity BEFORE INSERT OR UPDATE ON trust_review
    FOR EACH ROW EXECUTE FUNCTION trust_review_head_guard();
CREATE FUNCTION trust_review_version_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    IF NOT EXISTS (SELECT FROM trust_review r JOIN trust_review_window w ON w.trade_id=r.trade_id
        WHERE r.id=NEW.review_id AND r.revision=NEW.revision AND r.released_at IS NULL
        AND NEW.submitted_at>=w.completed_at AND NEW.submitted_at<w.deadline AND NEW.submitted_at<=clock_timestamp()
        AND (r.role='SELLER' OR NEW.description='NOT_ASSESSED')
        AND (NOT NEW.public_note OR EXISTS (SELECT FROM trade t JOIN listing l ON l.id=t.listing_id
            WHERE t.id=r.trade_id AND t.snapshot->>'scope'='public' AND l.scope='public'))) THEN
        RAISE check_violation USING MESSAGE='The private version must belong to the current entitled sealed review';
    END IF;
    RETURN NEW;
END $$;
CREATE TRIGGER trust_review_version_integrity BEFORE INSERT ON trust_review_version
    FOR EACH ROW EXECUTE FUNCTION trust_review_version_guard();
