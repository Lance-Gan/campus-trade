package com.campustrade.next.identity;

import static org.assertj.core.api.Assertions.assertThat;

import java.net.CookieManager;
import java.net.CookiePolicy;
import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.net.http.WebSocket;
import java.net.http.WebSocketHandshakeException;
import java.nio.charset.StandardCharsets;
import java.time.Duration;
import java.util.UUID;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.ExecutionException;
import java.util.concurrent.TimeUnit;

import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.condition.EnabledIfEnvironmentVariable;

import static org.junit.jupiter.api.Assertions.assertThrows;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;

/** Wire-level regression for the isolated ctnext-test fixture stack. */
@EnabledIfEnvironmentVariable(named = "CTNEXT_IDENTITY_TEST_ORIGIN", matches = "http://127\\.0\\.0\\.1:25173")
class IdentityBrowserContractTest {
    private static final String ORIGIN = "http://127.0.0.1:25173";
    private static final String CAMPUS = "00000000-0000-4000-8000-000000000101";
    private static final String OTHER_CAMPUS = "00000000-0000-4000-8000-000000000102";
    private static final String PASSWORD = "synthetic test passphrase";
    private static final String NEW_PASSWORD = "synthetic replacement passphrase";
    private static final JsonMapper JSON = new JsonMapper();

    @Test
    void requiresExactOriginAndCsrfAndClosesRevokedTabs() throws Exception {
        try (Browser browser = new Browser()) {
            JsonNode guest = browser.getSession();
            assertThat(guest.get("viewer").isNull()).isTrue();
            assertThat(guest.get("demoEnabled").asBoolean()).isTrue();
            assertThat(browser.request("POST", "/session/demo", "{\"role\":\"buyer\"}", ORIGIN, null).statusCode())
                    .isEqualTo(403);
            assertThat(browser.request("POST", "/session/demo", "{\"role\":\"buyer\"}", null, browser.csrf).statusCode())
                    .isEqualTo(403);
            assertThat(browser.request("POST", "/session/demo", "{\"role\":\"buyer\"}", "", browser.csrf).statusCode())
                    .isEqualTo(403);
            assertThat(browser.request("POST", "/session/demo", "{\"role\":\"buyer\"}",
                    "http://localhost:25173", browser.csrf).statusCode()).isEqualTo(403);
            browser.assertSocketDenied(ORIGIN, 401);
            String originalCsrf = browser.csrf;

            browser.loginDemo("buyer");
            browser.assertSocketDenied(null, 403);
            browser.assertSocketDenied("http://localhost:25173", 403);
            assertThat(browser.csrf).isNotEqualTo(originalCsrf);
            assertThat(browser.request("POST", "/session/logout", "{}", ORIGIN, originalCsrf).statusCode()).isEqualTo(403);
            String oldCookies = browser.cookies.getCookieStore().getCookies().stream()
                    .map(cookie -> cookie.getName() + "=" + cookie.getValue())
                    .reduce((first, second) -> first + "; " + second).orElseThrow();
            try (Connected tabOne = browser.connect(); Connected tabTwo = browser.connect()) {
                browser.writeSession("/session/logout", "{}");
                assertThat(tabOne.closed.get(5, TimeUnit.SECONDS)).isEqualTo(1008);
                assertThat(tabTwo.closed.get(5, TimeUnit.SECONDS)).isEqualTo(1008);
            }
            browser.assertSocketDenied(ORIGIN, 401);
            // Replaying the exact former cookie pair cannot resurrect the session.
            try (HttpClient replay = HttpClient.newHttpClient()) {
                HttpRequest request = HttpRequest.newBuilder(uri("/session"))
                        .header("Cookie", oldCookies).GET().build();
                var afterLogout = replay.send(request, HttpResponse.BodyHandlers.ofString());
                assertThat(afterLogout.headers().allValues("Set-Cookie")).noneMatch(
                        header -> header.contains("CTNEXT_SESSION=") || header.contains("CTNEXT_CSRF="));
                JsonNode expired = body(afterLogout, 200);
                assertThat(expired.get("viewer").isNull()).isTrue();
            }
        }
    }

