package com.campustrade.next;

import org.junit.jupiter.api.Test;
import org.springframework.modulith.core.ApplicationModules;

class ModuleBoundaryTest {
    @Test
    void modulesHaveNoUndeclaredInternalDependenciesOrCycles() {
        ApplicationModules.of(CampusTradeNext.class).verify();
    }
}
