package com.campustrade.next.identity;

import static com.campustrade.next.identity.OpsControlAccess.*;

import jakarta.servlet.http.HttpServletRequest;
import java.util.List;
import java.util.UUID;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

@Service
class OpsTaxonomy {
    private final OpsControlAccess access;
    OpsTaxonomy(OpsControlAccess access) { this.access = access; }

    record Category(UUID id, String code, String name, boolean active, int position, long version) {}
    record Create(String code, String name) {}
    record Edit(String name, Boolean active, Integer position) {}

    List<Category> categories() {
        return access.db.query("""
                SELECT control_id,id,name,active,display_order,version FROM category ORDER BY display_order
                """, (r, i) -> new Category(r.getObject(1, UUID.class), r.getString(2), r.getString(3),
                r.getBoolean(4), r.getInt(5), r.getLong(6)));
    }

    private UUID staff(HttpServletRequest request, UUID community) {
        if (community != null) throw absent();
        return access.staff(request, TAXONOMY, null);
    }

    // Serialise insert positions and writers reordering overlapping ranges. Studio/Want readers lock only
    // their selected rows, in ID order, so publication either precedes retirement or observes it.
    private void lockDictionary() {
        access.db.query("SELECT pg_advisory_xact_lock(hashtextextended('ctnext.ops.taxonomy',0))", r -> null);
        access.db.queryForList("SELECT id FROM category ORDER BY id FOR NO KEY UPDATE", String.class);
    }

    private void distinctName(String name, UUID except) {
        if (Boolean.TRUE.equals(access.db.queryForObject("""
                SELECT EXISTS (SELECT FROM category WHERE lower(btrim(name))=lower(?) AND control_id IS DISTINCT FROM ?::uuid)
                """, Boolean.class, name, except))) throw conflict("A category already uses this name.");
    }

    @Transactional
    public Receipt create(HttpServletRequest request, UUID community, UUID key, Create input) {
        UUID actor = staff(request, community);
        if (input.code() == null || !input.code().matches("[a-z][a-z-]{1,39}"))
            throw invalid("Choose a 2–40 character code starting with a lower-case letter. Use lower-case letters or hyphens.");
        Create form = new Create(input.code(), text(input.name(), 64, false));
        Command command = access.command(actor, key, "category-create", null, null, 0, form);
        Receipt replay = access.prior(command);
        if (replay != null) return replay;
        lockDictionary();
        distinctName(form.name(), null);
        if (Boolean.TRUE.equals(access.db.queryForObject("SELECT EXISTS (SELECT FROM category WHERE id=?)",
                Boolean.class, form.code()))) throw conflict("This category code is already in use.");
        UUID id = access.db.queryForObject("""
                INSERT INTO category(id,name,display_order) SELECT ?,?,coalesce(max(display_order),0)+1 FROM category
                RETURNING control_id
                """, UUID.class, form.code(), form.name());
        return access.finish(command, id, 1, TAXONOMY, null, "category-create", "TAXONOMY_CHANGE");
    }

    @Transactional
    public Receipt edit(HttpServletRequest request, UUID community, UUID id, long expected, UUID key, Edit input) {
        UUID actor = staff(request, community);
        Edit form = new Edit(text(input.name(), 64, false), input.active(), input.position());
        if (form.active() == null || form.position() == null || form.position() < 1) throw invalid("Choose a valid status and position.");
        Command command = access.command(actor, key, "category-edit", null, id, expected, form);
        lockDictionary();
        List<Category> all = categories();
        Category before = all.stream().filter(row -> row.id().equals(id)).findFirst().orElseThrow(OpsControlAccess::absent);
        Receipt replay = access.prior(command);
        if (replay != null) return replay;
        version(expected, before.version());
        if (form.position() > all.size()) throw invalid("Choose a position in the current category list.");
        if (!form.active() && all.stream().noneMatch(c -> c.active() && !c.id().equals(id)))
            throw conflict("At least one category must remain active.");
        if (form.name().equals(before.name()) && before.position() == form.position() && before.active() == form.active())
            throw conflict("The category already has these details.");
        distinctName(form.name(), id);
        if (before.position() != form.position()) {
            int step = before.position() < form.position() ? -1 : 1;
            access.db.execute("SET CONSTRAINTS category_display_position DEFERRED");
            access.db.update("""
                    UPDATE category SET display_order=display_order+?,version=version+1
                    WHERE control_id<>? AND display_order BETWEEN ? AND ?
                    """, step, id, Math.min(before.position(), form.position()), Math.max(before.position(), form.position()));
        }
        access.db.update("UPDATE category SET name=?,active=?,display_order=?,version=version+1 WHERE control_id=?",
                form.name(), form.active(), form.position(), id);
        String action = before.active() == form.active() ? "category-edit" : form.active() ? "category-activate" : "category-retire";
        return access.finish(command, id, expected + 1, TAXONOMY, null, action, "TAXONOMY_CHANGE");
    }
}
