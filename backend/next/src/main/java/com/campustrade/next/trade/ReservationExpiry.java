package com.campustrade.next.trade;

import java.util.List;
import java.util.UUID;
import java.util.function.Consumer;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;
import org.springframework.transaction.support.TransactionTemplate;

@Component
class ReservationExpiry {
    private static final Logger LOG = LoggerFactory.getLogger(ReservationExpiry.class);
    private final Offers offers;
    private final TradeWork trades;
    private final TradeCaseRouting cases;
    private final TradeReceipts receipts;
    private final TransactionTemplate transactions;

    ReservationExpiry(Offers offers, TradeWork trades, TradeCaseRouting cases, TradeReceipts receipts, TransactionTemplate transactions) {
        this.offers = offers;
        this.trades = trades;
        this.cases = cases;
        this.receipts = receipts;
        this.transactions = transactions;
    }

    @Scheduled(fixedDelay = 5000)
    void process() {
        process(offers.due(), offers::expire);
        process(trades.due(), trades::serviceDue);
        process(cases.due(), cases::route);
    }

    @Scheduled(fixedDelay = 60_000)
    void pruneReceipts() {
        receipts.prune();
    }

    private void process(List<UUID> ids, Consumer<UUID> work) {
        for (UUID id : ids) {
            try {
                transactions.executeWithoutResult(status -> work.accept(id));
            } catch (RuntimeException exception) {
                // Leave failed work due. A failed row cannot stop the rest of the batch.
                LOG.warn("Trade worker will retry resource {} ({})", id, exception.getClass().getSimpleName());
            }
        }
    }
}
