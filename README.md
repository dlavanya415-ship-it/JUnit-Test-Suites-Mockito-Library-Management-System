# Library Management System — Resilient Service, Mockito Unit & MockMvc / Testcontainers E2E Suite

A production-grade Spring Boot 3.4 (Java 21) Library Management System combining:
- **Level 8 JUnit 5 + Mockito** unit isolation (`BookCatalogPort`, `@Captor ArgumentCaptor` assertions, Logback `ListAppender` error verification)
- **Day 9 End-to-End Integration** wiring `LibraryCatalogController` -> `LibraryCatalogService` -> `JdbcBookCatalogAdapter` / PostgreSQL (`MockMvc` + H2 PostgreSQL mode + **Testcontainers PostgreSQL 16**)

---

## Key Design Notes

### 1. Hexagonal Port Isolation, REST Boundary & `ArgumentCaptor` Verification
- **REST Layer (`LibraryCatalogController` + `GlobalCatalogExceptionHandler`)**: Exposes `/api/v1/catalog/*` endpoints (`POST /books`, `POST /borrows`, `POST /returns`, `GET /books`, `POST /batch-scan`, `GET /raw/{lookupKey}`). Validates incoming JSON field types upfront and intercepts `MethodArgumentTypeMismatchException` and malformed JSON without crashing.
- **Service Layer (`LibraryCatalogService`)**: Depends strictly on `BookCatalogPort` rather than concrete JDBC or HTTP classes.
- **Persistence Boundary (`InMemoryBookCatalogAdapter` & `JdbcBookCatalogAdapter`)**: Selected via `LIBRARY_PERSISTENCE_MODE` (`in-memory` or `jdbc`). `JdbcBookCatalogAdapter` translates `DataAccessException` into `CatalogPersistenceException` so database failures are logged and handled cleanly.
- **Mockito Unit Isolation (`LibraryCatalogServiceTest`)**: Uses `@ExtendWith(MockitoExtension.class)`, `@Mock BookCatalogPort`, and `@Captor` (`ArgumentCaptor<BookRecord>`, `ArgumentCaptor<BigDecimal>`) to verify exact saved copy counts and overdue fines in isolation.

### 2. Externalized Environment Configuration (`@ConfigurationProperties` + `application.yml`)
- Zero operational limits, fine rates, grace periods, server ports, database coordinates, credentials, or logging levels are hardcoded in Java source code.
- `LibraryCatalogProperties` (`@Validated` + `@ConfigurationProperties(prefix = "library.catalog")`) uses constructor binding to enforce JSR-380 `@Min` and `@DecimalMin` constraints at startup.
- Every setting in `src/main/resources/application.yml` resolves via `${ENV_VAR:default}`:
  - `SERVER_PORT` (default `8080`)
  - `LIBRARY_PERSISTENCE_MODE` (`in-memory` default, or `jdbc` for PostgreSQL/SQL)
  - `LIBRARY_MAX_BORROW_LIMIT` (default `5`)
  - `LIBRARY_MAX_BATCH_SCAN_SIZE` (default `500`)
  - `LIBRARY_MAX_PAGE_SIZE` (default `100`)
  - `LIBRARY_DEFAULT_PAGE_SIZE` (default `20`)
  - `LIBRARY_MAX_QUERY_LENGTH` (default `120`)
  - `LIBRARY_STRICT_TYPE_CHECK` (default `true`)
  - `LIBRARY_DAILY_FINE_AMOUNT` (default `0.50`)
  - `LIBRARY_GRACE_PERIOD_DAYS` (default `14`)
  - `LIBRARY_MAX_FINE_AMOUNT` (default `50.00`)
  - `LIBRARY_CATALOG_DB_URL`, `LIBRARY_CATALOG_DB_USER`, `LIBRARY_CATALOG_DB_PASSWORD`, `LIBRARY_CATALOG_DB_DRIVER`, `LIBRARY_SQL_INIT_MODE`
  - `ROOT_LOG_LEVEL`, `LIBRARY_LOG_LEVEL`, `SPRING_LOG_LEVEL`

