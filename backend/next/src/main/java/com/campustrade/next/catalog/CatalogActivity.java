package com.campustrade.next.catalog;

import static com.campustrade.next.catalog.CatalogHttp.*;

import java.util.List;
import java.util.UUID;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

@Service
class CatalogActivity {
    private final JdbcTemplate jdbc;
    private final CatalogActor accounts;

    CatalogActivity(JdbcTemplate jdbc, CatalogActor accounts) {
        this.jdbc = jdbc;
        this.accounts = accounts;
    }

    @Transactional
    void favor(UUID actor, UUID listing) {
        if (!interaction(actor, listing)) throw forbidden();
        jdbc.update("INSERT INTO favorite(account_id, listing_id) VALUES (?, ?) ON CONFLICT DO NOTHING", actor, listing);
    }

    @Transactional
    void unfavor(UUID actor, UUID listing) {
        accounts.lock(actor);
        jdbc.update("DELETE FROM favorite WHERE account_id = ? AND listing_id = ?", actor, listing);
    }

    @Transactional
    void view(UUID actor, UUID listing) {
        if (interaction(actor, listing)) {
            jdbc.update("INSERT INTO viewed(listing_id, viewer_id) VALUES (?, ?) ON CONFLICT DO NOTHING", listing, actor);
        }
    }

    private boolean interaction(UUID actor, UUID listing) {
        List<UUID> owners = jdbc.query("SELECT owner_id FROM listing WHERE id = ? AND listing_visible(id, ?)",
                (row, number) -> row.getObject(1, UUID.class), listing, actor);
        if (owners.isEmpty()) throw missing();
        accounts.lock(actor, owners.getFirst());
        List<Boolean> matching = jdbc.query("""
                SELECT a.id <> l.owner_id AND a.demo = l.demo AND a.principal_kind = 'member' FROM listing l
                JOIN account a ON a.id = ? AND a.active WHERE l.id = ? AND listing_visible(l.id, a.id)
                FOR UPDATE OF l
                """, (row, number) -> row.getBoolean(1), actor, listing);
        if (matching.isEmpty() || !Boolean.TRUE.equals(jdbc.queryForObject("SELECT listing_visible(?, ?)", Boolean.class, listing, actor))) {
            throw missing();
        }
        return matching.getFirst();
    }
}
