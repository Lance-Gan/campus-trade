package com.campustrade.next.identity;

import java.time.OffsetDateTime;
import java.util.Map;
import java.util.UUID;

import org.springframework.boot.ApplicationArguments;
import org.springframework.boot.ApplicationRunner;
import org.springframework.core.env.Environment;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Component;
import org.springframework.transaction.annotation.Transactional;

@Component
class DemoIdentities implements ApplicationRunner {
    private static final UUID CAMPUS = UUID.fromString("00000000-0000-4000-8000-000000000101");
    private static final UUID OTHER_CAMPUS = UUID.fromString("00000000-0000-4000-8000-000000000102");
    private static final Map<String, UUID> DEMO_ACCOUNTS = Map.of(
            "buyer", UUID.fromString("00000000-0000-4000-8000-000000000001"),
            "seller", UUID.fromString("00000000-0000-4000-8000-000000000002"),
            "moderator", UUID.fromString("00000000-0000-4000-8000-000000000003"),
            "outsider", UUID.fromString("00000000-0000-4000-8000-000000000004"),
            "appeal-reviewer", UUID.fromString("00000000-0000-4000-8000-000000000005")
    );
    private final IdentitySettings settings;
    private final Credentials credentials;
    private final Environment environment;
    private final JdbcClient jdbc;

    DemoIdentities(IdentitySettings settings, Credentials credentials, Environment environment, JdbcClient jdbc) {
        this.settings = settings;
        this.credentials = credentials;
        this.environment = environment;
        this.jdbc = jdbc;
    }

    static UUID account(String role) {
        if (role == null || role.equals("outsider")) {
            return null;
        }
        return DEMO_ACCOUNTS.get(role);
    }

    @Override
    @Transactional
    public void run(ApplicationArguments args) {
        boolean provision = environment.getProperty("CTNEXT_OPERATOR_PROVISION", Boolean.class, false);
        if (provision) {
            provisionOperator();
        }
        if (settings.demo) {
            seedDemo();
        }
    }

    private void seedDemo() {
        String password = environment.getRequiredProperty("CTNEXT_DEMO_PASSWORD");
        community(CAMPUS, "Southbank Campus");
        community(OTHER_CAMPUS, "Northbank Campus");
        seedAccount("buyer", "Maya Chen", CAMPUS, password);
        seedAccount("seller", "Sam Rivera", CAMPUS, password);
        seedAccount("moderator", "Alex Morgan", null, password);
        seedAccount("outsider", "Jordan Reed", OTHER_CAMPUS, password);
        seedAccount("appeal-reviewer", "Taylor Brooks", null, password);
        UUID moderator = DEMO_ACCOUNTS.get("moderator");
        grant(moderator, "listing-review", null, null);
        grant(moderator, "listing-review", CAMPUS, null);
        grant(moderator, "membership-review", CAMPUS, null);
        for (String capability : java.util.List.of("operations-metrics", "operations-export", "operations-audit", "notice-manage")) {
            grant(moderator, capability, null, null);
            grant(moderator, capability, CAMPUS, null);
        }
        grant(moderator, "taxonomy-manage", null, null);
        grant(moderator, "account-contain", null, null);
        for (String capability : java.util.List.of("trade-dispute", "trade-dispute-duty", "trade-dispute-lead")) {
            grant(moderator, capability, null, null);
            grant(moderator, capability, CAMPUS, null);
        }
        for (String role : java.util.List.of("moderator", "appeal-reviewer")) {
            for (UUID scope : java.util.Arrays.asList(null, CAMPUS)) {
                grant(DEMO_ACCOUNTS.get(role), "trust-appeal", scope, null);
            }
        }
        grant(moderator, "trust-case", null, null);
        grant(moderator, "trust-case", CAMPUS, null);
    }

    private void community(UUID id, String name) {
        jdbc.sql("""
                INSERT INTO community (id, name, kind, demo) VALUES (:id, :name, 'campus', true)
                ON CONFLICT (id) DO NOTHING
                """).param("id", id).param("name", name).update();
    }

