package com.library.catalog.integration;

import ch.qos.logback.classic.Level;
import ch.qos.logback.classic.Logger;
import ch.qos.logback.classic.spi.ILoggingEvent;
import ch.qos.logback.core.read.ListAppender;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.library.catalog.service.LibraryCatalogService;
import com.library.catalog.web.GlobalCatalogExceptionHandler;
import com.library.catalog.web.LibraryCatalogController;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Nested;
import org.junit.jupiter.api.Test;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.AutoConfigureMockMvc;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.http.MediaType;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.context.TestPropertySource;
import org.springframework.test.web.servlet.MockMvc;

import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.stream.IntStream;

import static org.assertj.core.api.Assertions.assertThat;
import static org.hamcrest.Matchers.containsString;
import static org.hamcrest.Matchers.hasSize;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

@SpringBootTest
@AutoConfigureMockMvc
@TestPropertySource(properties = {
        "library.persistence.mode=jdbc",
        "spring.datasource.url=jdbc:h2:mem:library_mockmvc_e2e;MODE=PostgreSQL;DB_CLOSE_DELAY=-1",
        "spring.datasource.driver-class-name=org.h2.Driver",
        "spring.datasource.username=sa",
        "spring.datasource.password=",
        "spring.sql.init.mode=always",
        "library.catalog.max-borrow-limit=2",
        "library.catalog.max-batch-scan-size=40",
        "library.catalog.max-page-size=25",
        "library.catalog.default-page-size=10",
        "library.catalog.max-query-length=80",
        "library.catalog.strict-runtime-type-check=true",
        "library.catalog.daily-fine-amount=0.50",
        "library.catalog.grace-period-days=14",
        "library.catalog.max-fine-amount=50.00"
})
class LibraryCatalogMockMvcIntegrationTest {

    @Autowired
    private MockMvc mockMvc;

    @Autowired
    private JdbcTemplate jdbcTemplate;

    @Autowired
    private ObjectMapper objectMapper;

    private ListAppender<ILoggingEvent> logAppender;
    private Logger serviceLogger;
    private Logger controllerLogger;
    private Logger adviceLogger;

    @BeforeEach
    void setUp() {
        jdbcTemplate.execute("DELETE FROM library_returns");
        jdbcTemplate.execute("DELETE FROM library_borrows");
        jdbcTemplate.execute("DELETE FROM library_books");

        logAppender = new ListAppender<>();
        logAppender.start();

        serviceLogger = (Logger) LoggerFactory.getLogger(LibraryCatalogService.class);
        controllerLogger = (Logger) LoggerFactory.getLogger(LibraryCatalogController.class);
        adviceLogger = (Logger) LoggerFactory.getLogger(GlobalCatalogExceptionHandler.class);

        serviceLogger.addAppender(logAppender);
        controllerLogger.addAppender(logAppender);
        adviceLogger.addAppender(logAppender);
    }

    @AfterEach
    void tearDown() {
        serviceLogger.detachAppender(logAppender);
        controllerLogger.detachAppender(logAppender);
        adviceLogger.detachAppender(logAppender);
        logAppender.stop();
    }

    private List<String> errorLogs() {
        return logAppender.list.stream()
                .filter(event -> event.getLevel() == Level.ERROR)
                .map(ILoggingEvent::getFormattedMessage)
                .toList();
    }

    @Nested
    @DisplayName("1. End-to-End Controller -> Service -> JDBC Persistence Lifecycle")
    class EndToEndLifecycleTests {

