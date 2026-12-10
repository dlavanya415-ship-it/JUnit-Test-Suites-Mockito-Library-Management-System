package com.library.catalog.port;

import com.library.catalog.domain.BookRecord;
import com.library.catalog.domain.BorrowReceipt;
import com.library.catalog.domain.ReturnReceipt;

import java.math.BigDecimal;
import java.util.List;
import java.util.Optional;

/**
 * Hexagonal repository/port abstraction isolating LibraryCatalogService
 * from database drivers, ORM entities, or external catalog adapters.
 */
public interface BookCatalogPort {

    Optional<BookRecord> findByIsbn(String isbn);

    List<BookRecord> findBooksPage(int offset, int limit);

    long countAllBooks();

    int countActiveBorrowsByMember(String memberId);

    BookRecord saveBook(BookRecord book);

    BorrowReceipt recordBorrow(String memberId, String isbn, int remainingQuota);

    ReturnReceipt recordReturn(
            String memberId,
            String isbn,
            int overdueDays,
            BigDecimal fineAmount,
            int updatedAvailableCopies
    );

    /**
     * Simulates an untyped legacy/external adapter boundary that may return
     * unexpected runtime types when upstream schemas drift or fail.
     */
    Object fetchRawCatalogPayload(String lookupKey);
}