    @Test
    void incompleteBrowserCookiePairsStayAnonymousUntilFreshLogin() throws Exception {
        try (Browser member = new Browser()) {
            String email = UUID.randomUUID() + "@test.invalid";
            String id = member.register(email);
            for (boolean missing : new boolean[] {true, false}) {
                var jar = member.cookies.getCookieStore();
                var binding = jar.getCookies().stream().filter(c -> c.getName().equals("CTNEXT_CSRF")).findFirst().orElseThrow();
                jar.remove(uri("/session"), binding);
                if (!missing) {
                    binding.setValue(IdentityToken.create());
                    jar.add(uri("/session"), binding);
                }
                assertThat(member.getSession().get("viewer").isNull()).isTrue();
                assertThat(member.get("/memberships").statusCode()).isEqualTo(401);
                assertThat(member.write("/memberships/" + CAMPUS, "{}").statusCode()).isEqualTo(403);
                member.assertSocketDenied(ORIGIN, 401);
                var signedIn = member.writeSession("/session/login", "{\"email\":\"" + email + "\",\"password\":\"" + PASSWORD + "\"}");
                assertThat(signedIn.get("viewer").get("id").asString()).isEqualTo(id);
            }
        }
    }

    @Test
    @EnabledIfEnvironmentVariable(named = "CTNEXT_IDENTITY_EXPIRY_TEST_DB", matches = "ctnext-test-db-1")
    void absoluteExpirationClosesAnExistingConnectionAndRejectsReconnect() throws Exception {
        try (Browser browser = new Browser()) {
            UUID account = UUID.fromString(browser.register());
            try (Connected tab = browser.connect()) {
                String container = "ctnext-test-db-1";
                String label = command("docker", "inspect", "--format",
                        "{{index .Config.Labels \"com.docker.compose.project\"}}/{{index .Config.Labels \"com.docker.compose.service\"}}",
                        container).strip();
                assertThat(label).isEqualTo("ctnext-test/db");
                String changed = command("docker", "exec", container, "psql", "-XAtq", "-v", "ON_ERROR_STOP=1",
                        "-U", "postgres", "-d", "ctnext_test", "-c", """
                            WITH expired AS (
                                UPDATE identity_session s SET expires_at = statement_timestamp() - INTERVAL '1 second'
                                FROM account a WHERE a.id = s.account_id AND a.demo AND a.principal_kind = 'member'
                                    AND a.id = '%s' AND s.revoked_at IS NULL RETURNING s.token_hash
                            ) SELECT count(*) FROM expired
                            """.formatted(account));
                assertThat(changed.strip()).isEqualTo("1");
                assertThat(tab.closed.get(5, TimeUnit.SECONDS)).isEqualTo(1008);
            }
            assertThat(browser.getSession().get("viewer").isNull()).isTrue();
            browser.assertSocketDenied(ORIGIN, 401);
        }
    }

    private static String command(String... args) throws Exception {
        Process process = new ProcessBuilder(args).redirectErrorStream(true).start();
        if (!process.waitFor(8, TimeUnit.SECONDS)) {
            process.destroyForcibly();
            throw new AssertionError("Test database command timed out");
        }
        String result = new String(process.getInputStream().readAllBytes(), StandardCharsets.UTF_8);
        assertThat(process.exitValue()).as("Test database command completed: %s", result).isZero();
        return result;
    }