        @Test
        @DisplayName("Executes full register -> search -> borrow -> overdue return lifecycle persisted in SQL")
        void fullLifecycle_registerSearchBorrowReturn_persistsStateEndToEnd() throws Exception {
            Map<String, Object> registerBody = Map.of(
                    "isbn", "978-0134685991",
                    "title", "Effective Java",
                    "author", "Joshua Bloch",
                    "totalCopies", 4,
                    "availableCopies", 3,
                    "archived", false
            );

            mockMvc.perform(post("/api/v1/catalog/books")
                            .contentType(MediaType.APPLICATION_JSON)
                            .content(objectMapper.writeValueAsString(registerBody)))
                    .andExpect(status().isCreated())
                    .andExpect(jsonPath("$.success").value(true))
                    .andExpect(jsonPath("$.data.isbn").value("9780134685991"))
                    .andExpect(jsonPath("$.data.availableCopies").value(3));

            mockMvc.perform(get("/api/v1/catalog/books")
                            .param("query", "Effective")
                            .param("page", "0")
                            .param("size", "10"))
                    .andExpect(status().isOk())
                    .andExpect(jsonPath("$.success").value(true))
                    .andExpect(jsonPath("$.data.totalCount").value(1))
                    .andExpect(jsonPath("$.data.items[0].title").value("Effective Java"));

            mockMvc.perform(post("/api/v1/catalog/borrows")
                            .contentType(MediaType.APPLICATION_JSON)
                            .content(objectMapper.writeValueAsString(Map.of(
                                    "memberId", "member-e2e-1",
                                    "isbn", "978-0134685991"
                            ))))
                    .andExpect(status().isOk())
                    .andExpect(jsonPath("$.success").value(true))
                    .andExpect(jsonPath("$.data.remainingQuota").value(1));

            Integer copiesAfterBorrow = jdbcTemplate.queryForObject(
                    "SELECT available_copies FROM library_books WHERE isbn = '9780134685991'",
                    Integer.class
            );
            assertThat(copiesAfterBorrow).isEqualTo(2);

            mockMvc.perform(post("/api/v1/catalog/returns")
                            .contentType(MediaType.APPLICATION_JSON)
                            .content(objectMapper.writeValueAsString(Map.of(
                                    "memberId", "member-e2e-1",
                                    "isbn", "9780134685991",
                                    "daysBorrowed", 21
                            ))))
                    .andExpect(status().isOk())
                    .andExpect(jsonPath("$.success").value(true))
                    .andExpect(jsonPath("$.data.overdueDays").value(7))
                    .andExpect(jsonPath("$.data.fineAmount").value(3.50))
                    .andExpect(jsonPath("$.data.updatedAvailableCopies").value(3));

            Integer copiesAfterReturn = jdbcTemplate.queryForObject(
                    "SELECT available_copies FROM library_books WHERE isbn = '9780134685991'",
                    Integer.class
            );
            Integer activeBorrowsAfterReturn = jdbcTemplate.queryForObject(
                    "SELECT COUNT(*) FROM library_borrows WHERE member_id = 'member-e2e-1' AND active = TRUE",
                    Integer.class
            );
            assertThat(copiesAfterReturn).isEqualTo(3);
            assertThat(activeBorrowsAfterReturn).isZero();
            assertThat(errorLogs()).isEmpty();
        }
    }

    @Nested
    @DisplayName("2. Empty Database & Boundary Guards E2E")
    class EmptyAndBoundaryIntegrationTests {

        @Test
        @DisplayName("Handles empty SQL catalog and empty batch scan gracefully over HTTP")
        void emptyCatalogAndEmptyBatch_returnCleanOkResponses() throws Exception {
            mockMvc.perform(get("/api/v1/catalog/books"))
                    .andExpect(status().isOk())
                    .andExpect(jsonPath("$.success").value(true))
                    .andExpect(jsonPath("$.data.totalCount").value(0))
                    .andExpect(jsonPath("$.data.items", hasSize(0)));

            mockMvc.perform(post("/api/v1/catalog/batch-scan")
                            .contentType(MediaType.APPLICATION_JSON)
                            .content("{\"isbns\": []}"))
                    .andExpect(status().isOk())
                    .andExpect(jsonPath("$.success").value(true))
                    .andExpect(jsonPath("$.data", hasSize(0)));
        }

        @Test
        @DisplayName("Enforces externalized borrow quota limit and full-capacity return rejection end-to-end")
        void borrowQuotaAndFullCapacityReturn_enforceBoundaries() throws Exception {
            jdbcTemplate.update(
                    "INSERT INTO library_books (isbn, title, author, total_copies, available_copies, archived) VALUES (?, ?, ?, ?, ?, ?)",
                    "9780132350884", "Clean Code", "Robert C. Martin", 5, 5, false
            );

            // Attempt return when all 5 copies are already available -> 409 Conflict
            mockMvc.perform(post("/api/v1/catalog/returns")
                            .contentType(MediaType.APPLICATION_JSON)
                            .content(objectMapper.writeValueAsString(Map.of(
                                    "memberId", "member-cap",
                                    "isbn", "9780132350884",
                                    "daysBorrowed", 5
                            ))))
                    .andExpect(status().isConflict())
                    .andExpect(jsonPath("$.success").value(false))
                    .andExpect(jsonPath("$.errorCode").value("COPIES_ALREADY_AT_CAPACITY"));

            // Borrow twice (max-borrow-limit=2), 3rd attempt must fail with 409 BORROW_LIMIT_EXCEEDED
            for (int i = 0; i < 2; i++) {
                mockMvc.perform(post("/api/v1/catalog/borrows")
                                .contentType(MediaType.APPLICATION_JSON)
                                .content(objectMapper.writeValueAsString(Map.of(
                                        "memberId", "member-quota",
                                        "isbn", "9780132350884"
                                ))))
                        .andExpect(status().isOk());
            }

            mockMvc.perform(post("/api/v1/catalog/borrows")
                            .contentType(MediaType.APPLICATION_JSON)
                            .content(objectMapper.writeValueAsString(Map.of(
                                    "memberId", "member-quota",
                                    "isbn", "9780132350884"
                            ))))
                    .andExpect(status().isConflict())
                    .andExpect(jsonPath("$.success").value(false))
                    .andExpect(jsonPath("$.errorCode").value("BORROW_LIMIT_EXCEEDED"));
        }

