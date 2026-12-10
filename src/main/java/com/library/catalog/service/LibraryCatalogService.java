package com.library.catalog.service;

import com.library.catalog.config.LibraryCatalogProperties;
import com.library.catalog.domain.BookRecord;
import com.library.catalog.domain.BorrowReceipt;
import com.library.catalog.domain.CatalogPage;
import com.library.catalog.domain.ErrorCode;
import com.library.catalog.domain.ReturnReceipt;
import com.library.catalog.domain.ServiceResult;
import com.library.catalog.port.BookCatalogPort;
import com.library.catalog.port.CatalogPersistenceException;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.stereotype.Service;

import java.math.BigDecimal;
import java.math.RoundingMode;
import java.util.ArrayList;
import java.util.List;
import java.util.Locale;
import java.util.Objects;
import java.util.Optional;
import java.util.regex.Pattern;

/**
 * Resilient Library Management service layer isolating business invariants behind BookCatalogPort.
 * Performs upfront input & runtime type validation, enforces externalized operational limits,
 * and logs SLF4J errors without crashing when invalid inputs or repository failures occur.
 */
@Service
public class LibraryCatalogService {

    private static final Logger log = LoggerFactory.getLogger(LibraryCatalogService.class);
    private static final Pattern ISBN_PATTERN = Pattern.compile("^(?:\\d{10}|\\d{13})$");

    private final BookCatalogPort bookCatalogPort;
    private final LibraryCatalogProperties properties;

    public LibraryCatalogService(
            BookCatalogPort bookCatalogPort,
            LibraryCatalogProperties properties) {
        this.bookCatalogPort = Objects.requireNonNull(bookCatalogPort, "bookCatalogPort must not be null");
        this.properties = Objects.requireNonNull(properties, "properties must not be null");
    }

    /**
     * Registers or updates a book record after validating runtime type and domain invariants.
     */
    public ServiceResult<BookRecord> registerBook(Object rawInput) {
        if (rawInput == null) {
            log.error("Book registration rejected: input payload is null");
            return ServiceResult.failure(
                    ErrorCode.INVALID_INPUT,
                    "Book registration payload must not be null."
            );
        }

        if (!(rawInput instanceof BookRecord book)) {
            String actualType = rawInput.getClass().getName();
            log.error("Book registration rejected due to wrong runtime type. Expected BookRecord, received {}", actualType);
            return ServiceResult.failure(
                    ErrorCode.WRONG_RUNTIME_TYPE,
                    "Expected BookRecord payload, but received runtime type: " + actualType
            );
        }

        String validationError = validateBookRecord(book);
        if (validationError != null) {
            log.error("Book registration failed validation for isbn={}: {}", safeLogValue(book.isbn()), validationError);
            return ServiceResult.failure(ErrorCode.INVALID_INPUT, validationError);
        }

        BookRecord normalized = new BookRecord(
                normalizeIsbn(book.isbn()),
                book.title().trim(),
                book.author().trim(),
                book.totalCopies(),
                book.availableCopies(),
                book.archived()
        );

        try {
            BookRecord saved = bookCatalogPort.saveBook(normalized);
            if (saved == null) {
                log.error("Repository returned null after saving book isbn={}", normalized.isbn());
                return ServiceResult.failure(
                        ErrorCode.REPOSITORY_FAILURE,
                        "Catalog repository returned an empty response while saving book " + normalized.isbn()
                );
            }
            log.info("Registered book isbn={} title='{}' copies={}/{}",
                    saved.isbn(), saved.title(), saved.availableCopies(), saved.totalCopies());
            return ServiceResult.ok(saved, "Book registered successfully.");
        } catch (CatalogPersistenceException ex) {
            log.error("Repository persistence failure while saving book isbn={}: {}", normalized.isbn(), ex.getMessage(), ex);
            return ServiceResult.failure(
                    ErrorCode.REPOSITORY_FAILURE,
                    "Unable to save book " + normalized.isbn() + " due to catalog repository failure: " + ex.getMessage()
            );
        } catch (RuntimeException ex) {
            log.error("Unexpected runtime failure while saving book isbn={}: {}", normalized.isbn(), ex.getMessage(), ex);
            return ServiceResult.failure(
                    ErrorCode.UNEXPECTED_ERROR,
                    "Unexpected catalog error while saving book " + normalized.isbn() + "."
            );
        }
    }

