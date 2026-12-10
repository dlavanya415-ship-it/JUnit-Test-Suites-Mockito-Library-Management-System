package com.library.catalog.web;

import com.library.catalog.domain.ErrorCode;
import com.library.catalog.domain.ServiceResult;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.http.converter.HttpMessageNotReadableException;
import org.springframework.web.bind.MissingServletRequestParameterException;
import org.springframework.web.bind.annotation.ExceptionHandler;
import org.springframework.web.bind.annotation.RestControllerAdvice;
import org.springframework.web.method.annotation.MethodArgumentTypeMismatchException;

/**
 * Non-crashing HTTP error boundary logging malformed JSON, query parameter type mismatches,
 * and unexpected controller exceptions via SLF4J before returning structured ServiceResult payloads.
 */
@RestControllerAdvice
public class GlobalCatalogExceptionHandler {

    private static final Logger log = LoggerFactory.getLogger(GlobalCatalogExceptionHandler.class);

    @ExceptionHandler(MethodArgumentTypeMismatchException.class)
    public ResponseEntity<ServiceResult<Void>> handleTypeMismatch(MethodArgumentTypeMismatchException ex) {
        String expectedType = ex.getRequiredType() == null ? "unknown" : ex.getRequiredType().getSimpleName();
        log.error("HTTP parameter type mismatch on '{}' (expected {}): {}",
                ex.getName(), expectedType, ex.getMessage());
        return ResponseEntity.status(HttpStatus.BAD_REQUEST).body(
                ServiceResult.failure(
                        ErrorCode.WRONG_RUNTIME_TYPE,
                        "Parameter '" + ex.getName() + "' requires type " + expectedType + "."
                )
        );
    }

    @ExceptionHandler(HttpMessageNotReadableException.class)
    public ResponseEntity<ServiceResult<Void>> handleUnreadableBody(HttpMessageNotReadableException ex) {
        log.error("Malformed HTTP JSON payload rejected at controller boundary: {}", ex.getMessage());
        return ResponseEntity.status(HttpStatus.BAD_REQUEST).body(
                ServiceResult.failure(
                        ErrorCode.INVALID_INPUT,
                        "Request body is missing or contains malformed JSON."
                )
        );
    }

    @ExceptionHandler(MissingServletRequestParameterException.class)
    public ResponseEntity<ServiceResult<Void>> handleMissingParam(MissingServletRequestParameterException ex) {
        log.error("Missing required HTTP query parameter '{}': {}", ex.getParameterName(), ex.getMessage());
        return ResponseEntity.status(HttpStatus.BAD_REQUEST).body(
                ServiceResult.failure(
                        ErrorCode.INVALID_INPUT,
                        "Required query parameter '" + ex.getParameterName() + "' is missing."
                )
        );
    }

    @ExceptionHandler(Exception.class)
    public ResponseEntity<ServiceResult<Void>> handleUnexpected(Exception ex) {
        log.error("Unhandled controller boundary error: {}", ex.getMessage(), ex);
        return ResponseEntity.status(HttpStatus.INTERNAL_SERVER_ERROR).body(
                ServiceResult.failure(
                        ErrorCode.UNEXPECTED_ERROR,
                        "Unexpected error occurred while processing catalog request."
                )
        );
    }
}
