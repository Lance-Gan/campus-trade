package com.campustrade.next.catalog;

import com.campustrade.next.identity.IdentityService;
import jakarta.servlet.http.HttpServletRequest;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

@RestController
@RequestMapping("/api/v2/studio/inventory")
class InventoryController {
    private final IdentityService identity;
    private final ListingInventory inventory;

    InventoryController(IdentityService identity, ListingInventory inventory) {
        this.identity = identity;
        this.inventory = inventory;
    }

    @GetMapping
    CatalogData.Items<CatalogData.InventoryItem> items(HttpServletRequest request, @RequestParam(defaultValue = "") String q) {
        return new CatalogData.Items<>(inventory.own(identity.requireUser(request), q));
    }

    @PostMapping
    CatalogData.InventoryItem add(HttpServletRequest request, @RequestBody Name input) {
        return inventory.name(identity.requireUser(request), input.name());
    }

    private record Name(String name) {}
}