    /**
     * Borrows a book for a member while enforcing externalized borrow quota and copy availability.
     */
    public ServiceResult<BorrowReceipt> borrowBook(Object rawMemberId, Object rawIsbn) {
        if (rawMemberId == null || rawIsbn == null) {
            log.error("Borrow request rejected: memberId or isbn is null");
            return ServiceResult.failure(
                    ErrorCode.INVALID_INPUT,
                    "Both memberId and isbn are required to borrow a book."
            );
        }

        if (!(rawMemberId instanceof String memberIdRaw) || !(rawIsbn instanceof String isbnRaw)) {
            String memberType = rawMemberId.getClass().getName();
            String isbnType = rawIsbn.getClass().getName();
            log.error("Borrow request rejected due to wrong runtime type. memberIdType={}, isbnType={}", memberType, isbnType);
            return ServiceResult.failure(
                    ErrorCode.WRONG_RUNTIME_TYPE,
                    "Expected String arguments for memberId and isbn, but received (" + memberType + ", " + isbnType + ")."
            );
        }

        String memberId = memberIdRaw.trim();
        if (memberId.isEmpty()) {
            log.error("Borrow request rejected: memberId is blank");
            return ServiceResult.failure(ErrorCode.INVALID_INPUT, "Member ID must not be blank.");
        }

        String isbn = normalizeIsbn(isbnRaw);
        if (!isValidIsbn(isbn)) {
            log.error("Borrow request rejected for memberId={}: invalid ISBN '{}'", memberId, safeLogValue(isbnRaw));
            return ServiceResult.failure(
                    ErrorCode.INVALID_INPUT,
                    "ISBN must contain 10 or 13 digits (hyphens allowed)."
            );
        }

        try {
            int maxBorrowLimit = properties.getMaxBorrowLimit();
            int activeBorrows = bookCatalogPort.countActiveBorrowsByMember(memberId);
            if (activeBorrows < 0) {
                log.error("Repository returned negative active borrow count={} for memberId={}", activeBorrows, memberId);
                return ServiceResult.failure(
                        ErrorCode.REPOSITORY_FAILURE,
                        "Catalog repository returned an invalid borrow count for member " + memberId + "."
                );
            }

            if (activeBorrows >= maxBorrowLimit) {
                log.warn("Borrow denied for memberId={}: activeBorrows={} reached maxBorrowLimit={}",
                        memberId, activeBorrows, maxBorrowLimit);
                return ServiceResult.failure(
                        ErrorCode.BORROW_LIMIT_EXCEEDED,
                        "Member " + memberId + " has reached the maximum borrow limit of " + maxBorrowLimit + " active books."
                );
            }

            Optional<BookRecord> maybeBook = bookCatalogPort.findByIsbn(isbn);
            if (maybeBook == null || maybeBook.isEmpty()) {
                log.warn("Borrow denied for memberId={}: book isbn={} not found", memberId, isbn);
                return ServiceResult.failure(
                        ErrorCode.BOOK_NOT_FOUND,
                        "Book with ISBN " + isbn + " was not found in the catalog."
                );
            }

            BookRecord book = maybeBook.get();
            if (book.archived()) {
                log.warn("Borrow denied for memberId={}: book isbn={} is archived", memberId, isbn);
                return ServiceResult.failure(
                        ErrorCode.BOOK_ARCHIVED,
                        "Book with ISBN " + isbn + " is archived and cannot be borrowed."
                );
            }

            if (book.availableCopies() <= 0) {
                log.warn("Borrow denied for memberId={}: book isbn={} has 0 available copies", memberId, isbn);
                return ServiceResult.failure(
                        ErrorCode.NO_COPIES_AVAILABLE,
                        "No copies are currently available for ISBN " + isbn + "."
                );
            }

            int remainingQuota = maxBorrowLimit - (activeBorrows + 1);
            BorrowReceipt receipt = bookCatalogPort.recordBorrow(memberId, isbn, remainingQuota);
            if (receipt == null) {
                log.error("Repository returned null receipt for memberId={} isbn={}", memberId, isbn);
                return ServiceResult.failure(
                        ErrorCode.REPOSITORY_FAILURE,
                        "Catalog repository failed to generate a borrow receipt."
                );
            }

            log.info("Borrow completed receiptId={} memberId={} isbn={} remainingQuota={}",
                    receipt.receiptId(), memberId, isbn, remainingQuota);
            return ServiceResult.ok(receipt, "Book borrowed successfully.");
        } catch (CatalogPersistenceException ex) {
            log.error("Repository persistence failure during borrow for memberId={} isbn={}: {}",
                    memberId, isbn, ex.getMessage(), ex);
            return ServiceResult.failure(
                    ErrorCode.REPOSITORY_FAILURE,
                    "Unable to process borrow request due to catalog repository failure: " + ex.getMessage()
            );
        } catch (RuntimeException ex) {
            log.error("Unexpected error during borrow for memberId={} isbn={}: {}",
                    memberId, isbn, ex.getMessage(), ex);
            return ServiceResult.failure(
                    ErrorCode.UNEXPECTED_ERROR,
                    "Unexpected error occurred while borrowing ISBN " + isbn + "."
            );
        }
    }