    @Test
    void grantsDemoEvidenceOnlyWithinAssignedCampusAndClosesAffectedConnection() throws Exception {
        try (Browser member = new Browser(); Browser moderator = new Browser()) {
            String email = UUID.randomUUID() + "@test.invalid";
            String accountId = member.register(email);
            assertThat(member.getSession().get("viewer").get("memberships").isEmpty()).isTrue();
            JsonNode memberships = body(member.write("/memberships/" + CAMPUS, "{}"), 200);
            assertThat(memberships.get(0).get("status").asString()).isEqualTo("requested");
            assertThat(memberships.get(0).get("evidenceClass").isNull()).isTrue();
            body(member.write("/memberships/" + OTHER_CAMPUS, "{}"), 200);

            moderator.getSession();
            moderator.loginDemo("moderator");
            String path = "/staff/memberships/";
            String grant = "{\"action\":\"approve\",\"durationDays\":1}";
            assertThat(member.get(path + CAMPUS).statusCode()).isEqualTo(404);
            assertThat(moderator.get(path + OTHER_CAMPUS).statusCode()).isEqualTo(404);
            assertThat(moderator.write(path + OTHER_CAMPUS + "/" + accountId, grant).statusCode()).isEqualTo(404);

            try (Connected tab = member.connect()) {
                assertThat(moderator.write(path + CAMPUS + "/" + accountId, grant).statusCode()).isEqualTo(204);
                assertThat(tab.closed.get(5, TimeUnit.SECONDS)).isEqualTo(1008);
            }
            assertThat(member.getSession().get("viewer").isNull()).isTrue();
            member.writeSession("/session/login", "{\"email\":\"" + email + "\",\"password\":\"" + PASSWORD + "\"}");
            JsonNode proof = member.getSession().get("viewer").get("memberships").get(0);
            assertThat(proof.get("evidenceClass").asString()).isEqualTo("demo_affiliation");
            assertThat(proof.get("communityId").asString()).isEqualTo(CAMPUS);

            try (Connected tab = member.connect()) {
                assertThat(moderator.write(path + CAMPUS + "/" + accountId, "{\"action\":\"revoke\"}").statusCode())
                        .isEqualTo(204);
                assertThat(tab.closed.get(5, TimeUnit.SECONDS)).isEqualTo(1008);
            }
            assertThat(member.getSession().get("viewer").get("memberships").isEmpty()).isTrue();
        }
    }

    @Test
    void blockIsMutualAndRecoveryIsSingleUseAndInvalidatesOtherContexts() throws Exception {
        try (Browser first = new Browser(); Browser second = new Browser(); Browser otherTab = new Browser();
                Browser anonymous = new Browser()) {
            String email = UUID.randomUUID() + "@test.invalid";
            String accountId = first.register(email);
            String otherId = second.register();
            otherTab.getSession();
            otherTab.writeSession("/session/login", login(email, PASSWORD));
            assertThat(first.get("/profiles/" + otherId).statusCode()).isEqualTo(200);
            assertThat(first.request("PUT", "/blocks/" + otherId, null, ORIGIN, first.csrf).statusCode()).isEqualTo(204);
            assertThat(first.get("/profiles/" + otherId).statusCode()).isEqualTo(404);
            assertThat(second.get("/profiles/" + accountId).statusCode()).isEqualTo(404);
            assertThat(first.request("DELETE", "/blocks/" + otherId, null, ORIGIN, first.csrf).statusCode())
                    .isEqualTo(204);
            assertThat(second.get("/profiles/" + accountId).statusCode()).isEqualTo(200);

            String code = body(first.write("/session/recovery-code", "{}"), 200).get("code").asString();
            anonymous.getSession();
            String reset = "{\"code\":\"" + code + "\",\"password\":\"" + NEW_PASSWORD + "\"}";
            try (Connected tab = otherTab.connect()) {
                anonymous.writeSession("/session/recover", reset);
                assertThat(tab.closed.get(5, TimeUnit.SECONDS)).isEqualTo(1008);
            }
            assertThat(first.getSession().get("viewer").isNull()).isTrue();
            assertThat(otherTab.getSession().get("viewer").isNull()).isTrue();
            assertThat(anonymous.write("/session/recover", reset).statusCode()).isEqualTo(400);
            assertThat(anonymous.write("/session/login", login(email, PASSWORD)).statusCode()).isEqualTo(401);
            anonymous.writeSession("/session/login", login(email, NEW_PASSWORD));
            try (Connected tab = anonymous.connect()) {
                anonymous.writeSession("/session/disable", "{}");
                assertThat(tab.closed.get(5, TimeUnit.SECONDS)).isEqualTo(1008);
            }
            assertThat(second.get("/profiles/" + accountId).statusCode()).isEqualTo(404);
            assertThat(anonymous.write("/session/login", login(email, NEW_PASSWORD)).statusCode()).isEqualTo(401);
        }
    }

    private static String login(String email, String password) {
        return "{\"email\":\"" + email + "\",\"password\":\"" + password + "\"}";
    }

    private static JsonNode body(HttpResponse<String> response, int status) {
        assertThat(response.statusCode()).as("HTTP method %s at %s", response.request().method(), response.uri())
                .isEqualTo(status);
        return JSON.readTree(response.body());
    }

    private static URI uri(String path) {
        return URI.create(ORIGIN + "/api/v2" + path);
    }

