package com.library.catalog.config;

import jakarta.validation.constraints.DecimalMin;
import jakarta.validation.constraints.Min;
import jakarta.validation.constraints.NotNull;
import org.springframework.boot.context.properties.ConfigurationProperties;
import org.springframework.validation.annotation.Validated;

import java.math.BigDecimal;

/**
 * Externalized service limits and overdue fine policy bound exclusively from
 * application.yml / environment variables. No defaults or credentials are hardcoded in Java source.
 */
@Validated
@ConfigurationProperties(prefix = "library.catalog")
public class LibraryCatalogProperties {

    @Min(1)
    private final int maxBorrowLimit;

    @Min(1)
    private final int maxBatchScanSize;

    @Min(1)
    private final int maxPageSize;

    @Min(1)
    private final int defaultPageSize;

    @Min(1)
    private final int maxQueryLength;

    private final boolean strictRuntimeTypeCheck;

    @NotNull
    @DecimalMin("0.00")
    private final BigDecimal dailyFineAmount;

    @Min(0)
    private final int gracePeriodDays;

    @NotNull
    @DecimalMin("0.00")
    private final BigDecimal maxFineAmount;

    public LibraryCatalogProperties(
            int maxBorrowLimit,
            int maxBatchScanSize,
            int maxPageSize,
            int defaultPageSize,
            int maxQueryLength,
            boolean strictRuntimeTypeCheck,
            BigDecimal dailyFineAmount,
            int gracePeriodDays,
            BigDecimal maxFineAmount) {
        this.maxBorrowLimit = maxBorrowLimit;
        this.maxBatchScanSize = maxBatchScanSize;
        this.maxPageSize = maxPageSize;
        this.defaultPageSize = defaultPageSize;
        this.maxQueryLength = maxQueryLength;
        this.strictRuntimeTypeCheck = strictRuntimeTypeCheck;
        this.dailyFineAmount = dailyFineAmount;
        this.gracePeriodDays = gracePeriodDays;
        this.maxFineAmount = maxFineAmount;
    }

    public int getMaxBorrowLimit() {
        return maxBorrowLimit;
    }

    public int getMaxBatchScanSize() {
        return maxBatchScanSize;
    }

    public int getMaxPageSize() {
        return maxPageSize;
    }

    public int getDefaultPageSize() {
        return defaultPageSize;
    }

    public int getMaxQueryLength() {
        return maxQueryLength;
    }

    public boolean isStrictRuntimeTypeCheck() {
        return strictRuntimeTypeCheck;
    }

    public BigDecimal getDailyFineAmount() {
        return dailyFineAmount;
    }

    public int getGracePeriodDays() {
        return gracePeriodDays;
    }

    public BigDecimal getMaxFineAmount() {
        return maxFineAmount;
    }
}
