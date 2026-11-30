package com.campustrade.next.identity;

import static com.campustrade.next.identity.OpsControlAccess.*;

import jakarta.servlet.http.HttpServletRequest;
import java.util.List;
import java.util.UUID;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.bind.annotation.*;

@RestController
@RequestMapping("/api/v2")
class OpsControlsController {
    private final OpsControlAccess access;
    private final OpsNotices notices;
    private final OpsTaxonomy taxonomy;
    private final OpsContainment containment;

    OpsControlsController(OpsControlAccess access, OpsNotices notices, OpsTaxonomy taxonomy, OpsContainment containment) {
        this.access = access;
        this.notices = notices;
        this.taxonomy = taxonomy;
        this.containment = containment;
    }

    record Controls(boolean canManageNotices, boolean canManageTaxonomy, boolean canEndSessions, boolean moreNotices,
                    List<OpsNotices.Notice> notices, List<OpsTaxonomy.Category> categories, List<OpsContainment.Case> cases) {}

    @GetMapping("/community/notices")
    List<OpsNotices.Published> discover(HttpServletRequest request, @RequestParam String scope,
            @RequestParam(required=false) UUID communityId) {
        return notices.discover(request, access.community(scope, communityId));
    }

    private UUID staffCommunity(HttpServletRequest request, String scope, UUID id) {
        access.identity.requireUser(request);
        return access.community(scope, id);
    }

    @GetMapping("/ops/controls")
    @Transactional
    public Controls controls(HttpServletRequest request, @RequestParam String scope, @RequestParam(required=false) UUID communityId,
            @RequestParam(defaultValue="0") int noticePage) {
        UUID actor = access.lockViewer(request);
        UUID community = access.community(scope, communityId);
        boolean canNotice = access.identity.hasStaffScope(actor, NOTICES, community);
        boolean canTaxonomy = community == null && access.identity.hasStaffScope(actor, TAXONOMY, null);
        boolean canContain = community == null && access.identity.hasStaffScope(actor, CONTAIN, null);
        if (!(canNotice || canTaxonomy || canContain)) throw absent();
        if (noticePage < 0) throw invalid("Choose a non-negative notice page.");
        UUID target = community == null ? PUBLIC_SCOPE : community;
        if (canNotice) access.identity.auditStaffAction(actor, NOTICES, community, target, "notice-list", "EDITORIAL_REVIEW");
        if (canTaxonomy) access.identity.auditStaffAction(actor, TAXONOMY, null, target, "category-list", "TAXONOMY_REVIEW");
        if (canContain) access.identity.auditStaffAction(actor, CONTAIN, null, target, "assigned-case-list", "CASE_ACCESS_REVIEW");
        List<OpsNotices.Notice> rows = canNotice ? notices.manage(actor, community, noticePage) : List.of();
        return new Controls(canNotice, canTaxonomy, canContain, rows.size()>20, rows.stream().limit(20).toList(),
                canTaxonomy ? taxonomy.categories() : List.of(), canContain ? containment.cases(actor) : List.of());
    }

    @PostMapping("/ops/controls/notices")
    Receipt createNotice(HttpServletRequest request, @RequestParam String scope, @RequestParam(required=false) UUID communityId,
            @RequestHeader("Idempotency-Key") UUID key, @RequestBody OpsNotices.Input form) {
        return notices.save(request, staffCommunity(request, scope, communityId), null, 0, key, form);
    }

    @PatchMapping("/ops/controls/notices/{id}")
    Receipt editNotice(HttpServletRequest request, @RequestParam String scope, @RequestParam(required=false) UUID communityId,
            @PathVariable UUID id, @RequestHeader("Idempotency-Key") UUID key, @RequestHeader("If-Match") String expected,
            @RequestBody OpsNotices.Input form) {
        return notices.save(request, staffCommunity(request, scope, communityId), id, version(expected), key, form);
    }

    @PostMapping("/ops/controls/categories")
    Receipt createCategory(HttpServletRequest request, @RequestParam String scope, @RequestParam(required=false) UUID communityId,
            @RequestHeader("Idempotency-Key") UUID key, @RequestBody OpsTaxonomy.Create form) {
        return taxonomy.create(request, staffCommunity(request, scope, communityId), key, form);
    }

    @PatchMapping("/ops/controls/categories/{id}")
    Receipt editCategory(HttpServletRequest request, @RequestParam String scope, @RequestParam(required=false) UUID communityId,
            @PathVariable UUID id, @RequestHeader("Idempotency-Key") UUID key, @RequestHeader("If-Match") String expected,
            @RequestBody OpsTaxonomy.Edit form) {
        return taxonomy.edit(request, staffCommunity(request, scope, communityId), id, version(expected), key, form);
    }

    @PostMapping("/ops/controls/cases/{id}/end-sessions")
    Receipt endSessions(HttpServletRequest request, @RequestParam String scope, @RequestParam(required=false) UUID communityId,
            @PathVariable UUID id, @RequestHeader("Idempotency-Key") UUID key, @RequestHeader("If-Match") String expected,
            @RequestBody OpsContainment.Input form) {
        return containment.endSessions(request, staffCommunity(request, scope, communityId), id, version(expected), key, form);
    }
}
