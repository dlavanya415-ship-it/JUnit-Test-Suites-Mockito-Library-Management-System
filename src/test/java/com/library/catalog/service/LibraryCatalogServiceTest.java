package com.library.catalog.service;

import ch.qos.logback.classic.Level;
import ch.qos.logback.classic.Logger;
import ch.qos.logback.classic.spi.ILoggingEvent;
import ch.qos.logback.core.read.ListAppender;
import com.library.catalog.config.LibraryCatalogProperties;
import com.library.catalog.domain.BookRecord;
import com.library.catalog.domain.BorrowReceipt;
import com.library.catalog.domain.CatalogPage;
import com.library.catalog.domain.ErrorCode;
import com.library.catalog.domain.ReturnReceipt;
import com.library.catalog.domain.ServiceResult;
import com.library.catalog.port.BookCatalogPort;
import com.library.catalog.port.CatalogPersistenceException;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Nested;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.ArgumentCaptor;
import org.mockito.Captor;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;
import org.slf4j.LoggerFactory;

import java.math.BigDecimal;
import java.time.Instant;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.stream.IntStream;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyInt;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.times;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.verifyNoInteractions;
import static org.mockito.Mockito.when;

@ExtendWith(MockitoExtension.class)
class LibraryCatalogServiceTest {

    @Mock
    private BookCatalogPort bookCatalogPort;

    @Captor
    private ArgumentCaptor<BookRecord> bookRecordCaptor;

    @Captor
    private ArgumentCaptor<BigDecimal> fineAmountCaptor;

    private LibraryCatalogProperties properties;
    private LibraryCatalogService service;
    private ListAppender<ILoggingEvent> logAppender;
    private Logger serviceLogger;

    @BeforeEach
    void setUp() {
        properties = new LibraryCatalogProperties(
                3,                      // maxBorrowLimit
                50,                     // maxBatchScanSize
                25,                     // maxPageSize
                10,                     // defaultPageSize
                80,                     // maxQueryLength
                true,                   // strictRuntimeTypeCheck
                new BigDecimal("0.50"), // dailyFineAmount
                14,                     // gracePeriodDays
                new BigDecimal("50.00") // maxFineAmount
        );
        service = new LibraryCatalogService(bookCatalogPort, properties);

        serviceLogger = (Logger) LoggerFactory.getLogger(LibraryCatalogService.class);
        logAppender = new ListAppender<>();
        logAppender.start();
        serviceLogger.addAppender(logAppender);
    }

    @AfterEach
    void tearDown() {
        serviceLogger.detachAppender(logAppender);
        logAppender.stop();
    }

    private List<String> errorLogMessages() {
        return logAppender.list.stream()
                .filter(event -> event.getLevel() == Level.ERROR)
                .map(ILoggingEvent::getFormattedMessage)
                .toList();
    }

    @Nested
    @DisplayName("1. Happy Path Scenarios")
    class HappyPathTests {

        @Test
        @DisplayName("Registers valid BookRecord, normalizes hyphenated ISBN, and persists via port")
        void registerBook_validPayload_normalizesIsbnAndSaves() {
            BookRecord input = new BookRecord("978-0134685991", "  Effective Java  ", " Joshua Bloch ", 6, 4, false);
            BookRecord expectedSaved = new BookRecord("9780134685991", "Effective Java", "Joshua Bloch", 6, 4, false);
            when(bookCatalogPort.saveBook(expectedSaved)).thenReturn(expectedSaved);

            ServiceResult<BookRecord> result = service.registerBook(input);

            assertThat(result.success()).isTrue();
            assertThat(result.errorCode()).isNull();
            assertThat(result.data()).isEqualTo(expectedSaved);
            assertThat(errorLogMessages()).isEmpty();
            verify(bookCatalogPort, times(1)).saveBook(expectedSaved);
        }

