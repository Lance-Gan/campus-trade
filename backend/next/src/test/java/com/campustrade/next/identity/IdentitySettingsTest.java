package com.campustrade.next.identity;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatIllegalArgumentException;

import org.junit.jupiter.api.Test;

class IdentitySettingsTest {
    @Test
    void syntheticIdentitiesRequireLocalFixtureEnvironment() {
        assertThat(new IdentitySettings("http://127.0.0.1:25173", "test", true).demo).isTrue();
        assertThatIllegalArgumentException()
                .isThrownBy(() -> new IdentitySettings("https://example.invalid", "test", true));
        assertThatIllegalArgumentException()
                .isThrownBy(() -> new IdentitySettings("http://127.0.0.1:25173", "production", true));
        assertThatIllegalArgumentException()
                .isThrownBy(() -> new IdentitySettings("http://127.0.0.1:25173/path", "test", false));
    }
}
