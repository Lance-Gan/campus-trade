package com.campustrade.next.trade;

import static com.campustrade.next.trade.TradeData.*;
import static com.campustrade.next.trade.TradeHttp.*;
import static com.campustrade.next.trade.TradeStore.*;

import java.sql.ResultSet;
import java.sql.SQLException;
import java.time.Instant;
import java.util.Map;
import java.util.UUID;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Component;

@Component
class TradeMeetings {
    private static final String ACTUAL_MEETING = """
            SELECT m.* FROM trade_meeting m WHERE m.trade_id=? AND m.confirmed_at<m.starts_at
            AND (m.status='CONFIRMED' OR (m.status='SUPERSEDED' AND m.superseded_at>m.starts_at))
            AND m.starts_at<=? AND m.starts_at+interval '48 hours'>?
            AND NOT EXISTS (SELECT 1 FROM trade_event e WHERE e.trade_id=m.trade_id AND e.occurred_at<m.starts_at
                AND e.event_type IN ('TradeCancelled.v1','TradeExpired.v1','TradeCompleted.v1'))
            """;
    private final JdbcTemplate db;
    private final TradeStore store;

    TradeMeetings(JdbcTemplate db, TradeStore store) {
        this.db = db;
        this.store = store;
    }

    record Meetings(Meeting proposed, Meeting confirmed) {
        boolean canPropose(Side side, Instant now) {
            return proposed == null || proposed.proposerSide() != side || !now.isBefore(proposed.startsAt());
        }

        boolean canConfirm(Side side, Instant now) {
            return proposed != null && proposed.proposerSide() != side && now.isBefore(proposed.startsAt());
        }
    }

    Meetings current(UUID trade) {
        var rows = db.query("""
                SELECT * FROM trade_meeting WHERE trade_id=? AND status IN ('PROPOSED','CONFIRMED')
                """, (row, number) -> meeting(row), trade);
        Meeting proposed = null;
        Meeting confirmed = null;
        for (Meeting row : rows) {
            if ("PROPOSED".equals(row.status())) proposed = row;
            else confirmed = row;
        }
        return new Meetings(proposed, confirmed);
    }

    void propose(Trade trade, Listing listing, Side side, Appointment appointment, UUID actor, UUID cause) {
        if (!current(trade.id()).canPropose(side, listing.now())) throw forbidden();
        validateTime(trade, listing.now(), appointment.startsAt());
        String zone = db.query("SELECT name FROM pickup_zone WHERE id=? AND demo=? AND community_id IS NULL",
                rows -> rows.next() ? rows.getString(1) : null, appointment.pickupZoneId(), listing.demo());
        if (zone == null) throw invalid("Choose an available public pickup area.");
        supersede(trade.id(), "PROPOSED", listing.now());
        long revision = db.queryForObject("""
                INSERT INTO trade_meeting(trade_id,revision,proposer_side,pickup_zone_id,pickup_zone_name,
                    starts_at,confirmation_deadline,proposed_at)
                VALUES (?,(SELECT coalesce(max(revision),0)+1 FROM trade_meeting WHERE trade_id=?),?,?,?,?,?,?)
                RETURNING revision
                """, Long.class, trade.id(), trade.id(), side.name(), appointment.pickupZoneId(), zone,
                timestamp(appointment.startsAt()), timestamp(earlier(appointment.startsAt().plusSeconds(7200), trade.hardDeadline())),
                timestamp(listing.now()));
        bump(trade);
        store.appendTrade(trade.id(), trade.version() + 1, "TradeAppointmentProposed.v1", actor, cause, null, listing.now(),
                Map.of("meetingRevision", revision));
    }

    void confirm(Trade trade, Listing listing, Side side, long revision, UUID actor, UUID cause) {
        Meeting pending = current(trade.id()).proposed();
        if (pending == null || pending.revision() != revision) throw conflict("This appointment proposal has changed.");
        if (pending.proposerSide() == side) throw forbidden();
        validateTime(trade, listing.now(), pending.startsAt());
        supersede(trade.id(), "CONFIRMED", listing.now());
        db.update("""
                UPDATE trade_meeting SET status='CONFIRMED',confirmed_at=? WHERE trade_id=? AND revision=?
                """, timestamp(listing.now()), trade.id(), revision);
        db.update("UPDATE trade SET deadline=?,version=version+1 WHERE id=?", timestamp(pending.confirmationDeadline()), trade.id());
        store.appendTrade(trade.id(), trade.version() + 1, "TradeAppointmentConfirmed.v1", actor, cause, null, listing.now(),
                Map.of("meetingRevision", revision));
    }