    /**
     * Returns a borrowed book, increments available copy count via saveBook, and calculates
     * overdue fines using externalized gracePeriodDays, dailyFineAmount, and maxFineAmount.
     */
    public ServiceResult<ReturnReceipt> returnBook(Object rawMemberId, Object rawIsbn, Object rawDaysBorrowed) {
        if (rawMemberId == null || rawIsbn == null || rawDaysBorrowed == null) {
            log.error("Book return rejected: memberId, isbn, or daysBorrowed is null");
            return ServiceResult.failure(
                    ErrorCode.INVALID_INPUT,
                    "memberId, isbn, and daysBorrowed are all required to return a book."
            );
        }

        if (!(rawMemberId instanceof String memberIdRaw)
                || !(rawIsbn instanceof String isbnRaw)
                || !(rawDaysBorrowed instanceof Integer daysBorrowed)) {
            String memberType = rawMemberId.getClass().getName();
            String isbnType = rawIsbn.getClass().getName();
            String daysType = rawDaysBorrowed.getClass().getName();
            log.error("Book return rejected due to wrong runtime type. memberIdType={}, isbnType={}, daysBorrowedType={}",
                    memberType, isbnType, daysType);
            return ServiceResult.failure(
                    ErrorCode.WRONG_RUNTIME_TYPE,
                    "Expected (String, String, Integer) for returnBook, but received ("
                            + memberType + ", " + isbnType + ", " + daysType + ")."
            );
        }

        String memberId = memberIdRaw.trim();
        if (memberId.isEmpty()) {
            log.error("Book return rejected: memberId is blank");
            return ServiceResult.failure(ErrorCode.INVALID_INPUT, "Member ID must not be blank.");
        }

        String isbn = normalizeIsbn(isbnRaw);
        if (!isValidIsbn(isbn)) {
            log.error("Book return rejected for memberId={}: invalid ISBN '{}'", memberId, safeLogValue(isbnRaw));
            return ServiceResult.failure(
                    ErrorCode.INVALID_INPUT,
                    "ISBN must contain 10 or 13 digits (hyphens allowed)."
            );
        }

        if (daysBorrowed < 0) {
            log.error("Book return rejected for memberId={} isbn={}: negative daysBorrowed={}",
                    memberId, isbn, daysBorrowed);
            return ServiceResult.failure(
                    ErrorCode.INVALID_INPUT,
                    "Days borrowed must be zero or greater."
            );
        }

        try {
            Optional<BookRecord> maybeBook = bookCatalogPort.findByIsbn(isbn);
            if (maybeBook == null || maybeBook.isEmpty()) {
                log.warn("Book return denied for memberId={}: book isbn={} not found", memberId, isbn);
                return ServiceResult.failure(
                        ErrorCode.BOOK_NOT_FOUND,
                        "Book with ISBN " + isbn + " was not found in the catalog."
                );
            }

            BookRecord existing = maybeBook.get();
            if (existing.availableCopies() >= existing.totalCopies()) {
                log.error("Book return rejected for memberId={} isbn={}: availableCopies={} already at totalCopies={}",
                        memberId, isbn, existing.availableCopies(), existing.totalCopies());
                return ServiceResult.failure(
                        ErrorCode.COPIES_ALREADY_AT_CAPACITY,
                        "Cannot return ISBN " + isbn + " because all " + existing.totalCopies()
                                + " copies are already marked available."
                );
            }

            int gracePeriodDays = properties.getGracePeriodDays();
            int overdueDays = Math.max(0, daysBorrowed - gracePeriodDays);

            BigDecimal dailyFine = properties.getDailyFineAmount();
            BigDecimal maxFine = properties.getMaxFineAmount().setScale(2, RoundingMode.HALF_UP);
            BigDecimal rawFine = dailyFine
                    .multiply(BigDecimal.valueOf(overdueDays))
                    .setScale(2, RoundingMode.HALF_UP);

            List<String> warnings = new ArrayList<>();
            BigDecimal appliedFine = rawFine;
            if (rawFine.compareTo(maxFine) > 0) {
                appliedFine = maxFine;
                String capWarning = "Calculated fine " + rawFine + " capped to maxFineAmount=" + maxFine + ".";
                warnings.add(capWarning);
                log.warn(capWarning);
            }

            BookRecord incrementedBook = existing.incrementAvailableCopy();
            BookRecord savedBook = bookCatalogPort.saveBook(incrementedBook);
            if (savedBook == null) {
                log.error("Repository returned null while updating copy count on return for isbn={}", isbn);
                return ServiceResult.failure(
                        ErrorCode.REPOSITORY_FAILURE,
                        "Catalog repository failed to save incremented copy count for ISBN " + isbn + "."
                );
            }

            ReturnReceipt receipt = bookCatalogPort.recordReturn(
                    memberId,
                    isbn,
                    overdueDays,
                    appliedFine,
                    savedBook.availableCopies()
            );
            if (receipt == null) {
                log.error("Repository returned null return receipt for memberId={} isbn={}", memberId, isbn);
                return ServiceResult.failure(
                        ErrorCode.REPOSITORY_FAILURE,
                        "Catalog repository failed to generate a return receipt."
                );
            }

            ReturnReceipt enrichedReceipt = new ReturnReceipt(
                    receipt.receiptId(),
                    memberId,
                    isbn,
                    daysBorrowed,
                    overdueDays,
                    appliedFine,
                    savedBook.availableCopies(),
                    receipt.returnedAt()
            );
            log.info("Book return completed receiptId={} memberId={} isbn={} overdueDays={} fine={} available={}/{}",
                    enrichedReceipt.receiptId(), memberId, isbn, overdueDays, appliedFine,
                    savedBook.availableCopies(), savedBook.totalCopies());
            return ServiceResult.okWithWarnings(enrichedReceipt, "Book returned successfully.", warnings);
        } catch (CatalogPersistenceException ex) {
            log.error("Repository persistence failure during return for memberId={} isbn={}: {}",
                    memberId, isbn, ex.getMessage(), ex);
            return ServiceResult.failure(
                    ErrorCode.REPOSITORY_FAILURE,
                    "Unable to process book return due to catalog repository failure: " + ex.getMessage()
            );
        } catch (RuntimeException ex) {
            log.error("Unexpected error during return for memberId={} isbn={}: {}",
                    memberId, isbn, ex.getMessage(), ex);
            return ServiceResult.failure(
                    ErrorCode.UNEXPECTED_ERROR,
                    "Unexpected error occurred while returning ISBN " + isbn + "."
            );
        }
    }

