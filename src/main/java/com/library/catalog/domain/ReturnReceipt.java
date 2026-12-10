package com.library.catalog.domain;

import java.math.BigDecimal;
import java.time.Instant;

public record ReturnReceipt(
        String receiptId,
        String memberId,
        String isbn,
        int daysBorrowed,
        int overdueDays,
        BigDecimal fineAmount,
        int updatedAvailableCopies,
        Instant returnedAt
) {
}
