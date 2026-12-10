package com.library.catalog.web;

import com.library.catalog.domain.BookRecord;
import com.library.catalog.domain.BorrowReceipt;
import com.library.catalog.domain.CatalogPage;
import com.library.catalog.domain.ErrorCode;
import com.library.catalog.domain.ReturnReceipt;
import com.library.catalog.domain.ServiceResult;
import com.library.catalog.service.LibraryCatalogService;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

import java.util.List;
import java.util.Map;
import java.util.Objects;

/**
 * HTTP REST boundary wiring controller requests into LibraryCatalogService while
 * validating runtime JSON field types upfront and emitting SLF4J error logs without crashing.
 */
@RestController
@RequestMapping("/api/v1/catalog")
public class LibraryCatalogController {

    private static final Logger log = LoggerFactory.getLogger(LibraryCatalogController.class);

    private final LibraryCatalogService catalogService;

    public LibraryCatalogController(LibraryCatalogService catalogService) {
        this.catalogService = Objects.requireNonNull(catalogService, "catalogService must not be null");
    }

    @PostMapping("/books")
    public ResponseEntity<ServiceResult<BookRecord>> registerBook(@RequestBody(required = false) Object rawBody) {
        if (rawBody == null) {
            ServiceResult<BookRecord> result = catalogService.registerBook(null);
            return ResponseEntity.status(mapStatus(result.errorCode())).body(result);
        }

        if (!(rawBody instanceof Map<?, ?> bodyMap)) {
            ServiceResult<BookRecord> result = catalogService.registerBook(rawBody);
            return ResponseEntity.status(mapStatus(result.errorCode())).body(result);
        }

        Object rawIsbn = bodyMap.get("isbn");
        Object rawTitle = bodyMap.get("title");
        Object rawAuthor = bodyMap.get("author");
        Object rawTotal = bodyMap.get("totalCopies");
        Object rawAvailable = bodyMap.get("availableCopies");
        Object rawArchived = bodyMap.getOrDefault("archived", Boolean.FALSE);

        if ((rawIsbn != null && !(rawIsbn instanceof String))
                || (rawTitle != null && !(rawTitle instanceof String))
                || (rawAuthor != null && !(rawAuthor instanceof String))
                || !(rawTotal instanceof Integer)
                || !(rawAvailable instanceof Integer)
                || !(rawArchived instanceof Boolean)) {
            log.error("REST registerBook rejected payload due to wrong field runtime type(s): totalType={}, availableType={}",
                    typeName(rawTotal), typeName(rawAvailable));
            ServiceResult<BookRecord> typeError = ServiceResult.failure(
                    ErrorCode.WRONG_RUNTIME_TYPE,
                    "Expected BookRecord fields (String isbn/title/author, Integer totalCopies/availableCopies, Boolean archived)."
            );
            return ResponseEntity.status(HttpStatus.BAD_REQUEST).body(typeError);
        }

        BookRecord record = new BookRecord(
                (String) rawIsbn,
                (String) rawTitle,
                (String) rawAuthor,
                (Integer) rawTotal,
                (Integer) rawAvailable,
                (Boolean) rawArchived
        );
        ServiceResult<BookRecord> result = catalogService.registerBook(record);
        if (result.success()) {
            return ResponseEntity.status(HttpStatus.CREATED).body(result);
        }
        return ResponseEntity.status(mapStatus(result.errorCode())).body(result);
    }

    @PostMapping("/borrows")
    public ResponseEntity<ServiceResult<BorrowReceipt>> borrowBook(@RequestBody(required = false) Object rawBody) {
        if (!(rawBody instanceof Map<?, ?> bodyMap)) {
            log.error("REST borrowBook rejected non-object request payload of type {}", typeName(rawBody));
            ServiceResult<BorrowReceipt> failure = rawBody == null
                    ? ServiceResult.failure(ErrorCode.INVALID_INPUT, "Borrow request payload must not be null.")
                    : ServiceResult.failure(ErrorCode.WRONG_RUNTIME_TYPE, "Expected JSON object for borrow request, received " + typeName(rawBody));
            return ResponseEntity.status(HttpStatus.BAD_REQUEST).body(failure);
        }

        ServiceResult<BorrowReceipt> result = catalogService.borrowBook(bodyMap.get("memberId"), bodyMap.get("isbn"));
        return ResponseEntity.status(result.success() ? HttpStatus.OK : mapStatus(result.errorCode())).body(result);
    }

