package com.library.catalog.domain;

public record BookRecord(
        String isbn,
        String title,
        String author,
        int totalCopies,
        int availableCopies,
        boolean archived
) {
    public BookRecord decrementAvailableCopy() {
        return new BookRecord(isbn, title, author, totalCopies, availableCopies - 1, archived);
    }

    public BookRecord incrementAvailableCopy() {
        return new BookRecord(isbn, title, author, totalCopies, availableCopies + 1, archived);
    }
}