    /**
     * Searches catalog pages safely with externalized page size caps and query length limits.
     */
    public ServiceResult<CatalogPage<BookRecord>> searchCatalog(String query, int requestedPage, int requestedPageSize) {
        if (requestedPage < 0) {
            log.error("Catalog search rejected: negative page index {}", requestedPage);
            return ServiceResult.failure(
                    ErrorCode.INVALID_INPUT,
                    "Page index must be zero or greater."
            );
        }

        String normalizedQuery = query == null ? "" : query.trim();
        int maxQueryLength = properties.getMaxQueryLength();
        if (normalizedQuery.length() > maxQueryLength) {
            log.error("Catalog search rejected: query length {} exceeds maxQueryLength={}",
                    normalizedQuery.length(), maxQueryLength);
            return ServiceResult.failure(
                    ErrorCode.INVALID_INPUT,
                    "Search query exceeds maximum allowed length of " + maxQueryLength + " characters."
            );
        }

        List<String> warnings = new ArrayList<>();
        int effectivePageSize = requestedPageSize;
        boolean truncated = false;
        String capMessage = null;

        if (effectivePageSize <= 0) {
            effectivePageSize = properties.getDefaultPageSize();
            capMessage = "Non-positive page size defaulted to " + effectivePageSize + ".";
            warnings.add(capMessage);
        } else if (effectivePageSize > properties.getMaxPageSize()) {
            effectivePageSize = properties.getMaxPageSize();
            truncated = true;
            capMessage = "Requested page size " + requestedPageSize + " capped to maxPageSize=" + effectivePageSize + ".";
            warnings.add(capMessage);
            log.warn(capMessage);
        }

        long rawOffset = (long) requestedPage * effectivePageSize;
        if (rawOffset > Integer.MAX_VALUE) {
            log.error("Catalog search rejected: page offset overflow for page={} size={}", requestedPage, effectivePageSize);
            return ServiceResult.failure(
                    ErrorCode.INVALID_INPUT,
                    "Requested page offset exceeds supported pagination bounds."
            );
        }

        try {
            long totalCount = bookCatalogPort.countAllBooks();
            if (totalCount < 0) {
                log.error("Repository returned negative totalCount={}", totalCount);
                return ServiceResult.failure(
                        ErrorCode.REPOSITORY_FAILURE,
                        "Catalog repository returned an invalid book count."
                );
            }

            if (totalCount == 0) {
                log.info("Catalog search completed on empty repository for query='{}'", normalizedQuery);
                CatalogPage<BookRecord> emptyPage = new CatalogPage<>(
                        List.of(),
                        requestedPage,
                        effectivePageSize,
                        0L,
                        truncated,
                        capMessage
                );
                return ServiceResult.okWithWarnings(emptyPage, "Catalog is currently empty.", warnings);
            }

            List<BookRecord> pageRows = bookCatalogPort.findBooksPage((int) rawOffset, effectivePageSize);
            if (pageRows == null) {
                log.error("Repository returned null page list at offset={} limit={}", rawOffset, effectivePageSize);
                return ServiceResult.failure(
                        ErrorCode.REPOSITORY_FAILURE,
                        "Catalog repository returned null page results."
                );
            }

            List<BookRecord> filtered = filterMatches(pageRows, normalizedQuery, effectivePageSize);
            if (pageRows.size() > effectivePageSize) {
                truncated = true;
                String overflowNote = "Repository returned " + pageRows.size()
                        + " records; service enforced maxPageSize=" + effectivePageSize + ".";
                warnings.add(overflowNote);
                capMessage = overflowNote;
                log.warn(overflowNote);
            }

            CatalogPage<BookRecord> resultPage = new CatalogPage<>(
                    filtered,
                    requestedPage,
                    effectivePageSize,
                    totalCount,
                    truncated,
                    capMessage
            );
            log.debug("Catalog search page={} size={} totalCount={} returned={}",
                    requestedPage, effectivePageSize, totalCount, filtered.size());
            return ServiceResult.okWithWarnings(resultPage, "Catalog page retrieved successfully.", warnings);
        } catch (CatalogPersistenceException ex) {
            log.error("Repository persistence failure during catalog search: {}", ex.getMessage(), ex);
            return ServiceResult.failure(
                    ErrorCode.REPOSITORY_FAILURE,
                    "Unable to query catalog due to repository failure: " + ex.getMessage()
            );
        } catch (RuntimeException ex) {
            log.error("Unexpected error during catalog search: {}", ex.getMessage(), ex);
            return ServiceResult.failure(
                    ErrorCode.UNEXPECTED_ERROR,
                    "Unexpected error occurred while searching catalog."
            );
        }
    }

