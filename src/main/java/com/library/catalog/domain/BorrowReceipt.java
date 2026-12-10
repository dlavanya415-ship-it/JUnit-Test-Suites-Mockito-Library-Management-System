package com.library.catalog.domain;

import java.time.Instant;

public record BorrowReceipt(
        String receiptId,
        String memberId,
        String isbn,
        Instant borrowedAt,
        int remainingQuota
) {
}