    Meeting attendanceOption(UUID trade, UUID actor, Instant now) {
        return db.query(ACTUAL_MEETING + """
                AND NOT EXISTS (SELECT 1 FROM trade_attendance a WHERE a.trade_id=m.trade_id
                    AND a.meeting_revision=m.revision AND a.attestor_id=?)
                ORDER BY m.starts_at DESC,m.revision DESC LIMIT 1
                """, rows -> rows.next() ? meeting(rows) : null, trade, timestamp(now), timestamp(now), actor);
    }

    boolean attest(Trade trade, Listing listing, Attestation statement, UUID actor, UUID cause) {
        Meeting meeting = db.query(ACTUAL_MEETING + " AND m.revision=?", rows -> rows.next() ? meeting(rows) : null,
                trade.id(), timestamp(listing.now()), timestamp(listing.now()), statement.meetingRevision());
        if (meeting == null) {
            throw conflict("Attendance can be recorded for an actual confirmed pickup within 48 hours of its start.");
        }
        Attendance previous = attendance(trade.id(), meeting.revision(), actor);
        if (previous != null) {
            if (previous != statement.outcome()) throw conflict("You already recorded attendance for this pickup.");
            return false;
        }
        UUID subject = trade.parties().other(actor);
        bump(trade);
        UUID event = store.appendTrade(trade.id(), trade.version() + 1, "MeetingAttendanceAttested.v1", actor, cause, null, listing.now(),
                Map.of("meetingRevision", meeting.revision(), "attestorId", actor, "subjectId", subject,
                        "outcome", statement.outcome(), "origin", trade.origin()));
        db.update("""
                INSERT INTO trade_attendance(trade_id,meeting_revision,attestor_id,subject_id,outcome,event_id,attested_at)
                VALUES (?,?,?,?,?,?,?)
                """, trade.id(), meeting.revision(), actor, subject, statement.outcome().name(), event, timestamp(listing.now()));
        Attendance counterpart = attendance(trade.id(), meeting.revision(), subject);
        return counterpart != null && counterpart != Attendance.UNABLE_TO_VERIFY
                && statement.outcome() != Attendance.UNABLE_TO_VERIFY
                && (statement.outcome() != Attendance.PRESENT || counterpart != Attendance.PRESENT);
    }

    private void supersede(UUID trade, String previousStatus, Instant now) {
        db.update("UPDATE trade_meeting SET status='SUPERSEDED',superseded_at=? WHERE trade_id=? AND status=?",
                timestamp(now), trade, previousStatus);
    }

    private Attendance attendance(UUID trade, long revision, UUID actor) {
        return db.query("SELECT outcome FROM trade_attendance WHERE trade_id=? AND meeting_revision=? AND attestor_id=?",
                rows -> rows.next() ? Attendance.valueOf(rows.getString(1)) : null, trade, revision, actor);
    }

    private void bump(Trade trade) {
        db.update("UPDATE trade SET version=version+1 WHERE id=?", trade.id());
    }

    private void validateTime(Trade trade, Instant now, Instant startsAt) {
        if (!startsAt.isAfter(now) || !startsAt.isBefore(trade.hardDeadline())) {
            throw invalid("Choose a future pickup strictly before the reservation cap.");
        }
        String value = trade.snapshot().path("availableUntil").asString(null);
        if (value != null && startsAt.isAfter(Instant.parse(value))) throw invalid("Choose a pickup by the agreed pickup deadline.");
    }

    private Meeting meeting(ResultSet row) throws SQLException {
        return new Meeting(row.getLong("revision"), uuid(row, "pickup_zone_id"), row.getString("pickup_zone_name"),
                instant(row, "starts_at"), Side.valueOf(row.getString("proposer_side")), row.getString("status"),
                instant(row, "confirmation_deadline"));
    }
}