    /**
     * Scans a batch of ISBNs while enforcing maxBatchScanSize and runtime element type safety.
     */
    public ServiceResult<List<BookRecord>> scanInventoryBatch(List<?> rawIsbns) {
        if (rawIsbns == null) {
            log.error("Batch inventory scan rejected: input list is null");
            return ServiceResult.failure(
                    ErrorCode.INVALID_INPUT,
                    "Batch ISBN list must not be null."
            );
        }

        if (rawIsbns.isEmpty()) {
            log.info("Batch inventory scan completed immediately for empty ISBN list");
            return ServiceResult.ok(List.of(), "No ISBNs supplied; returned empty scan result.");
        }

        int maxBatchScanSize = properties.getMaxBatchScanSize();
        if (rawIsbns.size() > maxBatchScanSize) {
            log.error("Batch inventory scan rejected: requested size {} exceeds maxBatchScanSize={}",
                    rawIsbns.size(), maxBatchScanSize);
            return ServiceResult.failure(
                    ErrorCode.BATCH_LIMIT_EXCEEDED,
                    "Batch scan size " + rawIsbns.size() + " exceeds configured limit of " + maxBatchScanSize + "."
            );
        }

        List<String> validatedIsbns = new ArrayList<>(rawIsbns.size());
        for (int i = 0; i < rawIsbns.size(); i++) {
            Object item = rawIsbns.get(i);
            if (item == null) {
                log.error("Batch inventory scan rejected: null ISBN at index {}", i);
                return ServiceResult.failure(
                        ErrorCode.INVALID_INPUT,
                        "Batch contains a null ISBN at index " + i + "."
                );
            }
            if (!(item instanceof String rawIsbn)) {
                String actualType = item.getClass().getName();
                log.error("Batch inventory scan rejected at index {}: wrong runtime type {}", i, actualType);
                return ServiceResult.failure(
                        ErrorCode.WRONG_RUNTIME_TYPE,
                        "Expected String ISBN at index " + i + ", but received runtime type: " + actualType
                );
            }
            String normalized = normalizeIsbn(rawIsbn);
            if (!isValidIsbn(normalized)) {
                log.error("Batch inventory scan rejected at index {}: invalid ISBN '{}'", i, safeLogValue(rawIsbn));
                return ServiceResult.failure(
                        ErrorCode.INVALID_INPUT,
                        "Invalid ISBN format at batch index " + i + "."
                );
            }
            validatedIsbns.add(normalized);
        }

        try {
            List<BookRecord> found = new ArrayList<>();
            for (String isbn : validatedIsbns) {
                Optional<BookRecord> maybeBook = bookCatalogPort.findByIsbn(isbn);
                if (maybeBook != null && maybeBook.isPresent()) {
                    found.add(maybeBook.get());
                }
            }
            log.info("Batch inventory scan resolved {} of {} ISBNs", found.size(), validatedIsbns.size());
            return ServiceResult.ok(List.copyOf(found), "Batch inventory scan completed.");
        } catch (CatalogPersistenceException ex) {
            log.error("Repository persistence failure during batch inventory scan: {}", ex.getMessage(), ex);
            return ServiceResult.failure(
                    ErrorCode.REPOSITORY_FAILURE,
                    "Batch inventory scan aborted due to repository failure: " + ex.getMessage()
            );
        } catch (RuntimeException ex) {
            log.error("Unexpected runtime failure during batch inventory scan: {}", ex.getMessage(), ex);
            return ServiceResult.failure(
                    ErrorCode.UNEXPECTED_ERROR,
                    "Unexpected error occurred during batch inventory scan."
            );
        }
    }

