-- Incoming attachment-only messages cannot reveal a hidden photo through unread counts after a block.
CREATE OR REPLACE FUNCTION communication_message_visible(
    item room_message, target deal_room, viewer uuid, hidden_through bigint
) RETURNS boolean LANGUAGE sql STABLE AS $$
    SELECT item.room_id = target.id AND item.redacted_at IS NULL AND item.sequence > hidden_through
       AND (item.text IS NOT NULL OR item.sender_id = viewer OR NOT communication_room_blocked(target))
       AND (item.community_id IS NULL OR catalog_active_member(viewer, item.community_id))
       AND EXISTS (SELECT 1 FROM listing l WHERE l.id = target.listing_id
           AND (l.scope = 'public' OR catalog_active_member(viewer, l.community_id)))
$$;

-- New event types need an explicit participant audience decision before they can reach sync or Inbox.
DROP TRIGGER communication_trade_audience ON trade_event;
CREATE TRIGGER communication_trade_audience AFTER INSERT ON trade_event
    FOR EACH ROW WHEN (NEW.event_type IN (
        'TradeReserved.v1','TradeLegacyConfirmed.v1','TradeAppointmentProposed.v1','TradeAppointmentConfirmed.v1',
        'TradeCancelled.v1','TradeExpired.v1','TradeHandoffReported.v1','TradeReceiptReminder.v1','TradeCompleted.v1',
        'TradeDisputeOpened.v1','TradeDisputeResolved.v1','TradeQuarantined.v1','MeetingAttendanceAttested.v1'
    )) EXECUTE FUNCTION communication_trade_change();

DROP TRIGGER communication_offer_audience ON deal_offer_event;
CREATE TRIGGER communication_offer_audience AFTER INSERT ON deal_offer_event
    FOR EACH ROW WHEN (NEW.event_type IN (
        'OfferOpened.v1','OfferCountered.v1','OfferSuperseded.v1','OfferAccepted.v1','OfferWithdrawn.v1',
        'OfferRejected.v1','OfferExpired.v1','OfferItemClaimed.v1','OfferItemChanged.v1'
    )) EXECUTE FUNCTION communication_trade_change();
