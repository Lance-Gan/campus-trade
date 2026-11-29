package com.campustrade.next.communication;

import static com.campustrade.next.communication.CommunicationHttp.*;

import com.campustrade.next.catalog.PrivatePhotoResponse;
import jakarta.servlet.http.HttpServletRequest;
import java.util.List;
import java.util.UUID;
import org.springframework.http.HttpHeaders;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.multipart.MultipartFile;

@RestController
@RequestMapping("/api/v2")
class CommunicationController {
    private final Rooms rooms;
    private final RoomMedia media;
    private final Inbox inbox;

    CommunicationController(Rooms rooms, RoomMedia media, Inbox inbox) {
        this.rooms = rooms;
        this.media = media;
        this.inbox = inbox;
    }

    @PostMapping("/listings/{listing}/rooms")
    Rooms.Room start(@PathVariable UUID listing, @RequestHeader("If-Match") String revision,
                     @RequestHeader("Idempotency-Key") String receipt, HttpServletRequest request) {
        return rooms.start(listing, revision(revision), key(receipt), request);
    }

    @GetMapping("/me/rooms")
    Rooms.RoomPage list(@RequestParam(required = false) String before, @RequestParam(required = false) Integer limit,
                        HttpServletRequest request) {
        return rooms.list(before, pageSize(limit), request);
    }

    @GetMapping("/rooms/{room}")
    Rooms.Room get(@PathVariable UUID room, HttpServletRequest request) {
        return rooms.get(room, request);
    }

    @GetMapping("/rooms/{room}/messages")
    Rooms.MessagePage messages(@PathVariable UUID room, @RequestParam(required = false) String before,
                               @RequestParam(required = false) Integer limit, HttpServletRequest request) {
        return rooms.messages(room, before, pageSize(limit), request);
    }

    @PostMapping("/rooms/{room}/messages")
    Rooms.Message send(@PathVariable UUID room, @RequestBody Rooms.MessageInput input,
                       @RequestHeader("Idempotency-Key") String receipt, HttpServletRequest request) {
        return rooms.send(room, input, key(receipt), request);
    }

    @PutMapping("/rooms/{room}/read")
    Rooms.Room read(@PathVariable UUID room, @RequestBody Read input, HttpServletRequest request) {
        return rooms.read(room, input.observedMessages(), request);
    }

    @PostMapping("/rooms/{room}/hide")
    Rooms.Room hide(@PathVariable UUID room, @RequestHeader("Idempotency-Key") String receipt, HttpServletRequest request) {
        return rooms.hide(room, key(receipt), request);
    }

    @GetMapping("/rooms/{room}/presence")
    Rooms.Presence presence(@PathVariable UUID room, HttpServletRequest request) {
        return rooms.presence(room, request);
    }

    @PostMapping(value = "/rooms/{room}/media", consumes = MediaType.MULTIPART_FORM_DATA_VALUE)
    RoomMedia.Upload upload(@PathVariable UUID room, @RequestParam MultipartFile file,
                            @RequestHeader("Idempotency-Key") String receipt, HttpServletRequest request) {
        return media.upload(room, key(receipt), file, request);
    }

    @GetMapping(value = "/rooms/{room}/media/{id}", produces = MediaType.IMAGE_JPEG_VALUE)
    ResponseEntity<byte[]> media(@PathVariable UUID room, @PathVariable UUID id,
                                 @RequestParam(defaultValue = "false") boolean thumbnail,
                                 @RequestHeader(value = HttpHeaders.RANGE, required = false) String range,
                                 HttpServletRequest request) {
        return PrivatePhotoResponse.jpeg(media.read(room, id, thumbnail, request), range);
    }

    @GetMapping("/me/inbox")
    Inbox.Page inbox(@RequestParam(required = false) String before, @RequestParam(required = false) Integer limit,
                     HttpServletRequest request) {
        return inbox.list(before, pageSize(limit), request);
    }

    @PostMapping("/me/inbox/{id}/read")
    Inbox.Item readInbox(@PathVariable UUID id, @RequestHeader("Idempotency-Key") String receipt,
                         HttpServletRequest request) {
        return inbox.change(id, false, key(receipt), request);
    }

    @PostMapping("/me/inbox/{id}/archive")
    Inbox.Item archive(@PathVariable UUID id, @RequestHeader("Idempotency-Key") String receipt,
                       HttpServletRequest request) {
        return inbox.change(id, true, key(receipt), request);
    }

    @GetMapping("/sync")
    Inbox.SyncPage sync(@RequestParam(required = false) String after, @RequestParam(required = false) Integer limit,
                        HttpServletRequest request) {
        return inbox.sync(after, pageSize(limit), request);
    }

    record Read(List<Long> sequences, Long throughSequence) {
        List<Long> observedMessages() {
            if (throughSequence == null) return sequences;
            if (sequences != null) throw invalid("Provide one set of viewed message sequences.");
            return List.of(throughSequence);
        }
    }
}
