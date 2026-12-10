package com.library.catalog.port;

/**
 * Domain persistence exception thrown by BookCatalogPort implementations
 * on database timeouts, connection drops, or serialization failures.
 */
public class CatalogPersistenceException extends RuntimeException {

    public CatalogPersistenceException(String message) {
        super(message);
    }

    public CatalogPersistenceException(String message, Throwable cause) {
        super(message, cause);
    }
}
