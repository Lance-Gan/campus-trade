ALTER TABLE room_media
    ADD COLUMN audience_scope text NOT NULL DEFAULT 'unverified' CHECK (audience_scope IN ('public','campus','unverified')),
    ADD COLUMN audience_community_id uuid REFERENCES community(id),
    ADD CHECK ((audience_scope = 'campus') = (audience_community_id IS NOT NULL));

-- A publication of the current material revision predating the upload proves
-- that the listing has kept the same scope since the bytes were submitted.
UPDATE room_media m SET audience_scope=l.scope,
    audience_community_id=CASE WHEN l.scope='campus' THEN l.community_id END
FROM deal_room r JOIN listing l ON l.id=r.listing_id
JOIN catalog_publication p ON p.listing_id=l.id AND p.material_revision=l.material_revision
WHERE r.id=m.room_id AND p.published_at<=m.created_at
  AND (m.state<>'attached' OR EXISTS (
      SELECT FROM room_message msg WHERE msg.attachment_id=m.id AND msg.community_id IS NOT DISTINCT FROM
          (CASE WHEN l.scope='campus' THEN l.community_id END)));

-- Ambiguous staged bytes require a new authorized upload. Already attached
-- historical bytes without provenance remain private until their retention date.
UPDATE room_media SET state='discarded' WHERE audience_scope='unverified' AND state IN ('uploading','ready');

CREATE FUNCTION room_media_bind_audience() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    SELECT l.scope, CASE WHEN l.scope='campus' THEN l.community_id END
    INTO STRICT NEW.audience_scope, NEW.audience_community_id
    FROM deal_room r JOIN listing l ON l.id=r.listing_id WHERE r.id=NEW.room_id FOR SHARE OF l;
    RETURN NEW;
END $$;
CREATE TRIGGER room_media_bind_audience BEFORE INSERT ON room_media
    FOR EACH ROW EXECUTE FUNCTION room_media_bind_audience();

CREATE FUNCTION room_media_keep_binding() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    RAISE check_violation USING MESSAGE='A room photo cannot change owner, room or audience';
END $$;
CREATE TRIGGER room_media_keep_binding BEFORE UPDATE ON room_media
    FOR EACH ROW WHEN ((OLD.room_id,OLD.owner_id,OLD.audience_scope,OLD.audience_community_id)
        IS DISTINCT FROM (NEW.room_id,NEW.owner_id,NEW.audience_scope,NEW.audience_community_id))
    EXECUTE FUNCTION room_media_keep_binding();

CREATE FUNCTION communication_room_media_current(asset room_media, target deal_room)
RETURNS boolean LANGUAGE sql STABLE AS $$
    SELECT asset.room_id=target.id AND EXISTS (
        SELECT FROM listing l WHERE l.id=target.listing_id AND asset.audience_scope=l.scope
          AND asset.audience_community_id IS NOT DISTINCT FROM (CASE WHEN l.scope='campus' THEN l.community_id END))
$$;

CREATE FUNCTION room_media_check_audience() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    IF NOT EXISTS (SELECT FROM deal_room r WHERE r.id=NEW.room_id AND communication_room_media_current(NEW,r)) THEN
        RAISE check_violation USING MESSAGE='Room photo audience has changed';
    END IF;
    RETURN NEW;
END $$;
CREATE TRIGGER room_media_check_audience BEFORE UPDATE OF state ON room_media
    FOR EACH ROW WHEN (NEW.state IN ('ready','attached')) EXECUTE FUNCTION room_media_check_audience();

CREATE OR REPLACE FUNCTION communication_message_visible(
    item room_message, target deal_room, viewer uuid, hidden_through bigint
) RETURNS boolean LANGUAGE sql STABLE AS $$
    SELECT item.room_id=target.id AND item.redacted_at IS NULL AND item.sequence>hidden_through
       AND (item.text IS NOT NULL OR (
            (item.sender_id=viewer OR NOT communication_room_blocked(target))
            AND EXISTS (SELECT FROM room_media m WHERE m.id=item.attachment_id AND m.state='attached'
                AND m.audience_community_id IS NOT DISTINCT FROM item.community_id
                AND communication_room_media_current(m,target))))
       AND (item.community_id IS NULL OR catalog_active_member(viewer,item.community_id))
       AND EXISTS (SELECT FROM listing l WHERE l.id=target.listing_id
           AND (l.scope='public' OR catalog_active_member(viewer,l.community_id)))
$$;
