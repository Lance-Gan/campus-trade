package com.campustrade.next.trade;

import static com.campustrade.next.trade.TradeHttp.pageSize;

import jakarta.servlet.http.HttpServletRequest;
import java.util.UUID;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

@RestController
@RequestMapping("/api/v2/me/seller")
class SellerCenterController {
    private final TradeStore store;
    private final SellerCenter center;

    SellerCenterController(TradeStore store, SellerCenter center) {
        this.store = store;
        this.center = center;
    }

    @GetMapping("/inventory")
    SellerCenter.InventoryPage inventory(@RequestParam(defaultValue = "listed") String stage,
                                         @RequestParam(required = false) UUID before,
                                         @RequestParam(defaultValue = "20") int limit, HttpServletRequest request) {
        return store.read(request, viewer -> center.inventory(viewer, stage, before, pageSize(limit, 50)));
    }

    @GetMapping("/metrics")
    SellerCenter.Report report(@RequestParam(defaultValue = "30") int days,
                               @RequestParam(required = false) String observationCutoff, HttpServletRequest request) {
        return store.read(request, viewer -> center.report(viewer, days, observationCutoff));
    }

    @GetMapping("/metrics/{metric}")
    SellerCenter.EvidencePage evidence(@PathVariable String metric, @RequestParam(defaultValue = "30") int days,
                                       @RequestParam String observationCutoff, @RequestParam(required = false) UUID before,
                                       @RequestParam(defaultValue = "20") int limit, HttpServletRequest request) {
        return store.read(request, viewer -> center.evidence(viewer, metric, days, observationCutoff, before, pageSize(limit, 50)));
    }

    @GetMapping("/metrics/{metric}/{id}")
    SellerCenter.Evidence record(@PathVariable String metric, @PathVariable UUID id,
                                 @RequestParam(defaultValue = "30") int days, @RequestParam String observationCutoff,
                                 HttpServletRequest request) {
        return store.read(request, viewer -> center.record(viewer, metric, id, days, observationCutoff));
    }
}