        @Test
        @DisplayName("Rejects invalid ISBN and negative days upfront with 400 and SLF4J ERROR logs")
        void invalidInputs_rejectedUpfrontWithErrorLogs() throws Exception {
            mockMvc.perform(post("/api/v1/catalog/borrows")
                            .contentType(MediaType.APPLICATION_JSON)
                            .content("{\"memberId\": \"member-1\", \"isbn\": \"INVALID\"}"))
                    .andExpect(status().isBadRequest())
                    .andExpect(jsonPath("$.errorCode").value("INVALID_INPUT"));

            mockMvc.perform(post("/api/v1/catalog/returns")
                            .contentType(MediaType.APPLICATION_JSON)
                            .content("{\"memberId\": \"member-1\", \"isbn\": \"9780134685991\", \"daysBorrowed\": -4}"))
                    .andExpect(status().isBadRequest())
                    .andExpect(jsonPath("$.errorCode").value("INVALID_INPUT"));

            assertThat(errorLogs()).hasSize(2);
        }
    }

    @Nested
    @DisplayName("3. Very Large Datasets & Externalized Caps E2E")
    class LargeDatasetAndCapIntegrationTests {

        @Test
        @DisplayName("Paginates 1,200 persisted SQL books and caps oversized HTTP page request to maxPageSize=25")
        void searchCatalog_1200PersistedRows_capsPageSizeAt25() throws Exception {
            List<Object[]> batchArgs = IntStream.range(0, 1_200)
                    .mapToObj(i -> new Object[]{
                            String.format("978000%07d", i),
                            "Integration Volume " + i,
                            "Author " + (i % 20),
                            5,
                            3,
                            false
                    })
                    .toList();
            jdbcTemplate.batchUpdate(
                    "INSERT INTO library_books (isbn, title, author, total_copies, available_copies, archived) VALUES (?, ?, ?, ?, ?, ?)",
                    batchArgs
            );

            mockMvc.perform(get("/api/v1/catalog/books")
                            .param("query", "")
                            .param("page", "2")
                            .param("size", "500"))
                    .andExpect(status().isOk())
                    .andExpect(jsonPath("$.success").value(true))
                    .andExpect(jsonPath("$.data.totalCount").value(1200))
                    .andExpect(jsonPath("$.data.pageSize").value(25))
                    .andExpect(jsonPath("$.data.truncatedByLimit").value(true))
                    .andExpect(jsonPath("$.data.items", hasSize(25)))
                    .andExpect(jsonPath("$.warnings[0]", containsString("maxPageSize=25")));
        }

        @Test
        @DisplayName("Rejects oversized 150-ISBN batch scan upfront against maxBatchScanSize=40")
        void batchScan_150Isbns_exceedsMaxBatchScanSize() throws Exception {
            List<String> oversized = IntStream.range(0, 150)
                    .mapToObj(i -> String.format("978500%07d", i))
                    .toList();

            mockMvc.perform(post("/api/v1/catalog/batch-scan")
                            .contentType(MediaType.APPLICATION_JSON)
                            .content(objectMapper.writeValueAsString(Map.of("isbns", oversized))))
                    .andExpect(status().isBadRequest())
                    .andExpect(jsonPath("$.success").value(false))
                    .andExpect(jsonPath("$.errorCode").value("BATCH_LIMIT_EXCEEDED"));

            assertThat(errorLogs()).anyMatch(msg -> msg.contains("maxBatchScanSize=40"));
        }

