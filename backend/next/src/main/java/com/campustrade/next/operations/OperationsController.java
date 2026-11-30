package com.campustrade.next.operations;

import jakarta.servlet.http.HttpServletRequest;
import java.time.Instant;
import java.time.LocalDate;
import java.util.List;
import org.springframework.http.CacheControl;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.bind.annotation.*;

@RestController
@RequestMapping("/api/v2/ops/center")
@Transactional
class OperationsController {
    record ExportRequest(String scope, LocalDate from, LocalDate through, Instant cutoff, String purpose, String snapshotDigest) {}
    private final OperationsAccess access;
    private final OperationsReports reports;
    private final OperationsQueue desk;
    OperationsController(OperationsAccess access, OperationsReports reports, OperationsQueue desk) {
        this.access=access;
        this.reports=reports;
        this.desk=desk;
    }

    @GetMapping("/scopes")
    List<OperationsAccess.Grant> scopes(HttpServletRequest request) { return access.list(request); }

    @GetMapping("/queue")
    OperationsQueue.Queue queue(HttpServletRequest request,@RequestParam String scope,
            @RequestParam(defaultValue="all") String kind,@RequestParam(defaultValue="all") String filter,
            @RequestParam(defaultValue="0") int page, @RequestParam(defaultValue="") String q,
            @RequestParam(defaultValue="priority") String order) {
        return desk.queue(access.scoped(request,scope),kind,filter,page,q,order);
    }

    @GetMapping("/audit")
    List<OperationsQueue.Audit> audit(HttpServletRequest request,@RequestParam String scope,@RequestParam(defaultValue="0") int page) {
        return desk.audit(access.scoped(request,scope),page);
    }

    @GetMapping("/report")
    OperationsReports.Report report(HttpServletRequest request,@RequestParam String scope,@RequestParam(required=false) LocalDate from,
            @RequestParam(required=false) LocalDate through,@RequestParam(required=false) Instant cutoff,@RequestParam(required=false) LocalDate day) {
        var viewer=access.scoped(request,scope);
        viewer.require(OperationsAccess.METRICS);
        return reports.read(viewer,reports.period(from,through,cutoff),day);
    }

    @PostMapping("/export")
    ResponseEntity<byte[]> export(HttpServletRequest request,@RequestBody ExportRequest input) {
        var viewer=access.scoped(request,input.scope());
        viewer.require(OperationsAccess.METRICS);
        viewer.require(OperationsAccess.EXPORT);
        var result=reports.export(viewer,reports.period(input.from(),input.through(),input.cutoff()),input.purpose(),input.snapshotDigest());
        return ResponseEntity.ok().contentType(MediaType.parseMediaType("text/csv;charset=UTF-8")).cacheControl(CacheControl.noStore())
                .header("Content-Disposition","attachment; filename=\"campustrade-daily-activity.csv\"")
                .header("X-Export-Receipt",result.receipt().toString()).header("X-Export-SHA256",result.digest()).body(result.bytes());
    }
}
