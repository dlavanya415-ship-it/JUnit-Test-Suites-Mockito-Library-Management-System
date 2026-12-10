package com.library.catalog.adapter;

import com.library.catalog.domain.BookRecord;
import com.library.catalog.domain.BorrowReceipt;
import com.library.catalog.domain.ReturnReceipt;
import com.library.catalog.port.BookCatalogPort;
import com.library.catalog.port.CatalogPersistenceException;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.dao.DataAccessException;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.core.RowMapper;
import org.springframework.stereotype.Repository;

import java.math.BigDecimal;
import java.sql.Timestamp;
import java.time.Instant;
import java.util.List;
import java.util.Optional;
import java.util.UUID;

/**
 * Relational JDBC BookCatalogPort adapter backing LibraryCatalogService against
 * PostgreSQL (production / Testcontainers) or H2 PostgreSQL compatibility mode.
 */
@Repository
@ConditionalOnProperty(name = "library.persistence.mode", havingValue = "jdbc")
public class JdbcBookCatalogAdapter implements BookCatalogPort {

    private static final RowMapper<BookRecord> BOOK_ROW_MAPPER = (rs, rowNum) -> new BookRecord(
            rs.getString("isbn"),
            rs.getString("title"),
            rs.getString("author"),
            rs.getInt("total_copies"),
            rs.getInt("available_copies"),
            rs.getBoolean("archived")
    );

    private final JdbcTemplate jdbcTemplate;

    public JdbcBookCatalogAdapter(JdbcTemplate jdbcTemplate) {
        this.jdbcTemplate = jdbcTemplate;
    }

    @Override
    public Optional<BookRecord> findByIsbn(String isbn) {
        try {
            List<BookRecord> rows = jdbcTemplate.query(
                    "SELECT isbn, title, author, total_copies, available_copies, archived FROM library_books WHERE isbn = ?",
                    BOOK_ROW_MAPPER,
                    isbn
            );
            return rows.stream().findFirst();
        } catch (DataAccessException ex) {
            throw new CatalogPersistenceException("Database query failed in findByIsbn for isbn=" + isbn, ex);
        }
    }

    @Override
    public List<BookRecord> findBooksPage(int offset, int limit) {
        if (offset < 0 || limit <= 0) {
            return List.of();
        }
        try {
            return jdbcTemplate.query(
                    "SELECT isbn, title, author, total_copies, available_copies, archived "
                            + "FROM library_books ORDER BY isbn ASC LIMIT ? OFFSET ?",
                    BOOK_ROW_MAPPER,
                    limit,
                    offset
            );
        } catch (DataAccessException ex) {
            throw new CatalogPersistenceException("Database query failed in findBooksPage", ex);
        }
    }

    @Override
    public long countAllBooks() {
        try {
            Long total = jdbcTemplate.queryForObject("SELECT COUNT(*) FROM library_books", Long.class);
            return total == null ? 0L : total;
        } catch (DataAccessException ex) {
            throw new CatalogPersistenceException("Database query failed in countAllBooks", ex);
        }
    }

    @Override
    public int countActiveBorrowsByMember(String memberId) {
        try {
            Integer active = jdbcTemplate.queryForObject(
                    "SELECT COUNT(*) FROM library_borrows WHERE member_id = ? AND active = TRUE",
                    Integer.class,
                    memberId
            );
            return active == null ? 0 : active;
        } catch (DataAccessException ex) {
            throw new CatalogPersistenceException("Database query failed in countActiveBorrowsByMember", ex);
        }
    }

    @Override
    public BookRecord saveBook(BookRecord book) {
        try {
            int updated = jdbcTemplate.update(
                    "UPDATE library_books SET title = ?, author = ?, total_copies = ?, available_copies = ?, archived = ? WHERE isbn = ?",
                    book.title(),
                    book.author(),
                    book.totalCopies(),
                    book.availableCopies(),
                    book.archived(),
                    book.isbn()
            );
            if (updated == 0) {
                jdbcTemplate.update(
                        "INSERT INTO library_books (isbn, title, author, total_copies, available_copies, archived) VALUES (?, ?, ?, ?, ?, ?)",
                        book.isbn(),
                        book.title(),
                        book.author(),
                        book.totalCopies(),
                        book.availableCopies(),
                        book.archived()
                );
            }
            return book;
        } catch (DataAccessException ex) {
            throw new CatalogPersistenceException("Database upsert failed in saveBook for isbn=" + book.isbn(), ex);
        }
    }

    @Override
    public BorrowReceipt recordBorrow(String memberId, String isbn, int remainingQuota) {
        try {
            int updated = jdbcTemplate.update(
                    "UPDATE library_books SET available_copies = available_copies - 1 WHERE isbn = ? AND available_copies > 0",
                    isbn
            );
            if (updated == 0) {
                throw new CatalogPersistenceException("Concurrent borrow conflict: no copies available for isbn=" + isbn);
            }
            String receiptId = UUID.randomUUID().toString();
            Instant now = Instant.now();
            jdbcTemplate.update(
                    "INSERT INTO library_borrows (id, member_id, isbn, active, borrowed_at) VALUES (?, ?, ?, TRUE, ?)",
                    receiptId,
                    memberId,
                    isbn,
                    Timestamp.from(now)
            );
            return new BorrowReceipt(receiptId, memberId, isbn, now, remainingQuota);
        } catch (DataAccessException ex) {
            throw new CatalogPersistenceException("Database transaction failed in recordBorrow for isbn=" + isbn, ex);
        }
    }

    @Override
    public ReturnReceipt recordReturn(
            String memberId,
            String isbn,
            int overdueDays,
            BigDecimal fineAmount,
            int updatedAvailableCopies) {
        try {
            List<String> activeBorrowIds = jdbcTemplate.query(
                    "SELECT id FROM library_borrows WHERE member_id = ? AND isbn = ? AND active = TRUE ORDER BY borrowed_at ASC LIMIT 1",
                    (rs, rowNum) -> rs.getString("id"),
                    memberId,
                    isbn
            );
            if (!activeBorrowIds.isEmpty()) {
                jdbcTemplate.update(
                        "UPDATE library_borrows SET active = FALSE WHERE id = ?",
                        activeBorrowIds.getFirst()
                );
            }

            String receiptId = UUID.randomUUID().toString();
            Instant now = Instant.now();
            jdbcTemplate.update(
                    "INSERT INTO library_returns (id, member_id, isbn, overdue_days, fine_amount, updated_available_copies, returned_at) "
                            + "VALUES (?, ?, ?, ?, ?, ?, ?)",
                    receiptId,
                    memberId,
                    isbn,
                    overdueDays,
                    fineAmount,
                    updatedAvailableCopies,
                    Timestamp.from(now)
            );
            return new ReturnReceipt(receiptId, memberId, isbn, 0, overdueDays, fineAmount, updatedAvailableCopies, now);
        } catch (DataAccessException ex) {
            throw new CatalogPersistenceException("Database write failed in recordReturn for isbn=" + isbn, ex);
        }
    }

    @Override
    public Object fetchRawCatalogPayload(String lookupKey) {
        return findByIsbn(lookupKey).orElse(null);
    }
}
