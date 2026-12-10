package com.library.catalog.integration;

import ch.qos.logback.classic.Level;
import ch.qos.logback.classic.Logger;
import ch.qos.logback.classic.spi.ILoggingEvent;
import ch.qos.logback.core.read.ListAppender;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.library.catalog.service.LibraryCatalogService;
import com.library.catalog.web.LibraryCatalogController;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.AutoConfigureMockMvc;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.http.MediaType;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;
import org.springframework.test.web.servlet.MockMvc;
import org.testcontainers.containers.PostgreSQLContainer;
import org.testcontainers.junit.jupiter.Container;
import org.testcontainers.junit.jupiter.Testcontainers;

import java.util.List;
import java.util.Map;
import java.util.stream.IntStream;

import static org.assertj.core.api.Assertions.assertThat;
import static org.hamcrest.Matchers.hasSize;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

/**
 * Full-stack end-to-end verification against a real PostgreSQL 16 Testcontainers instance.
 * Automatically executes when Docker is present (including GitHub Actions ubuntu-latest)
 * and skips gracefully if Docker is unavailable in local restricted sandboxes.
 */
@SpringBootTest
@AutoConfigureMockMvc
@Testcontainers(disabledWithoutDocker = true)
class LibraryCatalogTestcontainersIntegrationTest {

    @Container
    static final PostgreSQLContainer<?> POSTGRES = new PostgreSQLContainer<>("postgres:16-alpine")
            .withDatabaseName("library_catalog_it")
            .withUsername("library_it")
            .withPassword("library_it_pass");

    @DynamicPropertySource
    static void registerPostgresProperties(DynamicPropertyRegistry registry) {
        registry.add("spring.datasource.url", POSTGRES::getJdbcUrl);
        registry.add("spring.datasource.username", POSTGRES::getUsername);
        registry.add("spring.datasource.password", POSTGRES::getPassword);
        registry.add("spring.datasource.driver-class-name", () -> "org.postgresql.Driver");
        registry.add("library.persistence.mode", () -> "jdbc");
        registry.add("spring.sql.init.mode", () -> "always");
        registry.add("library.catalog.max-borrow-limit", () -> "3");
        registry.add("library.catalog.max-batch-scan-size", () -> "50");
        registry.add("library.catalog.max-page-size", () -> "25");
        registry.add("library.catalog.default-page-size", () -> "10");
        registry.add("library.catalog.max-query-length", () -> "100");
        registry.add("library.catalog.strict-runtime-type-check", () -> "true");
        registry.add("library.catalog.daily-fine-amount", () -> "0.50");
        registry.add("library.catalog.grace-period-days", () -> "14");
        registry.add("library.catalog.max-fine-amount", () -> "50.00");
    }

    @Autowired
    private MockMvc mockMvc;

    @Autowired
    private JdbcTemplate jdbcTemplate;

    @Autowired
    private ObjectMapper objectMapper;

    private ListAppender<ILoggingEvent> logAppender;
    private Logger serviceLogger;
    private Logger controllerLogger;

    @BeforeEach
    void setUp() {
        jdbcTemplate.execute("DELETE FROM library_returns");
        jdbcTemplate.execute("DELETE FROM library_borrows");
        jdbcTemplate.execute("DELETE FROM library_books");

        logAppender = new ListAppender<>();
        logAppender.start();
        serviceLogger = (Logger) LoggerFactory.getLogger(LibraryCatalogService.class);
        controllerLogger = (Logger) LoggerFactory.getLogger(LibraryCatalogController.class);
        serviceLogger.addAppender(logAppender);
        controllerLogger.addAppender(logAppender);
    }

    @AfterEach
    void tearDown() {
        serviceLogger.detachAppender(logAppender);
        controllerLogger.detachAppender(logAppender);
        logAppender.stop();
    }

    @Test
    @DisplayName("Persists register -> borrow -> overdue return in real PostgreSQL 16 container")
    void postgresEndToEndLifecycle_persistsAcrossTables() throws Exception {
        mockMvc.perform(post("/api/v1/catalog/books")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(Map.of(
                                "isbn", "978-0134685991",
                                "title", "Effective Java",
                                "author", "Joshua Bloch",
                                "totalCopies", 5,
                                "availableCopies", 4,
                                "archived", false
                        ))))
                .andExpect(status().isCreated())
                .andExpect(jsonPath("$.success").value(true));

        mockMvc.perform(post("/api/v1/catalog/borrows")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"memberId\":\"pg-member-1\",\"isbn\":\"9780134685991\"}"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.remainingQuota").value(2));

        mockMvc.perform(post("/api/v1/catalog/returns")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"memberId\":\"pg-member-1\",\"isbn\":\"9780134685991\",\"daysBorrowed\":20}"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.overdueDays").value(6))
                .andExpect(jsonPath("$.data.fineAmount").value(3.00))
                .andExpect(jsonPath("$.data.updatedAvailableCopies").value(4));

        Integer returnsCount = jdbcTemplate.queryForObject(
                "SELECT COUNT(*) FROM library_returns WHERE member_id = 'pg-member-1' AND fine_amount = 3.00",
                Integer.class
        );
        assertThat(returnsCount).isEqualTo(1);
    }

    @Test
    @DisplayName("Enforces pagination cap over 300 PostgreSQL rows and rejects wrong runtime types cleanly")
    void postgresLargeDatasetCapAndWrongRuntimeType_behaveResiliently() throws Exception {
        List<Object[]> rows = IntStream.range(0, 300)
                .mapToObj(i -> new Object[]{
                        String.format("978900%07d", i),
                        "Postgres Volume " + i,
                        "Author " + (i % 10),
                        4,
                        4,
                        false
                })
                .toList();
        jdbcTemplate.batchUpdate(
                "INSERT INTO library_books (isbn, title, author, total_copies, available_copies, archived) VALUES (?, ?, ?, ?, ?, ?)",
                rows
        );

        mockMvc.perform(get("/api/v1/catalog/books")
                        .param("page", "1")
                        .param("size", "200"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.totalCount").value(300))
                .andExpect(jsonPath("$.data.pageSize").value(25))
                .andExpect(jsonPath("$.data.truncatedByLimit").value(true))
                .andExpect(jsonPath("$.data.items", hasSize(25)));

        mockMvc.perform(post("/api/v1/catalog/returns")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"memberId\":\"pg-member-1\",\"isbn\":\"9789000000001\",\"daysBorrowed\":\"invalid-int\"}"))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.errorCode").value("WRONG_RUNTIME_TYPE"));

        assertThat(logAppender.list)
                .anyMatch(event -> event.getLevel() == Level.ERROR);
    }
}
