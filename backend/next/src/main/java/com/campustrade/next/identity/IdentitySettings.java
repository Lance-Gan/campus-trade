package com.campustrade.next.identity;

import java.net.URI;
import java.util.Set;

import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Component;

@Component
final class IdentitySettings {
    static final String API = "/api/v2";
    static final String LIVE = API + "/live";

    final String origin;
    final boolean secure;
    final boolean demo;

    IdentitySettings(@Value("${CTNEXT_ORIGIN}") String origin,
                     @Value("${CTNEXT_SCOPE}") String scope,
                     @Value("${CTNEXT_DEMO:false}") boolean demo) {
        URI uri = URI.create(origin);
        String scheme = uri.getScheme();
        String host = uri.getHost();
        boolean loopback = host != null && Set.of("127.0.0.1", "localhost", "[::1]", "::1").contains(host);
        if (host == null || uri.getRawUserInfo() != null || !uri.getRawPath().isEmpty()
                || uri.getRawQuery() != null || uri.getRawFragment() != null
                || !("https".equals(scheme) || ("http".equals(scheme) && loopback))) {
            throw new IllegalArgumentException("CTNEXT_ORIGIN must be a single HTTPS or loopback HTTP origin");
        }
        if (demo && (!loopback || !Set.of("dev", "test").contains(scope))) {
            throw new IllegalArgumentException("Demo identity requires a loopback dev or test environment");
        }
        this.origin = origin;
        this.secure = "https".equals(scheme);
        this.demo = demo;
    }
}
