package com.campustrade.next.trade;

import com.fasterxml.jackson.annotation.JsonInclude;
import java.time.Instant;
import java.util.List;
import java.util.UUID;
import tools.jackson.databind.JsonNode;

final class TradeData {
    private TradeData() {}

    enum Side {
        BUYER, SELLER;

        Side other() {
            return this == BUYER ? SELLER : BUYER;
        }
    }

    enum OfferState { OPEN, ACCEPTED, SUPERSEDED, REJECTED, WITHDRAWN, EXPIRED, ITEM_CHANGED, ITEM_CLAIMED }
    enum State {
        LEGACY_PENDING_CONFIRM, RESERVED, HANDOFF_REPORTED, COMPLETED, CANCELLED, EXPIRED;

        boolean hasDeadline() {
            return this == LEGACY_PENDING_CONFIRM || this == RESERVED;
        }

        boolean terminal() {
            return !hasDeadline() && this != HANDOFF_REPORTED;
        }
    }

    enum Origin { NATIVE, LEGACY }
    enum OfferAction { ACCEPT, COUNTER, REJECT, WITHDRAW }
    enum TradeAction { CANCEL, CONFIRM_LEGACY, PROPOSE_MEETING, CONFIRM_MEETING, HANDOFF, COMPLETE, OPEN_DISPUTE, ATTENDANCE, HIDE }
    enum Attendance { PRESENT, OTHER_ABSENT, UNABLE_TO_VERIFY }
    enum Issue { HANDOFF, ITEM_CONDITION, MEETUP, OTHER, ATTENDANCE_CONFLICT }
    enum Resolution { RECORD_ONLY, RESUME, COMPLETE, CANCEL }
    enum Basis { DOCUMENTED_REVIEW, VERIFIED_HANDOFF, VERIFIED_RETURN, VERIFIED_NON_HANDOFF }

    record Parties(UUID listing, UUID buyer, UUID seller) {
        Side side(UUID actor) {
            if (buyer.equals(actor)) return Side.BUYER;
            if (seller.equals(actor)) return Side.SELLER;
            throw TradeHttp.absent();
        }

        UUID other(UUID actor) {
            return side(actor) == Side.BUYER ? seller : buyer;
        }
    }

    record Listing(Parties parties, long revision, long materialRevision, String title, Long priceMinor,
                   String editorial, String availability, String scope, UUID communityId, boolean demo, boolean reserved,
                   boolean sold, boolean consumed, boolean accountsEligible, boolean campusEligible, boolean blocked,
                   Instant pickupBy, Instant now) {
        boolean hasAudience() {
            return accountsEligible && campusEligible && !blocked;
        }

        boolean hasCurrentTerms() {
            return hasAudience() && "approved".equals(editorial) && "listed".equals(availability);
        }

        boolean moderationHold() {
            return "removed".equals(editorial) || "hidden".equals(editorial);
        }

        boolean withinPickupWindow() {
            return pickupBy == null || now.isBefore(pickupBy);
        }
    }

    record Offer(UUID id, Parties parties, UUID roomId, UUID predecessorId, long number, long revision, long listingRevision,
                 long amount, String currency, Side proposer, OfferState state, String title, Instant expiresAt) {}

    record Trade(UUID id, Parties parties, UUID roomId, UUID offerId, State state, long version, Origin origin,
                 boolean disputeHold, boolean restrictionHold, Instant reservedAt, Instant deadline, Instant importAnchor,
                 Instant handoffAt, Instant receiptAt, Instant completedAt, String completionBasis, JsonNode snapshot,
                 String buyerAlias, String sellerAlias, String mediaClassification) {
        Instant hardDeadline() {
            return (origin == Origin.LEGACY ? importAnchor : reservedAt).plusSeconds(7 * 24 * 60 * 60);
        }

        boolean deadlineReached(Instant now) {
            return state.hasDeadline() && !now.isBefore(deadline);
        }

        boolean reviewEligible() {
            return state == State.COMPLETED && origin == Origin.NATIVE && "MUTUAL_RECEIPT".equals(completionBasis)
                    && handoffAt != null && receiptAt != null;
        }
    }

    record Terms(long amountMinor, Instant expiresAt, @JsonInclude(JsonInclude.Include.NON_NULL) String terms) {}
    record Appointment(UUID pickupZoneId, Instant startsAt) {}
    record Attestation(long meetingRevision, Attendance outcome) {}
    record Decision(Resolution outcome, Basis basis, String reason, String evidenceNote, Instant newDeadline) {}

    record Card(UUID id, UUID listingId, String title, long amountMinor, String currency, OfferState state, long revision,
                Side side, Instant expiresAt, UUID tradeId, Instant reservationDeadline, UUID roomId, UUID predecessorId,
                long offerNumber, Side proposerSide, Side addresseeSide, List<String> allowedActions, long listingRevision,
                State tradeState, UUID requestId, String terms) {}

    record Snapshot(String title, String condition, String defects, String scope, Long amountMinor, String currency,
                    UUID pickupZoneId, Instant availableUntil, Long listingRevision, String buyerAlias, String sellerAlias,
                    String mediaClassification, String terms, List<BundleComponent> bundleItems) {}

    record BundleComponent(String name, String defects) {}

    record Meeting(long revision, UUID pickupZoneId, String pickupZoneName, Instant startsAt, Side proposerSide,
                   String status, Instant confirmationDeadline) {}

    record Dispute(UUID id, Issue issue, String state, boolean historical, Instant openedAt, Instant reviewDueAt) {}

    record TradeView(UUID id, UUID roomId, UUID listingId, UUID offerId, Side side, State state, long version,
                     Instant reservedAt, Instant deadline, Instant hardDeadline, Origin origin, boolean disputeHold,
                     boolean restrictionHold, Instant handoffReportedAt, Instant receiptConfirmedAt, Instant completedAt,
                     boolean reviewEligible, boolean hidden, Meeting meeting, Meeting confirmedMeeting, Meeting attendanceMeeting,
                     Snapshot snapshot,
                     List<String> allowedActions, List<Dispute> disputes, UUID requestId) {}

    record Event(UUID eventId, String type, Instant occurredAt, long version) {}

    record CaseRow(UUID id, UUID tradeId, Issue issue, String state, long version, boolean historical,
                   Instant openedAt, Instant reviewDueAt, UUID assignedTo) {}

    record CaseView(UUID id, UUID tradeId, Issue issue, String state, long version, boolean historical,
                    Instant openedAt, Instant reviewDueAt, boolean assigned, boolean assignedToMe, String outcome, String basis,
                    String reason, String evidenceNote, UUID requestId) {}
}