        @Test
        @DisplayName("Borrows available book within externalized quota and computes remaining quota")
        void borrowBook_withinQuotaAndAvailable_returnsReceipt() {
            BookRecord catalogBook = new BookRecord("9780134685991", "Effective Java", "Joshua Bloch", 5, 2, false);
            BorrowReceipt expectedReceipt = new BorrowReceipt("rcpt-101", "member-42", "9780134685991", Instant.parse("2026-01-15T10:00:00Z"), 1);

            when(bookCatalogPort.countActiveBorrowsByMember("member-42")).thenReturn(1);
            when(bookCatalogPort.findByIsbn("9780134685991")).thenReturn(Optional.of(catalogBook));
            when(bookCatalogPort.recordBorrow("member-42", "9780134685991", 1)).thenReturn(expectedReceipt);

            ServiceResult<BorrowReceipt> result = service.borrowBook("member-42", "978-0134685991");

            assertThat(result.success()).isTrue();
            assertThat(result.data()).isEqualTo(expectedReceipt);
            assertThat(result.data().remainingQuota()).isEqualTo(1);
            verify(bookCatalogPort).recordBorrow("member-42", "9780134685991", 1);
        }

        @Test
        @DisplayName("Searches catalog and returns matching records within configured page size")
        void searchCatalog_matchingQuery_returnsFilteredPage() {
            List<BookRecord> pageRows = List.of(
                    new BookRecord("9780134685991", "Effective Java", "Joshua Bloch", 4, 4, false),
                    new BookRecord("9780132350884", "Clean Code", "Robert C. Martin", 3, 2, false)
            );
            when(bookCatalogPort.countAllBooks()).thenReturn(2L);
            when(bookCatalogPort.findBooksPage(0, 10)).thenReturn(pageRows);

            ServiceResult<CatalogPage<BookRecord>> result = service.searchCatalog("effective", 0, 10);

            assertThat(result.success()).isTrue();
            assertThat(result.data().items()).hasSize(1);
            assertThat(result.data().items().getFirst().isbn()).isEqualTo("9780134685991");
            assertThat(result.data().truncatedByLimit()).isFalse();
        }

        @Test
        @DisplayName("Scans valid ISBN batch within configured maxBatchScanSize")
        void scanInventoryBatch_validIsbns_returnsResolvedBooks() {
            BookRecord first = new BookRecord("9780134685991", "Effective Java", "Joshua Bloch", 4, 3, false);
            when(bookCatalogPort.findByIsbn("9780134685991")).thenReturn(Optional.of(first));
            when(bookCatalogPort.findByIsbn("9780596009205")).thenReturn(Optional.empty());

            ServiceResult<List<BookRecord>> result = service.scanInventoryBatch(List.of("978-0134685991", "9780596009205"));

            assertThat(result.success()).isTrue();
            assertThat(result.data()).containsExactly(first);
            verify(bookCatalogPort, times(2)).findByIsbn(any());
        }

        @Test
        @DisplayName("Inspects raw port entry when port returns valid BookRecord")
        void inspectRawPortEntry_validBookRecord_returnsSuccess() {
            BookRecord record = new BookRecord("9780134685991", "Effective Java", "Joshua Bloch", 2, 2, false);
            when(bookCatalogPort.fetchRawCatalogPayload("key-1")).thenReturn(record);

            ServiceResult<BookRecord> result = service.inspectRawPortEntry("key-1");

            assertThat(result.success()).isTrue();
            assertThat(result.data()).isEqualTo(record);
        }

        @Test
        @DisplayName("Returns book on time within grace period with zero fine and ArgumentCaptor copy check")
        void returnBook_withinGracePeriod_capturesIncrementedCopiesAndZeroFine() {
            BookRecord existing = new BookRecord("9780134685991", "Effective Java", "Joshua Bloch", 5, 2, false);
            BookRecord saved = new BookRecord("9780134685991", "Effective Java", "Joshua Bloch", 5, 3, false);
            ReturnReceipt portReceipt = new ReturnReceipt(
                    "ret-101", "member-42", "9780134685991", 10, 0, new BigDecimal("0.00"), 3, Instant.parse("2026-02-01T12:00:00Z")
            );

            when(bookCatalogPort.findByIsbn("9780134685991")).thenReturn(Optional.of(existing));
            when(bookCatalogPort.saveBook(any(BookRecord.class))).thenReturn(saved);
            when(bookCatalogPort.recordReturn(eq("member-42"), eq("9780134685991"), eq(0), any(BigDecimal.class), eq(3)))
                    .thenReturn(portReceipt);

            ServiceResult<ReturnReceipt> result = service.returnBook("member-42", "978-0134685991", 10);

            assertThat(result.success()).isTrue();
            verify(bookCatalogPort).saveBook(bookRecordCaptor.capture());
            assertThat(bookRecordCaptor.getValue().availableCopies()).isEqualTo(3);
            assertThat(bookRecordCaptor.getValue().totalCopies()).isEqualTo(5);

            verify(bookCatalogPort).recordReturn(eq("member-42"), eq("9780134685991"), eq(0), fineAmountCaptor.capture(), eq(3));
            assertThat(fineAmountCaptor.getValue()).isEqualByComparingTo("0.00");
            assertThat(result.data().overdueDays()).isZero();
            assertThat(result.data().updatedAvailableCopies()).isEqualTo(3);
        }

