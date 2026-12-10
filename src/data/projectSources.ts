export interface JUnitTestSpec {
  id: string;
  suite:
    | 'Happy Path'
    | 'Empty & Boundary'
    | 'Large Dataset & Caps'
    | 'Type & Port Failures'
    | 'E2E Integration';
  methodName: string;
  displayName: string;
  mockitoSetup: string;
  assertions: string;
  durationMs: number;
}

export interface ProjectSourceFile {
  path: string;
  category:
    | 'Service & Port'
    | 'Config & Build'
    | 'JUnit 5 & Mockito'
    | 'E2E Integration'
    | 'CI & Docs';
  language: 'java' | 'yaml' | 'xml' | 'markdown';
  summary: string;
  content: string;
}

export const JUNIT_TEST_SPECS: JUnitTestSpec[] = [
  {
    id: 'hp-1',
    suite: 'Happy Path',
    methodName: 'registerBook_validPayload_normalizesIsbnAndSaves',
    displayName: 'Registers valid BookRecord, normalizes hyphenated ISBN, and persists via port',
    mockitoSetup: 'when(bookCatalogPort.saveBook(expectedSaved)).thenReturn(expectedSaved)',
    assertions: 'result.success() == true · normalized ISBN 9780134685991 · 0 ERROR logs · verify(port, times(1)).saveBook(...)',
    durationMs: 14,
  },
  {
    id: 'hp-2',
    suite: 'Happy Path',
    methodName: 'borrowBook_withinQuotaAndAvailable_returnsReceipt',
    displayName: 'Borrows available book within externalized quota and computes remaining quota',
    mockitoSetup: 'countActiveBorrowsByMember -> 1; findByIsbn -> Optional.of(book); recordBorrow -> BorrowReceipt',
    assertions: 'result.success() == true · remainingQuota == 1 · verify(port).recordBorrow(...)',
    durationMs: 11,
  },
  {
    id: 'hp-3',
    suite: 'Happy Path',
    methodName: 'searchCatalog_matchingQuery_returnsFilteredPage',
    displayName: 'Searches catalog and returns matching records within configured page size',
    mockitoSetup: 'countAllBooks -> 2L; findBooksPage(0, 10) -> [Effective Java, Clean Code]',
    assertions: 'items.size() == 1 · truncatedByLimit == false',
    durationMs: 9,
  },
  {
    id: 'hp-4',
    suite: 'Happy Path',
    methodName: 'scanInventoryBatch_validIsbns_returnsResolvedBooks',
    displayName: 'Scans valid ISBN batch within configured maxBatchScanSize',
    mockitoSetup: 'findByIsbn("9780134685991") -> Optional.of(first); findByIsbn("9780596009205") -> empty',
    assertions: 'data containsExactly(first) · verify(port, times(2)).findByIsbn(any())',
    durationMs: 8,
  },
  {
    id: 'hp-5',
    suite: 'Happy Path',
    methodName: 'inspectRawPortEntry_validBookRecord_returnsSuccess',
    displayName: 'Inspects raw port entry when port returns valid BookRecord',
    mockitoSetup: 'when(bookCatalogPort.fetchRawCatalogPayload("key-1")).thenReturn(record)',
    assertions: 'result.success() == true · data equals BookRecord',
    durationMs: 6,
  },
  {
    id: 'eb-1',
    suite: 'Empty & Boundary',
    methodName: 'registerBook_nullPayload_logsErrorAndRejects',
    displayName: 'Rejects null registration input upfront with SLF4J error log',
    mockitoSetup: 'No stubbing required (upfront guard)',
    assertions: 'errorCode == INVALID_INPUT · Logback ListAppender has ERROR · verifyNoInteractions(port)',
    durationMs: 5,
  },
  {
    id: 'eb-2',
    suite: 'Empty & Boundary',
    methodName: 'registerBook_invalidDomainFields_logsErrorAndRejects',
    displayName: 'Rejects invalid ISBN and availableCopies > totalCopies upfront',
    mockitoSetup: 'No stubbing required (upfront guard)',
    assertions: '2 INVALID_INPUT failures · 2 SLF4J ERROR logs · verifyNoInteractions(port)',
    durationMs: 6,
  },
  {
    id: 'eb-3',
    suite: 'Empty & Boundary',
    methodName: 'borrowBook_atExactMaxBorrowLimit_returnsBorrowLimitExceeded',
    displayName: 'Denies borrow when member reaches exact externalized maxBorrowLimit',
    mockitoSetup: 'when(bookCatalogPort.countActiveBorrowsByMember("member-99")).thenReturn(3)',
    assertions: 'errorCode == BORROW_LIMIT_EXCEEDED · findByIsbn never invoked',
    durationMs: 7,
  },
  {
    id: 'eb-4',
    suite: 'Empty & Boundary',
    methodName: 'borrowBook_unavailableStates_returnsClearErrors',
    displayName: 'Denies borrow cleanly for missing, archived, or zero-copy books',
    mockitoSetup: 'findByIsbn returns empty / archived=true / availableCopies=0',
    assertions: 'BOOK_NOT_FOUND · BOOK_ARCHIVED · NO_COPIES_AVAILABLE',
    durationMs: 9,
  },
  {
    id: 'eb-5',
    suite: 'Empty & Boundary',
    methodName: 'searchCatalog_emptyRepository_returnsEmptyPage',
    displayName: 'Handles empty repository gracefully during catalog search',
    mockitoSetup: 'when(bookCatalogPort.countAllBooks()).thenReturn(0L)',
    assertions: 'result.success() == true · totalCount == 0 · findBooksPage never called',
    durationMs: 5,
  },
  {
    id: 'eb-6',
    suite: 'Empty & Boundary',
    methodName: 'scanInventoryBatch_emptyOrNull_behavesPredictably',
    displayName: 'Handles empty and null batch scan inputs cleanly',
    mockitoSetup: 'No stubbing required',
    assertions: 'empty list -> ok([]) · null -> INVALID_INPUT + ERROR log · verifyNoInteractions(port)',
    durationMs: 4,
  },
  {
    id: 'ld-1',
    suite: 'Large Dataset & Caps',
    methodName: 'searchCatalog_5000Records_capsPageSizeAtMaxPageSize',
    displayName: 'Caps oversized page request to externalized maxPageSize on 5,000-record catalog',
    mockitoSetup: 'countAllBooks -> 5000L; findBooksPage(50, 25) -> 25 BookRecords',
    assertions: 'pageSize == 25 · truncatedByLimit == true · warning contains maxPageSize=25',
    durationMs: 18,
  },
  {
    id: 'ld-2',
    suite: 'Large Dataset & Caps',
    methodName: 'searchCatalog_repositoryIgnoresLimitAndReturns2000Rows_truncatesToCap',
    displayName: 'Truncates oversized repository page return exceeding maxPageSize',
    mockitoSetup: 'countAllBooks -> 2000L; findBooksPage(0, 25) returns 2,000 rows',
    assertions: 'items.size() == 25 · truncatedByLimit == true · warning reports 2000 rows',
    durationMs: 16,
  },
  {
    id: 'ld-3',
    suite: 'Large Dataset & Caps',
    methodName: 'searchCatalog_nonPositivePageSize_usesDefaultPageSize',
    displayName: 'Applies configured defaultPageSize when requestedPageSize is zero or negative',
    mockitoSetup: 'countAllBooks -> 50L; findBooksPage(0, 10) -> List.of()',
    assertions: 'pageSize == 10 · verify(port).findBooksPage(0, 10)',
    durationMs: 6,
  },
  {
    id: 'ld-4',
    suite: 'Large Dataset & Caps',
    methodName: 'scanInventoryBatch_3000Isbns_exceedsMaxBatchScanSize_rejectsUpfront',
    displayName: 'Rejects batch scans exceeding maxBatchScanSize upfront before calling port',
    mockitoSetup: '3,000-ISBN input list against maxBatchScanSize=50',
    assertions: 'errorCode == BATCH_LIMIT_EXCEEDED · ERROR log emitted · verifyNoInteractions(port)',
    durationMs: 10,
  },
  {
    id: 'ld-5',
    suite: 'Large Dataset & Caps',
    methodName: 'scanInventoryBatch_atExactConfiguredBoundary_succeeds',
    displayName: 'Allows batch scan at exact maxBatchScanSize boundary with high-volume scale',
    mockitoSetup: 'maxBatchScanSize=1000 · 1,000-ISBN batch · findByIsbn -> empty',
    assertions: 'result.success() == true · verify(port, times(1000)).findByIsbn(any())',
    durationMs: 24,
  },
  {
    id: 'ld-6',
    suite: 'Large Dataset & Caps',
    methodName: 'searchCatalog_oversizedQuery_rejectsUpfront',
    displayName: 'Rejects search query exceeding maxQueryLength upfront',
    mockitoSetup: '81-char query against maxQueryLength=80',
    assertions: 'errorCode == INVALID_INPUT · ERROR log emitted · verifyNoInteractions(port)',
    durationMs: 5,
  },
  {
    id: 'tp-1',
    suite: 'Type & Port Failures',
    methodName: 'registerBook_wrongRuntimeType_logsErrorAndReturnsFailure',
    displayName: 'Rejects wrong runtime type passed to registerBook without ClassCastException',
    mockitoSetup: 'Passes Map.of("isbn", "9780134685991") to registerBook(Object)',
    assertions: 'errorCode == WRONG_RUNTIME_TYPE · SLF4J ERROR logged · verifyNoInteractions(port)',
    durationMs: 6,
  },
  {
    id: 'tp-2',
    suite: 'Type & Port Failures',
    methodName: 'borrowBook_nonStringInputs_logsErrorAndReturnsFailure',
    displayName: 'Rejects wrong runtime types passed to borrowBook',
    mockitoSetup: 'Passes Integer & List to borrowBook(Object, Object)',
    assertions: 'errorCode == WRONG_RUNTIME_TYPE · message cites java.lang.Integer · verifyNoInteractions(port)',
    durationMs: 5,
  },
  {
    id: 'tp-3',
    suite: 'Type & Port Failures',
    methodName: 'scanInventoryBatch_mixedRuntimeTypes_logsIndexAndType',
    displayName: 'Rejects mixed runtime types inside batch scan list before calling port',
    mockitoSetup: 'List ["9780134685991", 404]',
    assertions: 'errorCode == WRONG_RUNTIME_TYPE · message cites index 1 & Integer · verifyNoInteractions(port)',
    durationMs: 6,
  },
  {
    id: 'tp-4',
    suite: 'Type & Port Failures',
    methodName: 'inspectRawPortEntry_portReturnsWrongRuntimeType_logsErrorAndReturnsFailure',
    displayName: 'Handles unexpected runtime type returned by raw port lookup without crashing',
    mockitoSetup: 'when(port.fetchRawCatalogPayload("legacy-99")).thenReturn(Map.of(...))',
    assertions: 'errorCode == WRONG_RUNTIME_TYPE · SLF4J ERROR logged · no ClassCastException',
    durationMs: 7,
  },
  {
    id: 'tp-5',
    suite: 'Type & Port Failures',
    methodName: 'registerBook_portThrowsPersistenceException_returnsNonCrashingFailure',
    displayName: 'Survives mocked CatalogPersistenceException during book save with SLF4J error log',
    mockitoSetup: 'when(port.saveBook(any())).thenThrow(CatalogPersistenceException("Connection pool exhausted"))',
    assertions: 'errorCode == REPOSITORY_FAILURE · SLF4J ERROR logged · non-crashing return',
    durationMs: 8,
  },
  {
    id: 'tp-6',
    suite: 'Type & Port Failures',
    methodName: 'borrowBook_portThrowsUnexpectedRuntimeException_returnsNonCrashingFailure',
    displayName: 'Survives mocked unexpected RuntimeException during borrow without crashing',
    mockitoSetup: 'when(port.countActiveBorrowsByMember(...)).thenThrow(IllegalStateException("Driver socket reset"))',
    assertions: 'errorCode == UNEXPECTED_ERROR · SLF4J ERROR logged · non-crashing return',
    durationMs: 7,
  },
  {
    id: 'tp-7',
    suite: 'Type & Port Failures',
    methodName: 'searchCatalog_portThrowsPersistenceException_logsErrorAndReturnsFailure',
    displayName: 'Survives mocked CatalogPersistenceException during catalog search',
    mockitoSetup: 'when(port.countAllBooks()).thenThrow(CatalogPersistenceException("Read replica timeout"))',
    assertions: 'errorCode == REPOSITORY_FAILURE · SLF4J ERROR logged',
    durationMs: 6,
  },
  {
    id: 'tp-8',
    suite: 'Type & Port Failures',
    methodName: 'scanInventoryBatch_portThrowsMidBatch_logsErrorAndReturnsFailure',
    displayName: 'Survives mocked CatalogPersistenceException mid-batch scan',
    mockitoSetup: '2nd findByIsbn call throws CatalogPersistenceException("Deadlock detected")',
    assertions: 'errorCode == REPOSITORY_FAILURE · SLF4J ERROR logged',
    durationMs: 8,
  },
  {
    id: 'tp-9',
    suite: 'Type & Port Failures',
    methodName: 'borrowBook_corruptedPortResponses_logsErrorAndReturnsRepositoryFailure',
    displayName: 'Guards against corrupted negative repository counts or null borrow receipt',
    mockitoSetup: 'countActiveBorrowsByMember -> -1; recordBorrow -> null',
    assertions: '2 REPOSITORY_FAILURE results · 2 SLF4J ERROR logs',
    durationMs: 7,
  },
  {
    id: 'cfg-1',
    suite: 'Happy Path',
    methodName: 'LibraryCatalogPropertiesTest.bindsEnvironmentOverridesCleanly',
    displayName: 'Binds externalized environment overrides into @ConfigurationProperties without hardcoded defaults',
    mockitoSetup: 'ApplicationContextRunner with overridden library.catalog.* env properties',
    assertions: 'Context loads · maxBorrowLimit=12 · dailyFineAmount=1.25 · gracePeriodDays=21 · maxFineAmount=75.00',
    durationMs: 42,
  },
  {
    id: 'hp-6',
    suite: 'Happy Path',
    methodName: 'returnBook_withinGracePeriod_capturesIncrementedCopiesAndZeroFine',
    displayName: 'Returns book on time within grace period with zero fine and ArgumentCaptor copy check',
    mockitoSetup: 'findByIsbn -> available=2/5; saveBook & recordReturn stubbed',
    assertions: 'ArgumentCaptor<BookRecord>.availableCopies == 3 · ArgumentCaptor<BigDecimal> == 0.00',
    durationMs: 10,
  },
  {
    id: 'hp-7',
    suite: 'Happy Path',
    methodName: 'returnBook_overdue_capturesExactSavedCopyCountAndFineAmount',
    displayName: 'Returns overdue book and uses ArgumentCaptor to verify saved copies and calculated daily fine',
    mockitoSetup: 'daysBorrowed=21 (grace=14, daily=0.50); saveBook & recordReturn stubbed',
    assertions: 'ArgumentCaptor<BookRecord>.availableCopies == 2 · ArgumentCaptor<BigDecimal> == 3.50 · overdueDays == 7',
    durationMs: 11,
  },
  {
    id: 'eb-7',
    suite: 'Empty & Boundary',
    methodName: 'returnBook_invalidBoundaryOrFullCapacity_rejectsCleanly',
    displayName: 'Rejects invalid return inputs, missing book, and full-capacity return without mutating copies',
    mockitoSetup: 'negative days -> no interactions; missing ISBN -> empty; available==total -> full capacity',
    assertions: 'INVALID_INPUT · BOOK_NOT_FOUND · COPIES_ALREADY_AT_CAPACITY · verify(port, never()).saveBook(...)',
    durationMs: 8,
  },
  {
    id: 'ld-7',
    suite: 'Large Dataset & Caps',
    methodName: 'returnBook_extremeOverdueDuration_capsFineAtMaxFineAmount',
    displayName: 'Caps extreme 10,000-day overdue fine at externalized maxFineAmount using ArgumentCaptor',
    mockitoSetup: 'daysBorrowed=10,014 (10,000 overdue days) against maxFineAmount=50.00',
    assertions: 'ArgumentCaptor<BigDecimal> == 50.00 · warning contains maxFineAmount=50.00',
    durationMs: 9,
  },
  {
    id: 'tp-10',
    suite: 'Type & Port Failures',
    methodName: 'returnBook_wrongRuntimeTypeArguments_logsErrorAndRejects',
    displayName: 'Rejects wrong runtime types passed to returnBook with SLF4J error log',
    mockitoSetup: 'Passes String "twenty-days" instead of Integer to returnBook(Object, Object, Object)',
    assertions: 'errorCode == WRONG_RUNTIME_TYPE · SLF4J ERROR logged · verifyNoInteractions(port)',
    durationMs: 6,
  },
  {
    id: 'tp-11',
    suite: 'Type & Port Failures',
    methodName: 'returnBook_portThrowsOnSave_logsErrorAndSkipsRecordReturn',
    displayName: 'Survives mocked CatalogPersistenceException during returnBook save without crashing',
    mockitoSetup: 'when(port.saveBook(any())).thenThrow(CatalogPersistenceException("Primary write node unavailable"))',
    assertions: 'errorCode == REPOSITORY_FAILURE · SLF4J ERROR logged · verify(port, never()).recordReturn(...)',
    durationMs: 8,
  },
  {
    id: 'e2e-1',
    suite: 'E2E Integration',
    methodName: 'LibraryCatalogMockMvcIntegrationTest.fullLifecycle_registerSearchBorrowReturn_persistsStateEndToEnd',
    displayName: 'Executes HTTP POST /books -> GET /books -> POST /borrows -> POST /returns against SQL schema',
    mockitoSetup: 'MockMvc + JdbcBookCatalogAdapter + H2 PostgreSQL-mode SQL',
    assertions: '201 Created -> 200 OK -> SQL available_copies=2 -> overdueDays=7, fineAmount=3.50, active=FALSE',
    durationMs: 68,
  },
  {
    id: 'e2e-2',
    suite: 'E2E Integration',
    methodName: 'LibraryCatalogMockMvcIntegrationTest.emptyCatalogAndEmptyBatch_returnCleanOkResponses',
    displayName: 'Handles empty SQL catalog and empty HTTP batch scan payload gracefully',
    mockitoSetup: 'MockMvc GET /books & POST /batch-scan against empty SQL tables',
    assertions: '200 OK · totalCount == 0 · items.length == 0 · 0 ERROR logs',
    durationMs: 24,
  },
  {
    id: 'e2e-3',
    suite: 'E2E Integration',
    methodName: 'LibraryCatalogMockMvcIntegrationTest.borrowQuotaAndFullCapacityReturn_enforceBoundaries',
    displayName: 'Enforces externalized maxBorrowLimit=2 and rejects full-capacity return with 409 Conflict',
    mockitoSetup: 'MockMvc + H2 JDBC inserts + sequential POST /borrows & POST /returns',
    assertions: '409 COPIES_ALREADY_AT_CAPACITY · 3rd borrow -> 409 BORROW_LIMIT_EXCEEDED',
    durationMs: 31,
  },
  {
    id: 'e2e-4',
    suite: 'E2E Integration',
    methodName: 'LibraryCatalogMockMvcIntegrationTest.invalidInputs_rejectedUpfrontWithErrorLogs',
    displayName: 'Rejects invalid ISBN and negative daysBorrowed over HTTP with 400 and SLF4J ERROR logs',
    mockitoSetup: 'MockMvc + Logback ListAppender attached to Service, Controller & Advice',
    assertions: '400 INVALID_INPUT · errorLogs().size() == 2',
    durationMs: 22,
  },
  {
    id: 'e2e-5',
    suite: 'E2E Integration',
    methodName: 'LibraryCatalogMockMvcIntegrationTest.searchCatalog_1200PersistedRows_capsPageSizeAt25',
    displayName: 'Paginates 1,200 SQL rows via JDBC and caps oversized size=500 query at maxPageSize=25',
    mockitoSetup: 'JdbcTemplate batchUpdate 1,200 rows · GET /api/v1/catalog/books?page=2&size=500',
    assertions: 'totalCount == 1200 · pageSize == 25 · truncatedByLimit == true · warning cites maxPageSize=25',
    durationMs: 95,
  },
  {
    id: 'e2e-6',
    suite: 'E2E Integration',
    methodName: 'LibraryCatalogMockMvcIntegrationTest.batchScan_150Isbns_exceedsMaxBatchScanSize',
    displayName: 'Rejects 150-ISBN HTTP batch scan upfront against externalized maxBatchScanSize=40',
    mockitoSetup: 'MockMvc POST /api/v1/catalog/batch-scan with 150-element JSON array',
    assertions: '400 BATCH_LIMIT_EXCEEDED · ERROR log cites maxBatchScanSize=40',
    durationMs: 26,
  },
  {
    id: 'e2e-7',
    suite: 'E2E Integration',
    methodName: 'LibraryCatalogMockMvcIntegrationTest.returnBook_extremeOverdue_capsFineAt50',
    displayName: 'Caps extreme 10,000-day overdue HTTP return fine at externalized maxFineAmount=50.00',
    mockitoSetup: 'MockMvc POST /api/v1/catalog/returns with daysBorrowed=10014',
    assertions: '200 OK · fineAmount == 50.00 · warning cites maxFineAmount=50.00',
    durationMs: 25,
  },
  {
    id: 'e2e-8',
    suite: 'E2E Integration',
    methodName: 'LibraryCatalogMockMvcIntegrationTest.wrongRuntimeJsonTypes_andMalformedRequests_returnStructured400',
    displayName: 'Handles wrong JSON field types, ?page=not-an-int mismatch, and malformed JSON via Controller & Advice',
    mockitoSetup: 'MockMvc invalid JSON runtime types + GlobalCatalogExceptionHandler',
    assertions: '400 WRONG_RUNTIME_TYPE & INVALID_INPUT · 6 SLF4J ERROR logs · zero 500 crashes',
    durationMs: 34,
  },
  {
    id: 'e2e-9',
    suite: 'E2E Integration',
    methodName: 'LibraryCatalogTestcontainersIntegrationTest.postgresEndToEndLifecycle_persistsAcrossTables',
    displayName: 'Persists full register -> borrow -> overdue return lifecycle inside real PostgreSQL 16 Testcontainer',
    mockitoSetup: '@Testcontainers PostgreSQLContainer<>("postgres:16-alpine") + @DynamicPropertySource',
    assertions: '201 Created -> 200 OK -> library_returns fine_amount=3.00 persisted in PostgreSQL 16',
    durationMs: 420,
  },
  {
    id: 'e2e-10',
    suite: 'E2E Integration',
    methodName: 'LibraryCatalogTestcontainersIntegrationTest.postgresLargeDatasetCapAndWrongRuntimeType_behaveResiliently',
    displayName: 'Verifies 300-row PostgreSQL LIMIT/OFFSET pagination cap and wrong-type rejection with SLF4J ERROR log',
    mockitoSetup: 'PostgreSQL 16 Testcontainer · 300 JDBC rows · MockMvc wrong runtime type POST',
    assertions: 'pageSize == 25 · 400 WRONG_RUNTIME_TYPE · SLF4J ERROR captured',
    durationMs: 310,
  },
];