    private void seedAccount(String role, String alias, UUID community, String password) {
        UUID id = DEMO_ACCOUNTS.get(role);
        boolean staff = role.equals("moderator") || role.equals("appeal-reviewer");
        int inserted = jdbc.sql("""
                INSERT INTO account(id, display_name, demo, principal_kind)
                VALUES (:id, :name, true, :kind) ON CONFLICT (id) DO NOTHING
                """).param("id", id).param("name", alias).param("kind", staff ? "staff" : "member").update();
        if (inserted == 0) {
            return;
        }
        insertCredential(id, role + "@demo.invalid", password);
        if (community != null) {
            jdbc.sql("""
                    INSERT INTO membership(account_id, community_id, status, evidence_class, evidence_source,
                        issued_at, expires_at)
                    VALUES (:id,:community,'active','demo_affiliation','synthetic_fixture',
                        statement_timestamp(),statement_timestamp() + INTERVAL '365 days')
                    """).param("id", id).param("community", community).update();
        }
    }

    private void provisionOperator() {
        if (settings.demo) {
            throw new IllegalStateException("Operator provisioning requires a non-demo environment");
        }
        String scope = environment.getRequiredProperty("CTNEXT_OPERATOR_SCOPE");
        String communitySetting = environment.getRequiredProperty("CTNEXT_OPERATOR_COMMUNITY");
        if (!java.util.Set.of("listing-review", "membership-review", "trade-dispute",
                "trade-dispute-duty", "trade-dispute-lead", "trust-case", "trust-appeal",
                "operations-metrics", "operations-export", "operations-audit", "notice-manage", "taxonomy-manage", "account-contain").contains(scope)) {
            throw new IllegalArgumentException("Unknown local operator capability");
        }
        UUID community = "public".equals(communitySetting) ? null : UUID.fromString(communitySetting);
        if ((community == null && "membership-review".equals(scope)) || (community != null && (java.util.Set.of("taxonomy-manage", "account-contain").contains(scope) || !liveCommunity(community)))) {
            throw new IllegalArgumentException("Operator capability requires an existing eligible scope");
        }
        OffsetDateTime expires = OffsetDateTime.parse(environment.getRequiredProperty("CTNEXT_OPERATOR_EXPIRES_AT"));
        OffsetDateTime now = OffsetDateTime.now();
        if (!expires.isAfter(now) || expires.isAfter(now.plusDays(30))) {
            throw new IllegalArgumentException("Operator grant expiry must be within 30 days");
        }
        String email = Credentials.email(environment.getRequiredProperty("CTNEXT_OPERATOR_EMAIL"));
        UUID account = jdbc.sql("""
                SELECT a.id FROM credential c JOIN account a ON a.id = c.account_id
                WHERE c.email = :email AND a.principal_kind = 'staff' AND NOT a.demo AND a.active FOR UPDATE OF a
                """).param("email", email).query(UUID.class).optional().orElse(null);
        if (account == null) {
            account = UUID.randomUUID();
            jdbc.sql("""
                    INSERT INTO account(id, display_name, principal_kind) VALUES (:id, 'Local moderator', 'staff')
                    """).param("id", account).update();
            insertCredential(account, email, environment.getRequiredProperty("CTNEXT_OPERATOR_PASSWORD"));
        }
        grant(account, scope, community, expires);
    }

    private boolean liveCommunity(UUID id) {
        return jdbc.sql("SELECT EXISTS (SELECT FROM community WHERE id = :id AND NOT demo)")
                .param("id", id).query(Boolean.class).single();
    }

    private void insertCredential(UUID id, String email, String password) {
        int inserted = jdbc.sql("""
                INSERT INTO credential(account_id, email, password_hash) VALUES (:id, :email, :hash)
                ON CONFLICT (email) DO NOTHING
                """).param("id", id).param("email", email).param("hash", credentials.encode(password)).update();
        if (inserted == 0) {
            throw new IllegalStateException("Provisioned identity overlaps an existing credential");
        }
    }

    private void grant(UUID id, String capability, UUID community, OffsetDateTime expiry) {
        jdbc.sql("""
                INSERT INTO staff_grant(account_id, capability, community_id, expires_at)
                SELECT a.id, :capability, :community,
                    COALESCE(CAST(:expiry AS timestamptz), statement_timestamp() + INTERVAL '365 days')
                FROM account a
                WHERE a.id = :id AND a.demo = :demo AND a.active AND a.principal_kind = 'staff'
                ON CONFLICT (account_id, capability, community_id) DO NOTHING
                """).param("id", id).param("capability", capability).param("community", community).param("expiry", expiry)
                .param("demo", settings.demo).update();
    }
}