        @Test
        @DisplayName("Returns overdue book and uses ArgumentCaptor to verify saved copies and calculated daily fine")
        void returnBook_overdue_capturesExactSavedCopyCountAndFineAmount() {
            BookRecord existing = new BookRecord("9780132350884", "Clean Code", "Robert C. Martin", 4, 1, false);
            BookRecord saved = new BookRecord("9780132350884", "Clean Code", "Robert C. Martin", 4, 2, false);
            ReturnReceipt portReceipt = new ReturnReceipt(
                    "ret-202", "member-88", "9780132350884", 21, 7, new BigDecimal("3.50"), 2, Instant.parse("2026-02-05T09:30:00Z")
            );

            when(bookCatalogPort.findByIsbn("9780132350884")).thenReturn(Optional.of(existing));
            when(bookCatalogPort.saveBook(any(BookRecord.class))).thenReturn(saved);
            when(bookCatalogPort.recordReturn(eq("member-88"), eq("9780132350884"), eq(7), any(BigDecimal.class), eq(2)))
                    .thenReturn(portReceipt);

            ServiceResult<ReturnReceipt> result = service.returnBook("member-88", "9780132350884", 21);

            assertThat(result.success()).isTrue();
            verify(bookCatalogPort).saveBook(bookRecordCaptor.capture());
            BookRecord capturedBook = bookRecordCaptor.getValue();
            assertThat(capturedBook.availableCopies()).isEqualTo(2);
            assertThat(capturedBook.totalCopies()).isEqualTo(4);

            verify(bookCatalogPort).recordReturn(eq("member-88"), eq("9780132350884"), eq(7), fineAmountCaptor.capture(), eq(2));
            assertThat(fineAmountCaptor.getValue()).isEqualByComparingTo("3.50");
            assertThat(result.data().fineAmount()).isEqualByComparingTo("3.50");
            assertThat(result.data().overdueDays()).isEqualTo(7);
        }
    }

    @Nested
    @DisplayName("2. Empty Repositories, Nulls & Boundary Inputs")
    class EmptyAndBoundaryInputTests {

        @Test
        @DisplayName("Rejects null registration input upfront with SLF4J error log")
        void registerBook_nullPayload_logsErrorAndRejects() {
            ServiceResult<BookRecord> result = service.registerBook(null);

            assertThat(result.success()).isFalse();
            assertThat(result.errorCode()).isEqualTo(ErrorCode.INVALID_INPUT);
            assertThat(result.message()).contains("must not be null");
            assertThat(errorLogMessages()).anyMatch(msg -> msg.contains("null"));
            verifyNoInteractions(bookCatalogPort);
        }

        @Test
        @DisplayName("Rejects invalid ISBN and availableCopies > totalCopies upfront")
        void registerBook_invalidDomainFields_logsErrorAndRejects() {
            BookRecord badIsbn = new BookRecord("ABC-123", "Title", "Author", 2, 1, false);
            BookRecord badCopies = new BookRecord("9780134685991", "Title", "Author", 2, 5, false);

            ServiceResult<BookRecord> isbnResult = service.registerBook(badIsbn);
            ServiceResult<BookRecord> copiesResult = service.registerBook(badCopies);

            assertThat(isbnResult.success()).isFalse();
            assertThat(isbnResult.errorCode()).isEqualTo(ErrorCode.INVALID_INPUT);
            assertThat(copiesResult.success()).isFalse();
            assertThat(copiesResult.errorCode()).isEqualTo(ErrorCode.INVALID_INPUT);
            assertThat(copiesResult.message()).contains("cannot exceed total copies");
            assertThat(errorLogMessages()).hasSize(2);
            verifyNoInteractions(bookCatalogPort);
        }

