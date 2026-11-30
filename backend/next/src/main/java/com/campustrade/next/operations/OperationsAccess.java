package com.campustrade.next.operations;

import com.campustrade.next.identity.IdentityService;
import jakarta.servlet.http.HttpServletRequest;
import java.util.List;
import java.util.UUID;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Component;
import org.springframework.web.server.ResponseStatusException;

@Component
class OperationsAccess {
    static final String METRICS = "operations-metrics";
    static final String EXPORT = "operations-export";
    static final String AUDIT = "operations-audit";
    private static final String GRANTS = """
            SELECT g.community_id, coalesce(c.name,'Public marketplace') AS label, g.capability, a.demo
            FROM staff_grant g JOIN account a ON a.id=g.account_id
            LEFT JOIN community c ON c.id=g.community_id
            WHERE a.id=:actor AND a.active AND a.principal_kind='staff'
              AND g.revoked_at IS NULL AND g.expires_at>clock_timestamp()
              AND (g.community_id IS NULL OR c.demo=a.demo)
              AND g.capability IN ('operations-metrics','operations-export','operations-audit','listing-review',
                    'trust-case','trust-appeal','trade-dispute','membership-review','notice-manage','taxonomy-manage','account-contain')
            """;
    record Grant(String scope, String label, String capability, boolean demo) {}
    record Access(UUID actor, UUID community, boolean demo, List<String> capabilities) {
        void require(String capability) {
            if (!capabilities.contains(capability)) throw absent();
        }
    }
    final JdbcClient jdbc;
    final IdentityService identity;

    OperationsAccess(JdbcClient jdbc, IdentityService identity) {
        this.jdbc=jdbc;
        this.identity=identity;
    }

    private UUID actor(HttpServletRequest request) {
        UUID id=identity.requireCurrentUser(request);
        identity.lockAccounts(id);
        if (!id.equals(identity.requireCurrentUser(request))) throw new ResponseStatusException(HttpStatus.UNAUTHORIZED);
        return id;
    }

    private List<Grant> grants(UUID id) {
        return jdbc.sql(GRANTS+" ORDER BY label,g.capability").param("actor",id).query((r,n) -> {
            UUID community=r.getObject("community_id",UUID.class);
            return new Grant(community==null?"public":community.toString(),r.getString("label"),r.getString("capability"),r.getBoolean("demo"));
        }).list();
    }

    List<Grant> list(HttpServletRequest request) {
        List<Grant> result=grants(actor(request));
        if (result.isEmpty()) throw absent();
        return result;
    }

    Access scoped(HttpServletRequest request, String scope) {
        UUID id=actor(request);
        List<Grant> matches=grants(id).stream().filter(g -> g.scope().equals(scope)).toList();
        if (matches.isEmpty()) throw absent();
        return new Access(id,scope.equals("public")?null:UUID.fromString(scope),matches.getFirst().demo(),
                matches.stream().map(Grant::capability).toList());
    }

    static ResponseStatusException absent() { return new ResponseStatusException(HttpStatus.NOT_FOUND); }
    static ResponseStatusException invalid(String message) { return new ResponseStatusException(HttpStatus.BAD_REQUEST,message); }
}
