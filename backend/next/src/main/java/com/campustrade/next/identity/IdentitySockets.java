package com.campustrade.next.identity;

import java.io.IOException;
import java.util.Map;
import java.util.Objects;
import java.util.UUID;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.TimeUnit;

import org.springframework.context.annotation.Configuration;
import org.springframework.http.HttpHeaders;
import org.springframework.http.HttpStatus;
import org.springframework.http.server.ServerHttpRequest;
import org.springframework.http.server.ServerHttpResponse;
import org.springframework.http.server.ServletServerHttpRequest;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.scheduling.annotation.EnableScheduling;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;
import org.springframework.transaction.event.TransactionalEventListener;
import org.springframework.web.socket.CloseStatus;
import org.springframework.web.socket.PingMessage;
import org.springframework.web.socket.PongMessage;
import org.springframework.web.socket.TextMessage;
import org.springframework.web.socket.WebSocketHandler;
import org.springframework.web.socket.WebSocketSession;
import org.springframework.web.socket.config.annotation.EnableWebSocket;
import org.springframework.web.socket.config.annotation.WebSocketConfigurer;
import org.springframework.web.socket.config.annotation.WebSocketHandlerRegistry;
import org.springframework.web.socket.handler.TextWebSocketHandler;
import org.springframework.web.socket.handler.ConcurrentWebSocketSessionDecorator;
import org.springframework.web.socket.server.HandshakeInterceptor;

@Configuration(proxyBeanMethods = false)
@EnableScheduling
@EnableWebSocket
public class IdentitySockets implements WebSocketConfigurer {
    private final LiveSessions handler;
    private final BrowserSessions sessions;
    private final IdentityService identity;
    private final IdentitySettings settings;

    IdentitySockets(LiveSessions handler, BrowserSessions sessions, IdentityService identity, IdentitySettings settings) {
        this.handler = handler;
        this.sessions = sessions;
        this.identity = identity;
        this.settings = settings;
    }

    public String policyStamp(UUID account) {
        return identity.scopeStamp(account);
    }

    public boolean online(UUID account) {
        return handler.online(account);
    }

    /** Sends only an invalidation hint. The recipient reloads authorized changes through HTTP. */
    public void hintChanges(UUID recipient) {
        handler.hint(recipient);
    }

    @Override
    public void registerWebSocketHandlers(WebSocketHandlerRegistry registry) {
        registry.addHandler(handler, IdentitySettings.LIVE).setAllowedOrigins(settings.origin)
                .addInterceptors(new HandshakeInterceptor() {
                    @Override
                    public boolean beforeHandshake(ServerHttpRequest request, ServerHttpResponse response,
                                                   WebSocketHandler handler, Map<String, Object> attributes) {
                        if (!settings.origin.equals(request.getHeaders().getFirst(HttpHeaders.ORIGIN))
                                || !(request instanceof ServletServerHttpRequest servlet)) {
                            response.setStatusCode(HttpStatus.FORBIDDEN);
                            return false;
                        }
                        BrowserSessions.Principal principal = sessions.fromCookie(servlet.getServletRequest(), false);
                        if (principal == null) {
                            response.setStatusCode(HttpStatus.UNAUTHORIZED);
                            return false;
                        }
                        String stamp = identity.scopeStamp(principal.accountId());
                        if (stamp == null) {
                            response.setStatusCode(HttpStatus.UNAUTHORIZED);
                            return false;
                        }
                        attributes.put(LiveSessions.POLICY, new LiveSessions.Policy(principal, stamp));
                        return true;
                    }

                    @Override
                    public void afterHandshake(ServerHttpRequest request, ServerHttpResponse response,
                                               WebSocketHandler handler, Exception exception) {
                    }
                });
    }
}

@Component
class LiveSessions extends TextWebSocketHandler {
    static final String POLICY = LiveSessions.class.getName() + ".policy";
    private static final long PRESENCE_TTL = TimeUnit.SECONDS.toNanos(65);
    private final BrowserSessions sessions;
    private final IdentityService identity;
    private final JdbcClient jdbc;
    private final Map<String, Connection> connections = new ConcurrentHashMap<>();

    LiveSessions(BrowserSessions sessions, IdentityService identity, JdbcClient jdbc) {
        this.sessions = sessions;
        this.identity = identity;
        this.jdbc = jdbc;
    }

    @Override
    public void afterConnectionEstablished(WebSocketSession socket) throws IOException {
        socket.setTextMessageSizeLimit(256);
        socket.setBinaryMessageSizeLimit(256);
        Policy policy = (Policy) socket.getAttributes().get(POLICY);
        WebSocketSession outbound = new ConcurrentWebSocketSessionDecorator(socket, 1000, 1024);
        Connection connection = new Connection(outbound, policy);
        connections.put(socket.getId(), connection);
        if (valid(connection)) {
            outbound.sendMessage(new TextMessage("{\"type\":\"connected\"}"));
            connection.ready = true;
        } else {
            disconnect(connection);
        }
    }