    private static final class Browser implements AutoCloseable {
        final CookieManager cookies = new CookieManager(null, CookiePolicy.ACCEPT_ORIGINAL_SERVER);
        final HttpClient client = HttpClient.newBuilder().cookieHandler(cookies).connectTimeout(Duration.ofSeconds(5)).build();
        String csrf;

        JsonNode getSession() throws Exception {
            return session(body(get("/session"), 200));
        }

        JsonNode writeSession(String path, String requestBody) throws Exception {
            return session(body(write(path, requestBody), 200));
        }

        void loginDemo(String role) throws Exception {
            writeSession("/session/demo", "{\"role\":\"" + role + "\"}");
        }

        String register() throws Exception {
            return register(UUID.randomUUID() + "@test.invalid");
        }

        String register(String email) throws Exception {
            getSession();
            JsonNode response = writeSession("/session/register",
                    "{\"email\":\"" + email + "\",\"password\":\"" + PASSWORD + "\",\"displayName\":\"Fixture member\"}");
            return response.get("viewer").get("id").asString();
        }

        private JsonNode session(JsonNode body) {
            csrf = body.get("csrfToken").asString();
            return body;
        }

        HttpResponse<String> get(String path) throws Exception {
            return request("GET", path, null, null, null);
        }

        HttpResponse<String> write(String path, String body) throws Exception {
            return request("POST", path, body, ORIGIN, csrf);
        }

        HttpResponse<String> request(String method, String path, String body, String origin, String csrfHeader)
                throws Exception {
            HttpRequest.Builder builder = HttpRequest.newBuilder(uri(path)).timeout(Duration.ofSeconds(8));
            if (origin != null) {
                builder.header("Origin", origin);
            }
            if (csrfHeader != null) {
                builder.header("X-CSRF-Token", csrfHeader);
            }
            if (body != null) {
                builder.header("Content-Type", "application/json");
            }
            HttpRequest request = builder.method(method, body == null ? HttpRequest.BodyPublishers.noBody()
                    : HttpRequest.BodyPublishers.ofString(body)).build();
            return client.send(request, HttpResponse.BodyHandlers.ofString());
        }

        Connected connect() throws Exception {
            Connected listener = new Connected();
            listener.socket = openSocket(ORIGIN, listener).get(5, TimeUnit.SECONDS);
            assertThat(listener.message.get(5, TimeUnit.SECONDS)).isEqualTo("{\"type\":\"connected\"}");
            return listener;
        }

        void assertSocketDenied(String origin, int status) {
            ExecutionException error = assertThrows(ExecutionException.class,
                    () -> openSocket(origin, new Connected()).get(5, TimeUnit.SECONDS));
            assertThat(error.getCause()).isInstanceOfSatisfying(WebSocketHandshakeException.class,
                    failure -> assertThat(failure.getResponse().statusCode()).isEqualTo(status));
        }

        private CompletableFuture<WebSocket> openSocket(String origin, Connected listener) {
            WebSocket.Builder builder = client.newWebSocketBuilder().connectTimeout(Duration.ofSeconds(5));
            if (origin != null) {
                builder.header("Origin", origin);
            }
            return builder.buildAsync(URI.create(ORIGIN.replace("http://", "ws://") + "/api/v2/live"), listener);
        }

        @Override
        public void close() {
            client.close();
        }
    }

    private static final class Connected implements WebSocket.Listener, AutoCloseable {
        final CompletableFuture<String> message = new CompletableFuture<>();
        final CompletableFuture<Integer> closed = new CompletableFuture<>();
        private WebSocket socket;

        @Override
        public void onOpen(WebSocket webSocket) {
            webSocket.request(1);
        }

        @Override
        public CompletableFuture<?> onText(WebSocket webSocket, CharSequence data, boolean last) {
            if (last) {
                message.complete(data.toString());
            }
            webSocket.request(1);
            return CompletableFuture.completedFuture(null);
        }

        @Override
        public CompletableFuture<?> onClose(WebSocket webSocket, int statusCode, String reason) {
            closed.complete(statusCode);
            return CompletableFuture.completedFuture(null);
        }

        @Override
        public void onError(WebSocket webSocket, Throwable error) {
            message.completeExceptionally(error);
            closed.completeExceptionally(error);
        }

        @Override
        public void close() {
            socket.abort();
        }
    }
}