        @Test
        @DisplayName("Denies borrow when member reaches exact externalized maxBorrowLimit")
        void borrowBook_atExactMaxBorrowLimit_returnsBorrowLimitExceeded() {
            when(bookCatalogPort.countActiveBorrowsByMember("member-99")).thenReturn(3);

            ServiceResult<BorrowReceipt> result = service.borrowBook("member-99", "9780134685991");

            assertThat(result.success()).isFalse();
            assertThat(result.errorCode()).isEqualTo(ErrorCode.BORROW_LIMIT_EXCEEDED);
            assertThat(result.message()).contains("maximum borrow limit of 3");
            verify(bookCatalogPort, times(1)).countActiveBorrowsByMember("member-99");
            verify(bookCatalogPort, times(0)).findByIsbn(any());
        }

        @Test
        @DisplayName("Denies borrow cleanly for missing, archived, or zero-copy books")
        void borrowBook_unavailableStates_returnsClearErrors() {
            when(bookCatalogPort.countActiveBorrowsByMember("member-1")).thenReturn(0);
            when(bookCatalogPort.findByIsbn("9780000000001")).thenReturn(Optional.empty());
            when(bookCatalogPort.findByIsbn("9780000000002")).thenReturn(Optional.of(
                    new BookRecord("9780000000002", "Old Manual", "Unknown", 2, 2, true)));
            when(bookCatalogPort.findByIsbn("9780000000003")).thenReturn(Optional.of(
                    new BookRecord("9780000000003", "Popular Book", "Author", 3, 0, false)));

            assertThat(service.borrowBook("member-1", "9780000000001").errorCode()).isEqualTo(ErrorCode.BOOK_NOT_FOUND);
            assertThat(service.borrowBook("member-1", "9780000000002").errorCode()).isEqualTo(ErrorCode.BOOK_ARCHIVED);
            assertThat(service.borrowBook("member-1", "9780000000003").errorCode()).isEqualTo(ErrorCode.NO_COPIES_AVAILABLE);
        }

        @Test
        @DisplayName("Handles empty repository gracefully during catalog search")
        void searchCatalog_emptyRepository_returnsEmptyPage() {
            when(bookCatalogPort.countAllBooks()).thenReturn(0L);

            ServiceResult<CatalogPage<BookRecord>> result = service.searchCatalog("distributed systems", 0, 10);

            assertThat(result.success()).isTrue();
            assertThat(result.data().items()).isEmpty();
            assertThat(result.data().totalCount()).isZero();
            verify(bookCatalogPort, times(1)).countAllBooks();
            verify(bookCatalogPort, times(0)).findBooksPage(anyInt(), anyInt());
        }

        @Test
        @DisplayName("Handles empty and null batch scan inputs cleanly")
        void scanInventoryBatch_emptyOrNull_behavesPredictably() {
            ServiceResult<List<BookRecord>> emptyResult = service.scanInventoryBatch(List.of());
            ServiceResult<List<BookRecord>> nullResult = service.scanInventoryBatch(null);

            assertThat(emptyResult.success()).isTrue();
            assertThat(emptyResult.data()).isEmpty();
            assertThat(nullResult.success()).isFalse();
            assertThat(nullResult.errorCode()).isEqualTo(ErrorCode.INVALID_INPUT);
            assertThat(errorLogMessages()).anyMatch(msg -> msg.contains("null"));
            verifyNoInteractions(bookCatalogPort);
        }

        @Test
        @DisplayName("Rejects invalid return inputs, missing book, and full-capacity return without mutating copies")
        void returnBook_invalidBoundaryOrFullCapacity_rejectsCleanly() {
            ServiceResult<ReturnReceipt> negativeDays = service.returnBook("member-1", "9780134685991", -2);
            assertThat(negativeDays.success()).isFalse();
            assertThat(negativeDays.errorCode()).isEqualTo(ErrorCode.INVALID_INPUT);
            verifyNoInteractions(bookCatalogPort);

            when(bookCatalogPort.findByIsbn("9780000000001")).thenReturn(Optional.empty());
            ServiceResult<ReturnReceipt> missingBook = service.returnBook("member-1", "9780000000001", 5);
            assertThat(missingBook.errorCode()).isEqualTo(ErrorCode.BOOK_NOT_FOUND);

            BookRecord fullCapacity = new BookRecord("9780134685991", "Effective Java", "Joshua Bloch", 4, 4, false);
            when(bookCatalogPort.findByIsbn("9780134685991")).thenReturn(Optional.of(fullCapacity));
            ServiceResult<ReturnReceipt> atCapacity = service.returnBook("member-1", "9780134685991", 5);
            assertThat(atCapacity.success()).isFalse();
            assertThat(atCapacity.errorCode()).isEqualTo(ErrorCode.COPIES_ALREADY_AT_CAPACITY);
            verify(bookCatalogPort, never()).saveBook(any());
        }
    }