export const PROJECT_SOURCE_FILES: ProjectSourceFile[] = [
  {
    path: 'src/main/java/com/library/catalog/service/LibraryCatalogService.java',
    category: 'Service & Port',
    language: 'java',
    summary: 'Resilient service layer with upfront validation, runtime type guards, externalized limits, and SLF4J error logging.',
    content: `package com.library.catalog.service;

// Core invariants & error boundaries implemented in workspace file:
// /src/main/java/com/library/catalog/service/LibraryCatalogService.java
//
// 1. Constructor-injected BookCatalogPort + LibraryCatalogProperties
// 2. registerBook(Object) -> guards null, runtime instanceof BookRecord, ISBN/copies validation, and CatalogPersistenceException
// 3. borrowBook(Object, Object) -> guards runtime String types, externalized maxBorrowLimit, missing/archived/zero-copy books
// 4. returnBook(Object, Object, Object) -> guards runtime (String, String, Integer), gracePeriodDays, dailyFineAmount, maxFineAmount cap, increments availableCopies
// 5. searchCatalog(String, int, int) -> enforces maxQueryLength, defaultPageSize, maxPageSize cap, empty repo & 5,000+ row truncation
// 6. scanInventoryBatch(List<?>) -> enforces maxBatchScanSize upfront, per-element runtime String type check, mid-batch DB resilience
// 7. inspectRawPortEntry(String) -> validates untyped Object payloads from BookCatalogPort without ClassCastException`,
  },
  {
    path: 'src/main/java/com/library/catalog/port/BookCatalogPort.java',
    category: 'Service & Port',
    language: 'java',
    summary: 'Repository/port abstraction isolating LibraryCatalogService from concrete persistence adapters.',
    content: `package com.library.catalog.port;

import com.library.catalog.domain.BookRecord;
import com.library.catalog.domain.BorrowReceipt;
import com.library.catalog.domain.ReturnReceipt;
import java.math.BigDecimal;
import java.util.List;
import java.util.Optional;

public interface BookCatalogPort {
    Optional<BookRecord> findByIsbn(String isbn);
    List<BookRecord> findBooksPage(int offset, int limit);
    long countAllBooks();
    int countActiveBorrowsByMember(String memberId);
    BookRecord saveBook(BookRecord book);
    BorrowReceipt recordBorrow(String memberId, String isbn, int remainingQuota);
    ReturnReceipt recordReturn(String memberId, String isbn, int overdueDays, BigDecimal fineAmount, int updatedAvailableCopies);
    Object fetchRawCatalogPayload(String lookupKey);
}`,
  },
  {
    path: 'src/main/java/com/library/catalog/config/LibraryCatalogProperties.java',
    category: 'Config & Build',
    language: 'java',
    summary: 'Constructor-bound @ConfigurationProperties with JSR-380 validation and zero hardcoded settings.',
    content: `package com.library.catalog.config;

import jakarta.validation.constraints.DecimalMin;
import jakarta.validation.constraints.Min;
import jakarta.validation.constraints.NotNull;
import org.springframework.boot.context.properties.ConfigurationProperties;
import org.springframework.validation.annotation.Validated;
import java.math.BigDecimal;

@Validated
@ConfigurationProperties(prefix = "library.catalog")
public class LibraryCatalogProperties {
    @Min(1) private final int maxBorrowLimit;
    @Min(1) private final int maxBatchScanSize;
    @Min(1) private final int maxPageSize;
    @Min(1) private final int defaultPageSize;
    @Min(1) private final int maxQueryLength;
    private final boolean strictRuntimeTypeCheck;
    @NotNull @DecimalMin("0.00") private final BigDecimal dailyFineAmount;
    @Min(0) private final int gracePeriodDays;
    @NotNull @DecimalMin("0.00") private final BigDecimal maxFineAmount;
    // constructor-bound getters; zero defaults in Java source
}`,
  },
  {
    path: 'src/main/java/com/library/catalog/web/LibraryCatalogController.java',
    category: 'Service & Port',
    language: 'java',
    summary: 'HTTP REST boundary (/api/v1/catalog) validating JSON runtime field types upfront and mapping ServiceResult codes.',
    content: `@RestController
@RequestMapping("/api/v1/catalog")
public class LibraryCatalogController {
    // POST /api/v1/catalog/books       -> registers/updates catalog entry (201 Created / 400 on type error)
    // POST /api/v1/catalog/borrows     -> enforces runtime String types & maxBorrowLimit
    // POST /api/v1/catalog/returns     -> enforces runtime (String, String, Integer) & overdue fine policy
    // GET  /api/v1/catalog/books       -> paginated SQL/in-memory query capped at maxPageSize
    // POST /api/v1/catalog/batch-scan  -> enforces maxBatchScanSize & array element runtime String types
    // GET  /api/v1/catalog/raw/{key}   -> verifies untyped BookCatalogPort responses safely
}`,
  },
  {
    path: 'src/main/java/com/library/catalog/adapter/JdbcBookCatalogAdapter.java',
    category: 'Service & Port',
    language: 'java',
    summary: 'Relational JdbcTemplate adapter (@ConditionalOnProperty library.persistence.mode=jdbc) wrapping DataAccessException cleanly.',
    content: `@Repository
@ConditionalOnProperty(name = "library.persistence.mode", havingValue = "jdbc")
public class JdbcBookCatalogAdapter implements BookCatalogPort {
    // Queries and mutates library_books, library_borrows, and library_returns via JdbcTemplate.
    // Order-deterministic LIMIT ? OFFSET ? pagination works identically across PostgreSQL 16 and H2 PostgreSQL mode.
    // Wraps any Spring DataAccessException into CatalogPersistenceException for non-crashing ServiceResult handling.
}`,
  },
  {
    path: 'src/main/resources/application.yml',
    category: 'Config & Build',
    language: 'yaml',
    summary: 'Externalized limits, fine policy, server port, persistence mode, datasource coordinates, and SLF4J log levels.',
    content: `spring:
  application:
    name: \${SPRING_APP_NAME:library-catalog-service}
  datasource:
    url: \${LIBRARY_CATALOG_DB_URL:jdbc:postgresql://localhost:5432/library_catalog}
    username: \${LIBRARY_CATALOG_DB_USER:library_app}
    password: \${LIBRARY_CATALOG_DB_PASSWORD:}
    driver-class-name: \${LIBRARY_CATALOG_DB_DRIVER:org.postgresql.Driver}
    hikari:
      initialization-fail-timeout: \${LIBRARY_DB_INIT_FAIL_TIMEOUT:-1}
  sql:
    init:
      mode: \${LIBRARY_SQL_INIT_MODE:never}

server:
  port: \${SERVER_PORT:8080}

library:
  persistence:
    mode: \${LIBRARY_PERSISTENCE_MODE:in-memory}
  catalog:
    max-borrow-limit: \${LIBRARY_MAX_BORROW_LIMIT:5}
    max-batch-scan-size: \${LIBRARY_MAX_BATCH_SCAN_SIZE:500}
    max-page-size: \${LIBRARY_MAX_PAGE_SIZE:100}
    default-page-size: \${LIBRARY_DEFAULT_PAGE_SIZE:20}
    max-query-length: \${LIBRARY_MAX_QUERY_LENGTH:120}
    strict-runtime-type-check: \${LIBRARY_STRICT_TYPE_CHECK:true}
    daily-fine-amount: \${LIBRARY_DAILY_FINE_AMOUNT:0.50}
    grace-period-days: \${LIBRARY_GRACE_PERIOD_DAYS:14}
    max-fine-amount: \${LIBRARY_MAX_FINE_AMOUNT:50.00}

logging:
  level:
    root: \${ROOT_LOG_LEVEL:INFO}
    com.library.catalog: \${LIBRARY_LOG_LEVEL:INFO}
    org.springframework: \${SPRING_LOG_LEVEL:WARN}`,
  },
  {
    path: 'pom.xml',
    category: 'Config & Build',
    language: 'xml',
    summary: 'Spring Boot 3.4.3 / Java 21 build with Web, JDBC, PostgreSQL, H2, Mockito, and Testcontainers.',
    content: `<project>
  <parent>
    <groupId>org.springframework.boot</groupId>
    <artifactId>spring-boot-starter-parent</artifactId>
    <version>3.4.3</version>
  </parent>
  <groupId>com.library</groupId>
  <artifactId>library-catalog-service</artifactId>
  <version>1.0.0</version>
  <properties>
    <java.version>21</java.version>
  </properties>
  <dependencies>
    <dependency>spring-boot-starter-web</dependency>
    <dependency>spring-boot-starter-jdbc</dependency>
    <dependency>spring-boot-starter-validation</dependency>
    <dependency>postgresql (runtime)</dependency>
    <dependency>spring-boot-starter-test (JUnit 5 + Mockito + MockMvc + AssertJ)</dependency>
    <dependency>h2 (test)</dependency>
    <dependency>spring-boot-testcontainers + org.testcontainers:postgresql (test)</dependency>
  </dependencies>
</project>`,
  },
  {
    path: 'src/test/java/com/library/catalog/service/LibraryCatalogServiceTest.java',
    category: 'JUnit 5 & Mockito',
    language: 'java',
    summary: '32 @Nested JUnit 5 + Mockito unit tests with @Captor ArgumentCaptor and Logback ListAppender assertions.',
    content: `@ExtendWith(MockitoExtension.class)
class LibraryCatalogServiceTest {
    @Mock private BookCatalogPort bookCatalogPort;
    @Captor private ArgumentCaptor<BookRecord> bookRecordCaptor;
    @Captor private ArgumentCaptor<BigDecimal> fineAmountCaptor;
    private LibraryCatalogService service;
    private ListAppender<ILoggingEvent> logAppender;

    @Nested class HappyPathTests { /* 7 tests incl. ArgumentCaptor returnBook copy & fine assertions */ }
    @Nested class EmptyAndBoundaryInputTests { /* 7 tests incl. negative daysBorrowed & full-capacity return */ }
    @Nested class LargeDatasetAndCapEnforcementTests { /* 7 tests incl. 10,000-day overdue fine cap */ }
    @Nested class WrongRuntimeTypeAndPortFailureTests { /* 11 tests incl. returnBook wrong runtime type & DB failure */ }
}`,
  },
  {
    path: 'src/test/java/com/library/catalog/integration/LibraryCatalogMockMvcIntegrationTest.java',
    category: 'E2E Integration',
    language: 'java',
    summary: '8 @Nested MockMvc + SpringBootTest + H2 PostgreSQL-mode E2E tests covering REST, Service, JDBC & SLF4J errors.',
    content: `@SpringBootTest
@AutoConfigureMockMvc
@TestPropertySource(properties = {
    "library.persistence.mode=jdbc",
    "spring.datasource.url=jdbc:h2:mem:library_mockmvc_e2e;MODE=PostgreSQL;DB_CLOSE_DELAY=-1",
    "spring.sql.init.mode=always"
})
class LibraryCatalogMockMvcIntegrationTest {
    // 1. EndToEndLifecycleTests -> POST /books -> GET /books -> POST /borrows -> POST /returns + SQL row verification
    // 2. EmptyAndBoundaryIntegrationTests -> empty SQL catalog, maxBorrowLimit=2 quota, 409 full-capacity return
    // 3. LargeDatasetAndCapIntegrationTests -> 1,200 SQL rows page cap, 150-ISBN batch overflow, 10,000-day fine cap
    // 4. WrongTypeAndResilienceIntegrationTests -> wrong JSON types, ?page=not-an-int mismatch, malformed JSON + SLF4J ERROR
}`,
  },
  {
    path: 'src/test/java/com/library/catalog/integration/LibraryCatalogTestcontainersIntegrationTest.java',
    category: 'E2E Integration',
    language: 'java',
    summary: 'Full-stack MockMvc E2E verification against real PostgreSQL 16 Testcontainers instance.',
    content: `@SpringBootTest
@AutoConfigureMockMvc
@Testcontainers(disabledWithoutDocker = true)
class LibraryCatalogTestcontainersIntegrationTest {
    @Container
    static final PostgreSQLContainer<?> POSTGRES = new PostgreSQLContainer<>("postgres:16-alpine")
            .withDatabaseName("library_catalog_it");

    // 1. postgresEndToEndLifecycle_persistsAcrossTables -> verifies library_returns row & fine_amount=3.00 in Postgres 16
    // 2. postgresLargeDatasetCapAndWrongRuntimeType_behaveResiliently -> 300 Postgres rows page cap + wrong-type SLF4J ERROR log
}`,
  },
  {
    path: '.github/workflows/junit-mockito-ci.yml',
    category: 'CI & Docs',
    language: 'yaml',
    summary: 'GitHub Actions workflow running unit, MockMvc, and Testcontainers suites automatically on every push.',
    content: `name: Library Catalog JUnit 5 & Mockito CI

on:
  push:
    branches: ["**"]
  pull_request:
    branches: ["**"]

env:
  SPRING_APP_NAME: library-catalog-service
  SERVER_PORT: "8080"
  LIBRARY_PERSISTENCE_MODE: in-memory
  LIBRARY_MAX_BORROW_LIMIT: "5"
  LIBRARY_MAX_BATCH_SCAN_SIZE: "500"
  LIBRARY_MAX_PAGE_SIZE: "100"
  LIBRARY_DEFAULT_PAGE_SIZE: "20"
  LIBRARY_MAX_QUERY_LENGTH: "120"
  LIBRARY_STRICT_TYPE_CHECK: "true"
  LIBRARY_DAILY_FINE_AMOUNT: "0.50"
  LIBRARY_GRACE_PERIOD_DAYS: "14"
  LIBRARY_MAX_FINE_AMOUNT: "50.00"
  LIBRARY_SQL_INIT_MODE: never
  LIBRARY_LOG_LEVEL: INFO

jobs:
  junit-mockito-test:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
      - uses: actions/setup-java@v4
        with:
          java-version: "21"
          distribution: temurin
          cache: maven
      - run: mvn -B clean test
      - if: always()
        uses: actions/upload-artifact@v4
        with:
          name: surefire-reports
          path: target/surefire-reports/**/*.xml`,
  },
];