        @Test
        @DisplayName("Caps extreme 10,000-day overdue fine at externalized maxFineAmount=50.00 over HTTP")
        void returnBook_extremeOverdue_capsFineAt50() throws Exception {
            jdbcTemplate.update(
                    "INSERT INTO library_books (isbn, title, author, total_copies, available_copies, archived) VALUES (?, ?, ?, ?, ?, ?)",
                    "9781449373320", "Designing Data-Intensive Applications", "Martin Kleppmann", 4, 2, false
            );

            mockMvc.perform(post("/api/v1/catalog/returns")
                            .contentType(MediaType.APPLICATION_JSON)
                            .content(objectMapper.writeValueAsString(Map.of(
                                    "memberId", "member-late",
                                    "isbn", "9781449373320",
                                    "daysBorrowed", 10014
                            ))))
                    .andExpect(status().isOk())
                    .andExpect(jsonPath("$.success").value(true))
                    .andExpect(jsonPath("$.data.fineAmount").value(50.00))
                    .andExpect(jsonPath("$.warnings[0]", containsString("maxFineAmount=50.00")));
        }
    }

    @Nested
    @DisplayName("4. Wrong Runtime Types & Non-Crashing HTTP Error Boundaries")
    class WrongTypeAndResilienceIntegrationTests {

        @Test
        @DisplayName("Handles wrong JSON types on register, borrow, return, and batch-scan without crashing")
        void wrongRuntimeJsonTypes_returnStructured400AndEmitErrorLogs() throws Exception {
            // 1. Register with string instead of integer totalCopies
            mockMvc.perform(post("/api/v1/catalog/books")
                            .contentType(MediaType.APPLICATION_JSON)
                            .content("{\"isbn\":\"9780134685991\",\"title\":\"Book\",\"author\":\"Auth\",\"totalCopies\":\"five\",\"availableCopies\":1}"))
                    .andExpect(status().isBadRequest())
                    .andExpect(jsonPath("$.success").value(false))
                    .andExpect(jsonPath("$.errorCode").value("WRONG_RUNTIME_TYPE"));

            // 2. Borrow with integer memberId
            mockMvc.perform(post("/api/v1/catalog/borrows")
                            .contentType(MediaType.APPLICATION_JSON)
                            .content("{\"memberId\": 999, \"isbn\": \"9780134685991\"}"))
                    .andExpect(status().isBadRequest())
                    .andExpect(jsonPath("$.errorCode").value("WRONG_RUNTIME_TYPE"));

            // 3. Return with string daysBorrowed
            mockMvc.perform(post("/api/v1/catalog/returns")
                            .contentType(MediaType.APPLICATION_JSON)
                            .content("{\"memberId\": \"m1\", \"isbn\": \"9780134685991\", \"daysBorrowed\": \"twenty\"}"))
                    .andExpect(status().isBadRequest())
                    .andExpect(jsonPath("$.errorCode").value("WRONG_RUNTIME_TYPE"));

            // 4. Batch scan with mixed array types
            List<Object> mixed = new ArrayList<>();
            mixed.add("9780134685991");
            mixed.add(404);
            mockMvc.perform(post("/api/v1/catalog/batch-scan")
                            .contentType(MediaType.APPLICATION_JSON)
                            .content(objectMapper.writeValueAsString(Map.of("isbns", mixed))))
                    .andExpect(status().isBadRequest())
                    .andExpect(jsonPath("$.errorCode").value("WRONG_RUNTIME_TYPE"));

            assertThat(errorLogs()).hasSize(4);
        }

        @Test
        @DisplayName("Handles query parameter type mismatch and malformed JSON via GlobalCatalogExceptionHandler")
        void queryMismatchAndMalformedJson_handledGracefullyWithErrorLogs() throws Exception {
            mockMvc.perform(get("/api/v1/catalog/books").param("page", "not-an-int"))
                    .andExpect(status().isBadRequest())
                    .andExpect(jsonPath("$.success").value(false))
                    .andExpect(jsonPath("$.errorCode").value("WRONG_RUNTIME_TYPE"));

            mockMvc.perform(post("/api/v1/catalog/books")
                            .contentType(MediaType.APPLICATION_JSON)
                            .content("{bad-json"))
                    .andExpect(status().isBadRequest())
                    .andExpect(jsonPath("$.success").value(false))
                    .andExpect(jsonPath("$.errorCode").value("INVALID_INPUT"));

            assertThat(errorLogs()).hasSize(2);
        }
    }
}