    @Nested
    @DisplayName("3. Very Large Datasets & Externalized Cap Enforcement")
    class LargeDatasetAndCapEnforcementTests {

        @Test
        @DisplayName("Caps oversized page request to externalized maxPageSize on 5,000-record catalog")
        void searchCatalog_5000Records_capsPageSizeAtMaxPageSize() {
            List<BookRecord> cappedBatch = IntStream.range(0, 25)
                    .mapToObj(i -> new BookRecord(
                            String.format("97800000%05d", i),
                            "Engineering Volume " + i,
                            "Author " + i,
                            10,
                            5,
                            false))
                    .toList();

            when(bookCatalogPort.countAllBooks()).thenReturn(5_000L);
            when(bookCatalogPort.findBooksPage(50, 25)).thenReturn(cappedBatch);

            ServiceResult<CatalogPage<BookRecord>> result = service.searchCatalog("", 2, 1_500);

            assertThat(result.success()).isTrue();
            assertThat(result.data().totalCount()).isEqualTo(5_000L);
            assertThat(result.data().pageSize()).isEqualTo(25);
            assertThat(result.data().items()).hasSize(25);
            assertThat(result.data().truncatedByLimit()).isTrue();
            assertThat(result.warnings()).anyMatch(w -> w.contains("maxPageSize=25"));
            verify(bookCatalogPort).findBooksPage(50, 25);
        }

        @Test
        @DisplayName("Truncates oversized repository page return exceeding maxPageSize")
        void searchCatalog_repositoryIgnoresLimitAndReturns2000Rows_truncatesToCap() {
            List<BookRecord> oversizedRows = IntStream.range(0, 2_000)
                    .mapToObj(i -> new BookRecord(
                            String.format("97810000%05d", i),
                            "Systems Handbook " + i,
                            "Author " + i,
                            3,
                            3,
                            false))
                    .toList();

            when(bookCatalogPort.countAllBooks()).thenReturn(2_000L);
            when(bookCatalogPort.findBooksPage(0, 25)).thenReturn(oversizedRows);

            ServiceResult<CatalogPage<BookRecord>> result = service.searchCatalog("systems", 0, 25);

            assertThat(result.success()).isTrue();
            assertThat(result.data().items()).hasSize(25);
            assertThat(result.data().truncatedByLimit()).isTrue();
            assertThat(result.warnings()).anyMatch(w -> w.contains("2000"));
        }

        @Test
        @DisplayName("Applies configured defaultPageSize when requestedPageSize is zero or negative")
        void searchCatalog_nonPositivePageSize_usesDefaultPageSize() {
            when(bookCatalogPort.countAllBooks()).thenReturn(50L);
            when(bookCatalogPort.findBooksPage(0, 10)).thenReturn(List.of());

            ServiceResult<CatalogPage<BookRecord>> result = service.searchCatalog("", 0, 0);

            assertThat(result.success()).isTrue();
            assertThat(result.data().pageSize()).isEqualTo(10);
            verify(bookCatalogPort).findBooksPage(0, 10);
        }

        @Test
        @DisplayName("Rejects batch scans exceeding maxBatchScanSize upfront before calling port")
        void scanInventoryBatch_3000Isbns_exceedsMaxBatchScanSize_rejectsUpfront() {
            List<String> oversizedBatch = IntStream.range(0, 3_000)
                    .mapToObj(i -> String.format("97820000%05d", i))
                    .toList();

            ServiceResult<List<BookRecord>> result = service.scanInventoryBatch(oversizedBatch);

            assertThat(result.success()).isFalse();
            assertThat(result.errorCode()).isEqualTo(ErrorCode.BATCH_LIMIT_EXCEEDED);
            assertThat(result.message()).contains("3000").contains("50");
            assertThat(errorLogMessages()).anyMatch(msg -> msg.contains("maxBatchScanSize=50"));
            verifyNoInteractions(bookCatalogPort);
        }

