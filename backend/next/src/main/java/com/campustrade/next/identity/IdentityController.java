package com.campustrade.next.identity;

import java.security.MessageDigest;
import java.util.List;
import java.util.UUID;

import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import org.springframework.http.HttpStatus;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PatchMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;

@RestController
@RequestMapping(IdentitySettings.API)
class IdentityController {
    private final IdentityService identity;
    private final BrowserSessions sessions;
    private final Credentials credentials;
    private final IdentityRateLimit rateLimit;
    private final IdentitySettings settings;

    IdentityController(IdentityService identity, BrowserSessions sessions, Credentials credentials,
                       IdentityRateLimit rateLimit, IdentitySettings settings) {
        this.identity = identity;
        this.sessions = sessions;
        this.credentials = credentials;
        this.rateLimit = rateLimit;
        this.settings = settings;
    }

    @GetMapping("/session")
    Session session(HttpServletRequest request, HttpServletResponse response) {
        BrowserSessions.Principal principal = sessions.principal(request);
        String csrf = sessions.csrf(request, response);
        UUID viewer = principal != null && MessageDigest.isEqual(IdentityToken.digest(csrf), principal.csrfHash())
                ? principal.accountId() : null;
        return payload(csrf, viewer);
    }

    @PostMapping("/session/register")
    Session register(@RequestBody Registration body, HttpServletRequest request, HttpServletResponse response) {
        String email = Credentials.email(body.email());
        rateLimit.check("register", request.getRemoteAddr(), email);
        return issued(credentials.register(email, body.password(), body.displayName(), sessions.principal(request)), response);
    }

    @PostMapping("/session/login")
    Session login(@RequestBody Login body, HttpServletRequest request, HttpServletResponse response) {
        String email = Credentials.email(body.email());
        rateLimit.check("login", request.getRemoteAddr(), email);
        return issued(credentials.login(email, body.password(), sessions.principal(request)), response);
    }

    @PostMapping("/session/demo")
    Session demo(@RequestBody Demo body, HttpServletRequest request, HttpServletResponse response) {
        rateLimit.check("demo", request.getRemoteAddr(), null);
        return issued(credentials.demo(body.role(), sessions.principal(request)), response);
    }

    @PostMapping("/session/logout")
    Session logout(HttpServletRequest request, HttpServletResponse response) {
        sessions.revoke(sessions.principal(request), false);
        return anonymous(response);
    }

    @PostMapping("/session/logout-all")
    Session logoutAll(HttpServletRequest request, HttpServletResponse response) {
        identity.requireUser(request);
        sessions.revoke(sessions.principal(request), true);
        return anonymous(response);
    }

    @PostMapping("/session/recovery-code")
    Credentials.RecoveryCode recoveryCode(HttpServletRequest request) {
        UUID actor = identity.requireUser(request);
        rateLimit.check("recovery-code", request.getRemoteAddr(), actor.toString());
        return credentials.createRecovery(actor);
    }

    @PostMapping("/session/recover")
    Session recover(@RequestBody Recovery body, HttpServletRequest request, HttpServletResponse response) {
        rateLimit.check("recover", request.getRemoteAddr(), null);
        credentials.recover(body.code(), body.password());
        sessions.revoke(sessions.principal(request), false);
        return anonymous(response);
    }

    @PostMapping("/session/disable")
    Session disable(HttpServletRequest request, HttpServletResponse response) {
        credentials.disable(identity.requireUser(request));
        return anonymous(response);
    }

    @GetMapping("/communities")
    List<IdentityService.Community> communities() {
        return identity.communities();
    }

    @GetMapping("/memberships")
    List<IdentityService.Membership> memberships(HttpServletRequest request) {
        return identity.memberships(identity.requireUser(request), false);
    }

    @PostMapping("/memberships/{communityId}")
    List<IdentityService.Membership> requestMembership(@PathVariable UUID communityId, HttpServletRequest request) {
        UUID actor = identity.requireUser(request);
        rateLimit.check("membership-request", request.getRemoteAddr(), actor.toString());
        return identity.requestMembership(actor, communityId);
    }

    @GetMapping("/staff/memberships/{communityId}")
    List<IdentityService.MembershipReview> membershipQueue(@PathVariable UUID communityId, HttpServletRequest request) {
        return identity.membershipQueue(identity.requireUser(request), communityId);
    }

    @PostMapping("/staff/memberships/{communityId}/{accountId}")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    void reviewMembership(@PathVariable UUID communityId, @PathVariable UUID accountId, @RequestBody Review body,
                          HttpServletRequest request) {
        identity.reviewMembership(identity.requireUser(request), communityId, accountId, body.action(), body.durationDays());
    }

    @GetMapping("/profiles/{accountId}")
    IdentityService.Profile profile(@PathVariable UUID accountId, HttpServletRequest request) {
        return identity.profile(identity.viewer(request), accountId);
    }

    @PatchMapping("/profile")
    Session patchProfile(@RequestBody ProfileChange body, HttpServletRequest request, HttpServletResponse response) {
        identity.updateProfile(identity.requireUser(request), body.displayName());
        return session(request, response);
    }

    @GetMapping("/blocks")
    List<IdentityService.Block> blocks(HttpServletRequest request) {
        return identity.blocks(identity.requireUser(request));
    }

    @PutMapping("/blocks/{accountId}")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    void block(@PathVariable UUID accountId, HttpServletRequest request) {
        identity.setBlock(identity.requireUser(request), accountId, true);
    }

    @DeleteMapping("/blocks/{accountId}")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    void unblock(@PathVariable UUID accountId, HttpServletRequest request) {
        identity.setBlock(identity.requireUser(request), accountId, false);
    }

    private Session issued(BrowserSessions.Issued issued, HttpServletResponse response) {
        sessions.set(response, issued);
        return payload(issued.csrf(), issued.accountId());
    }

    private Session anonymous(HttpServletResponse response) {
        return payload(sessions.clear(response), null);
    }

    private Session payload(String csrf, UUID actor) {
        IdentityService.Viewer viewer = actor == null ? null : identity.viewerSummary(actor);
        return new Session(csrf, viewer, settings.demo);
    }

    record Session(String csrfToken, IdentityService.Viewer viewer, boolean demoEnabled) {}
    record Registration(String email, String password, String displayName) {}
    record Login(String email, String password) {}
    record Demo(String role) {}
    record Recovery(String code, String password) {}
    record ProfileChange(String displayName) {}
    record Review(String action, Integer durationDays) {}
}
