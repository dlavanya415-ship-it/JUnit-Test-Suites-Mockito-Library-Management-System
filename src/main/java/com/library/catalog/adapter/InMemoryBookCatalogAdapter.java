package com.library.catalog.adapter;

import com.library.catalog.domain.BookRecord;
import com.library.catalog.domain.BorrowReceipt;
import com.library.catalog.domain.ReturnReceipt;
import com.library.catalog.port.BookCatalogPort;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.stereotype.Repository;

import java.math.BigDecimal;
import java.time.Instant;
import java.util.Comparator;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.UUID;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.atomic.AtomicInteger;

/**
 * Default thread-safe in-memory BookCatalogPort adapter allowing the Spring Boot
 * service to run locally without external database dependencies.
 */
@Repository
@ConditionalOnProperty(name = "library.persistence.mode", havingValue = "in-memory", matchIfMissing = true)
public class InMemoryBookCatalogAdapter implements BookCatalogPort {

    private final Map<String, BookRecord> catalog = new ConcurrentHashMap<>();
    private final Map<String, AtomicInteger> memberBorrows = new ConcurrentHashMap<>();

    @Override
    public Optional<BookRecord> findByIsbn(String isbn) {
        return Optional.ofNullable(catalog.get(isbn));
    }

    @Override
    public List<BookRecord> findBooksPage(int offset, int limit) {
        if (offset < 0 || limit <= 0) {
            return List.of();
        }
        return catalog.values().stream()
                .sorted(Comparator.comparing(BookRecord::isbn))
                .skip(offset)
                .limit(limit)
                .toList();
    }

    @Override
    public long countAllBooks() {
        return catalog.size();
    }

    @Override
    public int countActiveBorrowsByMember(String memberId) {
        AtomicInteger counter = memberBorrows.get(memberId);
        return counter == null ? 0 : counter.get();
    }

    @Override
    public BookRecord saveBook(BookRecord book) {
        catalog.put(book.isbn(), book);
        return book;
    }

    @Override
    public BorrowReceipt recordBorrow(String memberId, String isbn, int remainingQuota) {
        catalog.computeIfPresent(isbn, (key, existing) -> existing.decrementAvailableCopy());
        memberBorrows.computeIfAbsent(memberId, key -> new AtomicInteger(0)).incrementAndGet();
        return new BorrowReceipt(
                UUID.randomUUID().toString(),
                memberId,
                isbn,
                Instant.now(),
                remainingQuota
        );
    }

    @Override
    public ReturnReceipt recordReturn(
            String memberId,
            String isbn,
            int overdueDays,
            BigDecimal fineAmount,
            int updatedAvailableCopies) {
        memberBorrows.computeIfPresent(memberId, (key, count) -> {
            count.updateAndGet(val -> Math.max(0, val - 1));
            return count;
        });
        return new ReturnReceipt(
                UUID.randomUUID().toString(),
                memberId,
                isbn,
                0,
                overdueDays,
                fineAmount,
                updatedAvailableCopies,
                Instant.now()
        );
    }

    @Override
    public Object fetchRawCatalogPayload(String lookupKey) {
        return catalog.get(lookupKey);
    }
}
