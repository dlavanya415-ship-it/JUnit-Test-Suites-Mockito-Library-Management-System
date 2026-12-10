CREATE TABLE IF NOT EXISTS library_books (
    isbn VARCHAR(13) PRIMARY KEY,
    title VARCHAR(255) NOT NULL,
    author VARCHAR(255) NOT NULL,
    total_copies INT NOT NULL,
    available_copies INT NOT NULL,
    archived BOOLEAN NOT NULL DEFAULT FALSE
);

CREATE TABLE IF NOT EXISTS library_borrows (
    id VARCHAR(64) PRIMARY KEY,
    member_id VARCHAR(120) NOT NULL,
    isbn VARCHAR(13) NOT NULL,
    active BOOLEAN NOT NULL DEFAULT TRUE,
    borrowed_at TIMESTAMP WITH TIME ZONE NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_library_borrows_member_active
    ON library_borrows (member_id, active);

CREATE TABLE IF NOT EXISTS library_returns (
    id VARCHAR(64) PRIMARY KEY,
    member_id VARCHAR(120) NOT NULL,
    isbn VARCHAR(13) NOT NULL,
    overdue_days INT NOT NULL,
    fine_amount NUMERIC(10, 2) NOT NULL,
    updated_available_copies INT NOT NULL,
    returned_at TIMESTAMP WITH TIME ZONE NOT NULL
);