    /**
     * Reads from an untyped legacy/external port method and guards against wrong runtime types.
     */
    public ServiceResult<BookRecord> inspectRawPortEntry(String lookupKey) {
        if (lookupKey == null || lookupKey.trim().isEmpty()) {
            log.error("Raw port lookup rejected: lookupKey is blank");
            return ServiceResult.failure(ErrorCode.INVALID_INPUT, "Lookup key must not be blank.");
        }

        String sanitizedKey = lookupKey.trim();
        try {
            Object payload = bookCatalogPort.fetchRawCatalogPayload(sanitizedKey);
            if (payload == null) {
                log.warn("Raw port lookup returned null for key={}", sanitizedKey);
                return ServiceResult.failure(
                        ErrorCode.BOOK_NOT_FOUND,
                        "No catalog payload found for key " + sanitizedKey + "."
                );
            }

            if (properties.isStrictRuntimeTypeCheck() && !(payload instanceof BookRecord)) {
                String actualType = payload.getClass().getName();
                log.error("Raw port lookup failed runtime type check for key={}. Expected BookRecord, received {}",
                        sanitizedKey, actualType);
                return ServiceResult.failure(
                        ErrorCode.WRONG_RUNTIME_TYPE,
                        "Port returned unexpected runtime type " + actualType + " instead of BookRecord for key " + sanitizedKey + "."
                );
            }

            if (!(payload instanceof BookRecord record)) {
                String actualType = payload.getClass().getName();
                log.error("Raw port lookup cannot coerce runtime type {} for key={}", actualType, sanitizedKey);
                return ServiceResult.failure(
                        ErrorCode.WRONG_RUNTIME_TYPE,
                        "Incompatible payload type " + actualType + " received from catalog port."
                );
            }

            return ServiceResult.ok(record, "Raw catalog payload validated successfully.");
        } catch (CatalogPersistenceException ex) {
            log.error("Repository persistence failure during raw port lookup key={}: {}", sanitizedKey, ex.getMessage(), ex);
            return ServiceResult.failure(
                    ErrorCode.REPOSITORY_FAILURE,
                    "Raw port lookup failed due to repository error: " + ex.getMessage()
            );
        } catch (RuntimeException ex) {
            log.error("Unexpected failure during raw port lookup key={}: {}", sanitizedKey, ex.getMessage(), ex);
            return ServiceResult.failure(
                    ErrorCode.UNEXPECTED_ERROR,
                    "Unexpected failure occurred while inspecting raw port payload."
            );
        }
    }

