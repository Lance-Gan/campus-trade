CREATE FUNCTION catalog_area_compatible(zone_id uuid,scope text,community_id uuid,demo boolean) RETURNS boolean
LANGUAGE sql STABLE PARALLEL SAFE AS $$
    SELECT $1 IS NULL OR EXISTS (SELECT FROM pickup_zone z WHERE z.id=$1 AND z.demo=$4
        AND (z.community_id IS NULL OR ($2='campus' AND z.community_id=$3)))
$$;
CREATE OR REPLACE FUNCTION catalog_visible_listings(reader_id uuid, preview_demo boolean)
RETURNS SETOF listing LANGUAGE sql STABLE PARALLEL SAFE AS $$
    SELECT l.*
    FROM listing l JOIN account seller ON seller.id = l.owner_id AND seller.active AND seller.demo = l.demo
    WHERE l.editorial = 'approved' AND l.availability = 'listed' AND NOT l.reserved AND NOT l.sold
      AND catalog_area_compatible(l.pickup_zone_id,l.scope,l.community_id,l.demo)
      AND (l.available_until IS NULL OR l.available_until > statement_timestamp())
      AND (reader_id IS NULL OR EXISTS (SELECT 1 FROM account reader WHERE reader.id = reader_id AND reader.active))
      AND NOT EXISTS (SELECT 1 FROM account_block b WHERE b.blocker_id = reader_id AND b.blocked_id = l.owner_id)
      AND NOT EXISTS (SELECT 1 FROM account_block b WHERE b.blocked_id = reader_id AND b.blocker_id = l.owner_id)
      AND (l.scope = 'public' OR (
          (l.owner_id, l.community_id) IN (SELECT m.account_id, m.community_id FROM catalog_active_affiliations() m)
          AND (l.community_id IN (SELECT m.community_id FROM catalog_active_affiliations() m WHERE m.account_id = reader_id)
               OR (reader_id IS NULL AND preview_demo AND l.demo AND l.preview_revision = l.material_revision
                   AND l.community_id IN (SELECT c.id FROM community c WHERE c.demo)))))
$$;


CREATE OR REPLACE FUNCTION communication_can_send(target deal_room) RETURNS boolean LANGUAGE sql STABLE AS $$
    SELECT EXISTS (
        SELECT 1 FROM listing l
        JOIN account buyer ON buyer.id = target.buyer_id
        JOIN account seller ON seller.id = target.seller_id
        WHERE l.id = target.listing_id AND l.owner_id = target.seller_id
          AND catalog_area_compatible(l.pickup_zone_id,l.scope,l.community_id,l.demo)
          AND buyer.active AND seller.active AND buyer.demo = l.demo AND seller.demo = l.demo
          AND buyer.principal_kind = 'member' AND seller.principal_kind = 'member'
          AND NOT communication_room_blocked(target) AND l.editorial = 'approved'
          AND (l.scope = 'public' OR (catalog_active_member(buyer.id, l.community_id)
                 AND catalog_active_member(seller.id, l.community_id)))
          AND (
              EXISTS (SELECT 1 FROM trade t WHERE t.room_id = target.id AND NOT t.dispute_hold AND NOT t.restriction_hold AND
                  (t.state = 'HANDOFF_REPORTED' OR
                   (t.state IN ('RESERVED','LEGACY_PENDING_CONFIRM') AND t.deadline > statement_timestamp())))
              OR (catalog_listing_visible(l, target.buyer_id, false)
                  AND NOT EXISTS (SELECT 1 FROM consumed_listing c WHERE c.listing_id = l.id) AND NOT EXISTS (
                  SELECT 1 FROM trade t WHERE t.listing_id = l.id
                    AND t.state IN ('RESERVED','LEGACY_PENDING_CONFIRM','HANDOFF_REPORTED','COMPLETED')))
          )
    )
$$;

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
           AND catalog_area_compatible(l.pickup_zone_id,l.scope,l.community_id,l.demo)
           AND (l.scope='public' OR catalog_active_member(viewer,l.community_id)))
$$;