    @PostMapping("/returns")
    public ResponseEntity<ServiceResult<ReturnReceipt>> returnBook(@RequestBody(required = false) Object rawBody) {
        if (!(rawBody instanceof Map<?, ?> bodyMap)) {
            log.error("REST returnBook rejected non-object request payload of type {}", typeName(rawBody));
            ServiceResult<ReturnReceipt> failure = rawBody == null
                    ? ServiceResult.failure(ErrorCode.INVALID_INPUT, "Return request payload must not be null.")
                    : ServiceResult.failure(ErrorCode.WRONG_RUNTIME_TYPE, "Expected JSON object for return request, received " + typeName(rawBody));
            return ResponseEntity.status(HttpStatus.BAD_REQUEST).body(failure);
        }

        ServiceResult<ReturnReceipt> result = catalogService.returnBook(
                bodyMap.get("memberId"),
                bodyMap.get("isbn"),
                bodyMap.get("daysBorrowed")
        );
        return ResponseEntity.status(result.success() ? HttpStatus.OK : mapStatus(result.errorCode())).body(result);
    }

    @GetMapping("/books")
    public ResponseEntity<ServiceResult<CatalogPage<BookRecord>>> searchCatalog(
            @RequestParam(defaultValue = "") String query,
            @RequestParam(defaultValue = "0") int page,
            @RequestParam(defaultValue = "0") int size) {
        ServiceResult<CatalogPage<BookRecord>> result = catalogService.searchCatalog(query, page, size);
        return ResponseEntity.status(result.success() ? HttpStatus.OK : mapStatus(result.errorCode())).body(result);
    }

    @PostMapping("/batch-scan")
    public ResponseEntity<ServiceResult<List<BookRecord>>> scanInventoryBatch(
            @RequestBody(required = false) Object rawBody) {
        if (rawBody == null) {
            ServiceResult<List<BookRecord>> result = catalogService.scanInventoryBatch(null);
            return ResponseEntity.status(mapStatus(result.errorCode())).body(result);
        }

        Object candidateList;
        if (rawBody instanceof Map<?, ?> bodyMap) {
            candidateList = bodyMap.get("isbns");
        } else {
            candidateList = rawBody;
        }

        if (candidateList != null && !(candidateList instanceof List<?>)) {
            log.error("REST batch-scan rejected payload due to wrong runtime type: {}", typeName(candidateList));
            ServiceResult<List<BookRecord>> typeError = ServiceResult.failure(
                    ErrorCode.WRONG_RUNTIME_TYPE,
                    "Expected JSON array of ISBN strings for batch scan, received " + typeName(candidateList)
            );
            return ResponseEntity.status(HttpStatus.BAD_REQUEST).body(typeError);
        }

        ServiceResult<List<BookRecord>> result = catalogService.scanInventoryBatch((List<?>) candidateList);
        return ResponseEntity.status(result.success() ? HttpStatus.OK : mapStatus(result.errorCode())).body(result);
    }

    @GetMapping("/raw/{lookupKey}")
    public ResponseEntity<ServiceResult<BookRecord>> inspectRawPortEntry(@PathVariable String lookupKey) {
        ServiceResult<BookRecord> result = catalogService.inspectRawPortEntry(lookupKey);
        return ResponseEntity.status(result.success() ? HttpStatus.OK : mapStatus(result.errorCode())).body(result);
    }

    private HttpStatus mapStatus(ErrorCode errorCode) {
        if (errorCode == null) {
            return HttpStatus.OK;
        }
        return switch (errorCode) {
            case INVALID_INPUT, WRONG_RUNTIME_TYPE, BATCH_LIMIT_EXCEEDED -> HttpStatus.BAD_REQUEST;
            case BOOK_NOT_FOUND -> HttpStatus.NOT_FOUND;
            case BORROW_LIMIT_EXCEEDED, BOOK_ARCHIVED, NO_COPIES_AVAILABLE, COPIES_ALREADY_AT_CAPACITY ->
                    HttpStatus.CONFLICT;
            case REPOSITORY_FAILURE -> HttpStatus.SERVICE_UNAVAILABLE;
            case UNEXPECTED_ERROR -> HttpStatus.INTERNAL_SERVER_ERROR;
        };
    }

    private String typeName(Object value) {
        return value == null ? "<null>" : value.getClass().getName();
    }
}