        @Test
        @DisplayName("Allows batch scan at exact maxBatchScanSize boundary with high-volume scale")
        void scanInventoryBatch_atExactConfiguredBoundary_succeeds() {
            LibraryCatalogProperties largeCapProps = new LibraryCatalogProperties(
                    5, 1_000, 100, 20, 120, true,
                    new BigDecimal("0.50"), 14, new BigDecimal("50.00")
            );
            LibraryCatalogService highScaleService = new LibraryCatalogService(bookCatalogPort, largeCapProps);

            List<String> exactBoundaryBatch = IntStream.range(0, 1_000)
                    .mapToObj(i -> String.format("97830000%05d", i))
                    .toList();
            when(bookCatalogPort.findByIsbn(any())).thenReturn(Optional.empty());

            ServiceResult<List<BookRecord>> result = highScaleService.scanInventoryBatch(exactBoundaryBatch);

            assertThat(result.success()).isTrue();
            verify(bookCatalogPort, times(1_000)).findByIsbn(any());
        }

        @Test
        @DisplayName("Rejects search query exceeding maxQueryLength upfront")
        void searchCatalog_oversizedQuery_rejectsUpfront() {
            String hugeQuery = "a".repeat(81);

            ServiceResult<CatalogPage<BookRecord>> result = service.searchCatalog(hugeQuery, 0, 10);

            assertThat(result.success()).isFalse();
            assertThat(result.errorCode()).isEqualTo(ErrorCode.INVALID_INPUT);
            assertThat(result.message()).contains("80");
            assertThat(errorLogMessages()).anyMatch(msg -> msg.contains("maxQueryLength=80"));
            verifyNoInteractions(bookCatalogPort);
        }

        @Test
        @DisplayName("Caps extreme 10,000-day overdue fine at externalized maxFineAmount using ArgumentCaptor")
        void returnBook_extremeOverdueDuration_capsFineAtMaxFineAmount() {
            BookRecord existing = new BookRecord("9780134685991", "Effective Java", "Joshua Bloch", 5, 1, false);
            BookRecord saved = new BookRecord("9780134685991", "Effective Java", "Joshua Bloch", 5, 2, false);
            ReturnReceipt portReceipt = new ReturnReceipt(
                    "ret-cap", "member-old", "9780134685991", 10_014, 10_000, new BigDecimal("50.00"), 2, Instant.now()
            );

            when(bookCatalogPort.findByIsbn("9780134685991")).thenReturn(Optional.of(existing));
            when(bookCatalogPort.saveBook(any(BookRecord.class))).thenReturn(saved);
            when(bookCatalogPort.recordReturn(eq("member-old"), eq("9780134685991"), eq(10_000), any(BigDecimal.class), eq(2)))
                    .thenReturn(portReceipt);

            ServiceResult<ReturnReceipt> result = service.returnBook("member-old", "9780134685991", 10_014);

            assertThat(result.success()).isTrue();
            verify(bookCatalogPort).recordReturn(eq("member-old"), eq("9780134685991"), eq(10_000), fineAmountCaptor.capture(), eq(2));
            assertThat(fineAmountCaptor.getValue()).isEqualByComparingTo("50.00");
            assertThat(result.warnings()).anyMatch(w -> w.contains("maxFineAmount=50.00"));
        }
    }

    @Nested
    @DisplayName("4. Wrong Runtime Types & Mocked Repository Failures")
    class WrongRuntimeTypeAndPortFailureTests {

        @Test
        @DisplayName("Rejects wrong runtime type passed to registerBook without ClassCastException")
        void registerBook_wrongRuntimeType_logsErrorAndReturnsFailure() {
            Map<String, Object> wrongPayload = Map.of("isbn", "9780134685991");

            ServiceResult<BookRecord> result = service.registerBook(wrongPayload);

            assertThat(result.success()).isFalse();
            assertThat(result.errorCode()).isEqualTo(ErrorCode.WRONG_RUNTIME_TYPE);
            assertThat(result.message()).contains("Expected BookRecord payload");
            assertThat(errorLogMessages()).anyMatch(msg -> msg.contains("wrong runtime type"));
            verifyNoInteractions(bookCatalogPort);
        }