### 3. Error Boundaries, SLF4J Logging & Edge-Case Tests
- All controller and service paths return a structured `ServiceResult<T>` JSON envelope rather than propagating uncaught exceptions (`ClassCastException`, `NullPointerException`, `CatalogPersistenceException`, or `MethodArgumentTypeMismatchException`).
- Every invalid input, wrong runtime JSON/Java type, and repository failure emits a structured SLF4J `ERROR` log entry verified in both unit and integration tests using a Logback `ListAppender`.
- **Unit & Integration Test Coverage**:
  1. `LibraryCatalogServiceTest` (32 unit tests) — Happy paths, `ArgumentCaptor` copy/fine checks, empty repo/inputs, 5,000-record/3,000-ISBN/10,000-day caps, wrong runtime types, and mocked `CatalogPersistenceException` failures.
  2. `LibraryCatalogMockMvcIntegrationTest` — Full HTTP -> `LibraryCatalogController` -> `LibraryCatalogService` -> `JdbcBookCatalogAdapter` -> H2 PostgreSQL-mode SQL tests covering full borrow/return lifecycles, empty DB, 1,200-row SQL pagination caps, 150-ISBN batch cap rejections, 10,000-day fine caps, wrong JSON types, and malformed HTTP requests.
  3. `LibraryCatalogTestcontainersIntegrationTest` — `@Testcontainers(disabledWithoutDocker = true)` running real HTTP -> JDBC -> **PostgreSQL 16** container end-to-end verification (300-row pagination caps, persisted `library_returns` fine rows, wrong-type error boundaries).

### 4. CI on Push (`.github/workflows/junit-mockito-ci.yml`)
- Runs automatically on every `push` (`on: push`) and `pull_request` across all branches on `ubuntu-latest` (with Docker available for Testcontainers PostgreSQL 16).
- Exports all externalized environment variables, executes `mvn -B clean test`, and archives Surefire XML reports (`target/surefire-reports/**/*.xml`).

---

## Environment Setup

1. Ensure **Java 21 (JDK 21)** and **Maven 3.9+** are installed (plus **Docker** to run the Testcontainers PostgreSQL 16 integration tests):
   ```bash
   java -version
   mvn -version
   docker --version
   ```
2. Copy `.env.example` and export environment variables as needed:
   ```bash
   cp .env.example .env
   set -a && source .env && set +a
   ```

---

## Running Tests (`mvn test`)

Run the complete JUnit 5, Mockito, MockMvc, and Testcontainers suite in batch mode:
```bash
mvn -B clean test
```

Run only the MockMvc + JDBC integration suite:
```bash
mvn -B test -Dtest=LibraryCatalogMockMvcIntegrationTest
```

Run only the Testcontainers PostgreSQL 16 integration suite (requires Docker):
```bash
mvn -B test -Dtest=LibraryCatalogTestcontainersIntegrationTest
```

---

## Running the Application (`mvn spring-boot:run`)

Start with default in-memory adapter:
```bash
SERVER_PORT=8080 LIBRARY_PERSISTENCE_MODE=in-memory mvn spring-boot:run
```

Start with PostgreSQL JDBC persistence:
```bash
SERVER_PORT=8080 \
LIBRARY_PERSISTENCE_MODE=jdbc \
LIBRARY_SQL_INIT_MODE=always \
LIBRARY_CATALOG_DB_URL=jdbc:postgresql://localhost:5432/library_catalog \
LIBRARY_CATALOG_DB_USER=library_app \
LIBRARY_CATALOG_DB_PASSWORD=your_password \
LIBRARY_DAILY_FINE_AMOUNT=0.50 \
LIBRARY_GRACE_PERIOD_DAYS=14 \
mvn spring-boot:run
```