    private String validateBookRecord(BookRecord book) {
        if (book.isbn() == null || !isValidIsbn(normalizeIsbn(book.isbn()))) {
            return "ISBN must contain 10 or 13 digits (hyphens allowed).";
        }
        if (book.title() == null || book.title().trim().isEmpty()) {
            return "Book title must not be blank.";
        }
        if (book.author() == null || book.author().trim().isEmpty()) {
            return "Book author must not be blank.";
        }
        if (book.totalCopies() < 0) {
            return "Total copies must not be negative.";
        }
        if (book.availableCopies() < 0) {
            return "Available copies must not be negative.";
        }
        if (book.availableCopies() > book.totalCopies()) {
            return "Available copies (" + book.availableCopies() + ") cannot exceed total copies (" + book.totalCopies() + ").";
        }
        return null;
    }

    private List<BookRecord> filterMatches(List<BookRecord> pageRows, String normalizedQuery, int cap) {
        String lowerQuery = normalizedQuery.toLowerCase(Locale.ROOT);
        List<BookRecord> result = new ArrayList<>(Math.min(pageRows.size(), cap));
        for (BookRecord row : pageRows) {
            if (row == null) {
                log.warn("Skipped null BookRecord entry returned by repository page query");
                continue;
            }
            if (lowerQuery.isEmpty() || matchesQuery(row, lowerQuery)) {
                result.add(row);
                if (result.size() >= cap) {
                    break;
                }
            }
        }
        return List.copyOf(result);
    }

    private boolean matchesQuery(BookRecord row, String lowerQuery) {
        return (row.title() != null && row.title().toLowerCase(Locale.ROOT).contains(lowerQuery))
                || (row.author() != null && row.author().toLowerCase(Locale.ROOT).contains(lowerQuery))
                || (row.isbn() != null && row.isbn().toLowerCase(Locale.ROOT).contains(lowerQuery));
    }

    private String normalizeIsbn(String rawIsbn) {
        return rawIsbn.replace("-", "").replace(" ", "").trim();
    }

    private boolean isValidIsbn(String normalizedIsbn) {
        return ISBN_PATTERN.matcher(normalizedIsbn).matches();
    }

    private String safeLogValue(String value) {
        return value == null ? "<null>" : value.replaceAll("[\\r\\n]", "_");
    }
}