    @Override
    protected void handleTextMessage(WebSocketSession socket, TextMessage message) {
        Connection connection = connections.get(socket.getId());
        if (connection != null) {
            disconnect(connection);
        }
    }

    @Override
    protected void handlePongMessage(WebSocketSession socket, PongMessage message) {
        Connection connection = connections.get(socket.getId());
        if (connection != null) {
            connection.lastPong = System.nanoTime();
        }
    }

    @Override
    public void afterConnectionClosed(WebSocketSession socket, CloseStatus status) {
        connections.remove(socket.getId());
    }

    @Override
    public void handleTransportError(WebSocketSession socket, Throwable reason) {
        Connection connection = connections.get(socket.getId());
        if (connection != null) {
            disconnect(connection);
        }
    }

    @TransactionalEventListener
    public void forRevokedSession(BrowserSessions.Revoked event) {
        connections.values().stream().filter(connection -> event.matches(connection.policy().principal()))
                .forEach(this::disconnect);
    }

    @TransactionalEventListener
    public void forScopeChange(IdentityService.PolicyChanged event) {
        connections.values().stream()
                .filter(connection -> event.accounts().contains(connection.policy().principal().accountId()))
                .forEach(this::disconnect);
    }

    @Scheduled(fixedDelay = 1000)
    public void revalidate() {
        for (Connection connection : connections.values()) {
            try {
                if (!valid(connection)) {
                    disconnect(connection);
                }
            } catch (RuntimeException databaseUnavailable) {
                disconnect(connection);
            }
        }
    }

    @Scheduled(fixedDelay = 25_000, initialDelay = 25_000)
    public void heartbeat() {
        for (Connection connection : connections.values()) {
            try {
                if (valid(connection)) {
                    connection.socket().sendMessage(new PingMessage());
                } else {
                    disconnect(connection);
                }
            } catch (IOException | RuntimeException unavailable) {
                disconnect(connection);
            }
        }
    }

    boolean online(UUID account) {
        return connections.values().stream()
                .anyMatch(connection -> connection.ready && belongsTo(connection, account) && valid(connection));
    }

    void hint(UUID recipient) {
        for (Connection connection : connections.values()) {
            if (!connection.ready || !belongsTo(connection, recipient)) continue;
            if (!valid(connection)) {
                disconnect(connection);
                continue;
            }
            try {
                connection.socket().sendMessage(new TextMessage("{\"type\":\"changes-available\"}"));
            } catch (IOException | RuntimeException unavailable) {
                disconnect(connection);
            }
        }
    }

    @Scheduled(fixedDelay = 1_800_000, initialDelay = 1_800_000)
    public void prune() {
        jdbc.sql("""
                DELETE FROM identity_session WHERE expires_at < statement_timestamp() - INTERVAL '7 days'
                    OR revoked_at < statement_timestamp() - INTERVAL '7 days'
                    OR last_seen_at < statement_timestamp() - INTERVAL '7 days'
                """).update();
        jdbc.sql("""
                DELETE FROM identity_recovery WHERE expires_at < statement_timestamp() - INTERVAL '23 hours'
                    OR used_at < statement_timestamp() - INTERVAL '23 hours'
                """).update();
        jdbc.sql("""
                DELETE FROM identity_rate_window WHERE window_start < statement_timestamp() - INTERVAL '1 day'
                """).update();
    }

    private boolean valid(Connection connection) {
        Policy policy = connection.policy();
        return connection.socket().isOpen() && System.nanoTime() - connection.lastPong < PRESENCE_TTL
                && policy != null && sessions.lookup(policy.principal().hash(), false) != null
                && Objects.equals(policy.stamp(), identity.scopeStamp(policy.principal().accountId()));
    }

    private boolean belongsTo(Connection connection, UUID account) {
        return connection.policy() != null && connection.policy().principal().accountId().equals(account);
    }

    private void disconnect(Connection connection) {
        if (connections.remove(connection.socket().getId(), connection)) {
            try {
                connection.socket().close(CloseStatus.POLICY_VIOLATION);
            } catch (IOException ignored) {
                // The transport may have closed concurrently.
            }
        }
    }

    record Policy(BrowserSessions.Principal principal, String stamp) {}

    private static final class Connection {
        private final WebSocketSession socket;
        private final Policy policy;
        private volatile boolean ready;
        private volatile long lastPong = System.nanoTime();

        Connection(WebSocketSession socket, Policy policy) {
            this.socket = socket;
            this.policy = policy;
        }

        WebSocketSession socket() {
            return socket;
        }

        Policy policy() {
            return policy;
        }
    }
}
