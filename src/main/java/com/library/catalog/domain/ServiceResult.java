package com.library.catalog.domain;

import java.util.List;
import java.util.Objects;

/**
 * Non-crashing operation envelope returned by LibraryCatalogService.
 * Validation errors, runtime type mismatches, and port failures are surfaced cleanly
 * without uncaught exception propagation.
 */
public record ServiceResult<T>(
        boolean success,
        T data,
        ErrorCode errorCode,
        String message,
        List<String> warnings
) {
    public static <T> ServiceResult<T> ok(T data, String message) {
        return new ServiceResult<>(true, data, null, message, List.of());
    }

    public static <T> ServiceResult<T> okWithWarnings(T data, String message, List<String> warnings) {
        List<String> safeWarnings = warnings == null ? List.of() : List.copyOf(warnings);
        return new ServiceResult<>(true, data, null, message, safeWarnings);
    }

    public static <T> ServiceResult<T> failure(ErrorCode errorCode, String message) {
        Objects.requireNonNull(errorCode, "errorCode must not be null");
        return new ServiceResult<>(false, null, errorCode, message, List.of());
    }
}
