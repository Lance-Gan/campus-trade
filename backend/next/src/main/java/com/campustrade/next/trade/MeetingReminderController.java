package com.campustrade.next.trade;

import static com.campustrade.next.trade.TradeHttp.invalid;

import jakarta.servlet.http.HttpServletRequest;
import java.util.UUID;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;
import tools.jackson.databind.JsonNode;

@RestController
@RequestMapping("/api/v2/trades/{id}/meeting-reminder")
class MeetingReminderController {
    private final MeetingReminders reminders;

    MeetingReminderController(MeetingReminders reminders) {
        this.reminders = reminders;
    }

    @GetMapping
    MeetingReminders.Preference current(HttpServletRequest request, @PathVariable UUID id) {
        return reminders.read(request, id);
    }

    @PutMapping
    MeetingReminders.Preference update(HttpServletRequest request, @PathVariable UUID id, @RequestBody JsonNode body) {
        JsonNode revision = body.path("meetingRevision");
        JsonNode enabled = body.path("enabled");
        if (!body.isObject() || body.size() != 2 || !revision.isIntegralNumber() || !revision.canConvertToLong()
                || revision.asLong() < 1 || !enabled.isBoolean()) {
            throw invalid("Choose whether to receive a reminder for the current confirmed pickup.");
        }
        return reminders.update(request, id, revision.asLong(), enabled.asBoolean());
    }
}