        @Test
        @DisplayName("Rejects wrong runtime types passed to borrowBook")
        void borrowBook_nonStringInputs_logsErrorAndReturnsFailure() {
            ServiceResult<BorrowReceipt> result = service.borrowBook(12345, List.of("9780134685991"));

            assertThat(result.success()).isFalse();
            assertThat(result.errorCode()).isEqualTo(ErrorCode.WRONG_RUNTIME_TYPE);
            assertThat(result.message()).contains("java.lang.Integer");
            assertThat(errorLogMessages()).anyMatch(msg -> msg.contains("wrong runtime type"));
            verifyNoInteractions(bookCatalogPort);
        }

        @Test
        @DisplayName("Rejects mixed runtime types inside batch scan list before calling port")
        void scanInventoryBatch_mixedRuntimeTypes_logsIndexAndType() {
            List<Object> mixedBatch = new ArrayList<>();
            mixedBatch.add("9780134685991");
            mixedBatch.add(404);

            ServiceResult<List<BookRecord>> result = service.scanInventoryBatch(mixedBatch);

            assertThat(result.success()).isFalse();
            assertThat(result.errorCode()).isEqualTo(ErrorCode.WRONG_RUNTIME_TYPE);
            assertThat(result.message()).contains("index 1").contains("java.lang.Integer");
            assertThat(errorLogMessages()).anyMatch(msg -> msg.contains("index 1") && msg.contains("java.lang.Integer"));
            verifyNoInteractions(bookCatalogPort);
        }

        @Test
        @DisplayName("Handles unexpected runtime type returned by raw port lookup without crashing")
        void inspectRawPortEntry_portReturnsWrongRuntimeType_logsErrorAndReturnsFailure() {
            when(bookCatalogPort.fetchRawCatalogPayload("legacy-99"))
                    .thenReturn(Map.of("unexpected", "schema"));

            ServiceResult<BookRecord> result = service.inspectRawPortEntry("legacy-99");

            assertThat(result.success()).isFalse();
            assertThat(result.errorCode()).isEqualTo(ErrorCode.WRONG_RUNTIME_TYPE);
            assertThat(result.message()).contains("unexpected runtime type");
            assertThat(errorLogMessages()).anyMatch(msg -> msg.contains("failed runtime type check"));
        }

        @Test
        @DisplayName("Survives mocked CatalogPersistenceException during book save with SLF4J error log")
        void registerBook_portThrowsPersistenceException_returnsNonCrashingFailure() {
            BookRecord input = new BookRecord("9780134685991", "Effective Java", "Joshua Bloch", 4, 4, false);
            when(bookCatalogPort.saveBook(any())).thenThrow(new CatalogPersistenceException("Connection pool exhausted"));

            ServiceResult<BookRecord> result = service.registerBook(input);

            assertThat(result.success()).isFalse();
            assertThat(result.errorCode()).isEqualTo(ErrorCode.REPOSITORY_FAILURE);
            assertThat(result.message()).contains("Connection pool exhausted");
            assertThat(errorLogMessages()).anyMatch(msg -> msg.contains("Connection pool exhausted"));
        }

        @Test
        @DisplayName("Survives mocked unexpected RuntimeException during borrow without crashing")
        void borrowBook_portThrowsUnexpectedRuntimeException_returnsNonCrashingFailure() {
            when(bookCatalogPort.countActiveBorrowsByMember("member-7"))
                    .thenThrow(new IllegalStateException("Driver socket reset"));

            ServiceResult<BorrowReceipt> result = service.borrowBook("member-7", "9780134685991");

            assertThat(result.success()).isFalse();
            assertThat(result.errorCode()).isEqualTo(ErrorCode.UNEXPECTED_ERROR);
            assertThat(errorLogMessages()).anyMatch(msg -> msg.contains("Driver socket reset"));
        }

        @Test
        @DisplayName("Survives mocked CatalogPersistenceException during catalog search")
        void searchCatalog_portThrowsPersistenceException_logsErrorAndReturnsFailure() {
            when(bookCatalogPort.countAllBooks()).thenThrow(new CatalogPersistenceException("Read replica timeout"));

            ServiceResult<CatalogPage<BookRecord>> result = service.searchCatalog("java", 0, 10);

            assertThat(result.success()).isFalse();
            assertThat(result.errorCode()).isEqualTo(ErrorCode.REPOSITORY_FAILURE);
            assertThat(result.message()).contains("Read replica timeout");
            assertThat(errorLogMessages()).anyMatch(msg -> msg.contains("Read replica timeout"));
        }

