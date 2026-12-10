package com.library.catalog.domain;

import java.util.List;

public record CatalogPage<T>(
        List<T> items,
        int page,
        int pageSize,
        long totalCount,
        boolean truncatedByLimit,
        String capAppliedMessage
) {
}
