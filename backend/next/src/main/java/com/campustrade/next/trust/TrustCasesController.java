package com.campustrade.next.trust;

import static com.campustrade.next.trust.TrustCasesAccess.revision;

import jakarta.servlet.http.HttpServletRequest;
import java.util.List;
import java.util.UUID;
import org.springframework.web.bind.annotation.*;

@RestController
@RequestMapping("/api/v2")
class TrustCasesController {
    private final TrustCases cases;
    private final TrustCasesEvidence evidence;
    private final TrustRisk risk;

    TrustCasesController(TrustCases cases,TrustCasesEvidence evidence,TrustRisk risk) {
        this.cases=cases; this.evidence=evidence; this.risk=risk;
    }

    @GetMapping("/ops/trust-signals")
    List<TrustRisk.Signal> signals(HttpServletRequest req) { return risk.queue(req); }

    @PostMapping("/ops/trust-signals/{id}/review")
    TrustCasesAccess.Ack triage(HttpServletRequest req,@PathVariable UUID id,@RequestHeader("Idempotency-Key") String key,
            @RequestHeader("If-Match") String expected,@RequestBody TrustRisk.Disposition form) {
        TrustCasesAccess.requireVersion(revision(expected),1);
        return risk.review(req,id,key,form);
    }

    @GetMapping("/trades/{id}/trust-evidence-options")
    List<TrustCasesEvidence.Option> options(HttpServletRequest req,@PathVariable UUID id) { return evidence.options(req,id); }

    @PostMapping("/reports")
    TrustCasesAccess.Ack report(HttpServletRequest req,@RequestHeader("Idempotency-Key") String key,
            @RequestBody TrustCases.Report form) { return cases.report(req,key,form); }

    @GetMapping("/me/trust/cases")
    List<TrustCases.Summary> own(HttpServletRequest req) { return cases.own(req); }

    @GetMapping("/ops/trust-cases")
    List<TrustCases.Summary> queue(HttpServletRequest req) { return cases.queue(req); }

    @GetMapping("/cases/{id}")
    TrustCases.Detail detail(HttpServletRequest req,@PathVariable UUID id) { return cases.detail(req,id,false); }

    @GetMapping("/ops/trust-cases/{id}")
    TrustCases.Detail assigned(HttpServletRequest req,@PathVariable UUID id) { return cases.detail(req,id,true); }

    @GetMapping("/ops/trust-cases/{id}/access")
    TrustCases.AssignmentAccess assignmentAccess(HttpServletRequest req,@PathVariable UUID id) {
        return cases.assignmentAccess(req,id);
    }

    @PostMapping("/ops/trust-cases/{id}/assign")
    TrustCasesAccess.Ack assign(HttpServletRequest req,@PathVariable UUID id,@RequestHeader("Idempotency-Key") String key,
            @RequestHeader("If-Match") String expected) { return cases.assign(req,id,key,revision(expected)); }

    @PostMapping("/ops/cases/{id}/decisions")
    TrustCasesAccess.Ack decide(HttpServletRequest req,@PathVariable UUID id,@RequestHeader("Idempotency-Key") String key,
            @RequestHeader("If-Match") String expected,@RequestBody TrustCases.Finding form) {
        return cases.decide(req,id,key,revision(expected),form);
    }

    @PostMapping("/cases/{id}/appeals")
    TrustCasesAccess.Ack appeal(HttpServletRequest req,@PathVariable UUID id,@RequestHeader("Idempotency-Key") String key,
            @RequestHeader("If-Match") String expected,@RequestBody TrustCases.Appeal form) {
        return cases.appeal(req,id,key,revision(expected),form);
    }

    @PostMapping("/cases/{id}/evidence")
    TrustCasesAccess.Ack attach(HttpServletRequest req,@PathVariable UUID id,@RequestHeader("Idempotency-Key") String key,
            @RequestHeader("If-Match") String expected,@RequestBody TrustCasesEvidence.Attachment form) {
        return cases.attach(req,id,key,revision(expected),form,false);
    }

    @PostMapping("/ops/trust-cases/{id}/evidence")
    TrustCasesAccess.Ack admitTradeEvidence(HttpServletRequest req,@PathVariable UUID id,@RequestHeader("Idempotency-Key") String key,
            @RequestHeader("If-Match") String expected,@RequestBody TrustCasesEvidence.Attachment form) {
        return cases.attach(req,id,key,revision(expected),form,true);
    }
}