        @Test
        @DisplayName("Survives mocked CatalogPersistenceException mid-batch scan")
        void scanInventoryBatch_portThrowsMidBatch_logsErrorAndReturnsFailure() {
            when(bookCatalogPort.findByIsbn("9780134685991"))
                    .thenReturn(Optional.of(new BookRecord("9780134685991", "Effective Java", "Joshua Bloch", 2, 2, false)));
            when(bookCatalogPort.findByIsbn("9780132350884"))
                    .thenThrow(new CatalogPersistenceException("Deadlock detected"));

            ServiceResult<List<BookRecord>> result = service.scanInventoryBatch(List.of("9780134685991", "9780132350884"));

            assertThat(result.success()).isFalse();
            assertThat(result.errorCode()).isEqualTo(ErrorCode.REPOSITORY_FAILURE);
            assertThat(result.message()).contains("Deadlock detected");
            assertThat(errorLogMessages()).anyMatch(msg -> msg.contains("Deadlock detected"));
        }

        @Test
        @DisplayName("Guards against corrupted negative repository counts or null borrow receipt")
        void borrowBook_corruptedPortResponses_logsErrorAndReturnsRepositoryFailure() {
            when(bookCatalogPort.countActiveBorrowsByMember("member-neg")).thenReturn(-1);
            ServiceResult<BorrowReceipt> negResult = service.borrowBook("member-neg", "9780134685991");

            when(bookCatalogPort.countActiveBorrowsByMember("member-null")).thenReturn(0);
            when(bookCatalogPort.findByIsbn("9780134685991")).thenReturn(Optional.of(
                    new BookRecord("9780134685991", "Effective Java", "Joshua Bloch", 2, 1, false)));
            when(bookCatalogPort.recordBorrow(eq("member-null"), eq("9780134685991"), eq(2))).thenReturn(null);
            ServiceResult<BorrowReceipt> nullReceiptResult = service.borrowBook("member-null", "9780134685991");

            assertThat(negResult.success()).isFalse();
            assertThat(negResult.errorCode()).isEqualTo(ErrorCode.REPOSITORY_FAILURE);
            assertThat(nullReceiptResult.success()).isFalse();
            assertThat(nullReceiptResult.errorCode()).isEqualTo(ErrorCode.REPOSITORY_FAILURE);
            assertThat(errorLogMessages()).hasSize(2);
        }

        @Test
        @DisplayName("Rejects wrong runtime types passed to returnBook with SLF4J error log")
        void returnBook_wrongRuntimeTypeArguments_logsErrorAndRejects() {
            ServiceResult<ReturnReceipt> result = service.returnBook("member-1", "9780134685991", "twenty-days");

            assertThat(result.success()).isFalse();
            assertThat(result.errorCode()).isEqualTo(ErrorCode.WRONG_RUNTIME_TYPE);
            assertThat(result.message()).contains("java.lang.String");
            assertThat(errorLogMessages()).anyMatch(msg -> msg.contains("wrong runtime type"));
            verifyNoInteractions(bookCatalogPort);
        }

        @Test
        @DisplayName("Survives mocked CatalogPersistenceException during returnBook save without crashing")
        void returnBook_portThrowsOnSave_logsErrorAndSkipsRecordReturn() {
            BookRecord existing = new BookRecord("9780134685991", "Effective Java", "Joshua Bloch", 4, 2, false);
            when(bookCatalogPort.findByIsbn("9780134685991")).thenReturn(Optional.of(existing));
            when(bookCatalogPort.saveBook(any(BookRecord.class)))
                    .thenThrow(new CatalogPersistenceException("Primary write node unavailable"));

            ServiceResult<ReturnReceipt> result = service.returnBook("member-1", "9780134685991", 18);

            assertThat(result.success()).isFalse();
            assertThat(result.errorCode()).isEqualTo(ErrorCode.REPOSITORY_FAILURE);
            assertThat(result.message()).contains("Primary write node unavailable");
            assertThat(errorLogMessages()).anyMatch(msg -> msg.contains("Primary write node unavailable"));
            verify(bookCatalogPort, never()).recordReturn(any(), any(), anyInt(), any(), anyInt());
        }
    }
}
