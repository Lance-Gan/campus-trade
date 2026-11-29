package com.campustrade.next.catalog;

import com.campustrade.next.identity.IdentityService;
import jakarta.servlet.http.HttpServletRequest;
import java.util.UUID;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Component;
import org.springframework.web.server.ResponseStatusException;

@Component
class CatalogActor {
    private final IdentityService identity;
    private final HttpServletRequest request;

    CatalogActor(IdentityService identity, HttpServletRequest request) {
        this.identity = identity;
        this.request = request;
    }

    void lock(UUID actor, UUID... related) {
        UUID[] accounts = new UUID[related.length + 1];
        accounts[0] = actor;
        System.arraycopy(related, 0, accounts, 1, related.length);
        identity.lockAccounts(accounts);
        requireCurrent(actor);
    }

    void requireCurrent(UUID actor) {
        if (!actor.equals(identity.requireCurrentUser(request))) throw new ResponseStatusException(HttpStatus.UNAUTHORIZED);
    }
}
