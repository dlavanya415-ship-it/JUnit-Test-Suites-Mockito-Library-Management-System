export type ErrorCode =
  | 'INVALID_INPUT'
  | 'WRONG_RUNTIME_TYPE'
  | 'BORROW_LIMIT_EXCEEDED'
  | 'BOOK_NOT_FOUND'
  | 'BOOK_ARCHIVED'
  | 'NO_COPIES_AVAILABLE'
  | 'COPIES_ALREADY_AT_CAPACITY'
  | 'BATCH_LIMIT_EXCEEDED'
  | 'REPOSITORY_FAILURE'
  | 'UNEXPECTED_ERROR';

export type LogLevel = 'DEBUG' | 'INFO' | 'WARN' | 'ERROR';

export type PortMockMode =
  | 'healthy'
  | 'empty'
  | 'large_dataset'
  | 'wrong_runtime_type'
  | 'db_failure';

export interface CatalogProperties {
  maxBorrowLimit: number;
  maxBatchScanSize: number;
  maxPageSize: number;
  defaultPageSize: number;
  maxQueryLength: number;
  strictRuntimeTypeCheck: boolean;
  dailyFineAmount: number;
  gracePeriodDays: number;
  maxFineAmount: number;
  libraryLogLevel: LogLevel;
}

export interface BookRecord {
  isbn: string;
  title: string;
  author: string;
  totalCopies: number;
  availableCopies: number;
  archived: boolean;
}

export interface BorrowReceipt {
  receiptId: string;
  memberId: string;
  isbn: string;
  borrowedAt: string;
  remainingQuota: number;
}

export interface ReturnReceipt {
  receiptId: string;
  memberId: string;
  isbn: string;
  daysBorrowed: number;
  overdueDays: number;
  fineAmount: string;
  updatedAvailableCopies: number;
  returnedAt: string;
}

export interface CatalogPage<T> {
  items: T[];
  page: number;
  pageSize: number;
  totalCount: number;
  truncatedByLimit: boolean;
  capAppliedMessage: string | null;
}

export interface ServiceResult<T> {
  success: boolean;
  data: T | null;
  errorCode: ErrorCode | null;
  message: string;
  warnings: string[];
}

export interface Slf4jLogEntry {
  id: string;
  timestamp: string;
  level: LogLevel;
  logger: string;
  message: string;
}

export interface SimulationOutcome {
  operation: string;
  result: ServiceResult<unknown>;
  logs: Slf4jLogEntry[];
  portCalls: string[];
  durationMs: number;
}

const LOG_LEVEL_WEIGHT: Record<LogLevel, number> = {
  DEBUG: 10,
  INFO: 20,
  WARN: 30,
  ERROR: 40,
};

const SEED_BOOKS: BookRecord[] = [
  {
    isbn: '9780134685991',
    title: 'Effective Java (3rd Edition)',
    author: 'Joshua Bloch',
    totalCopies: 8,
    availableCopies: 5,
    archived: false,
  },
  {
    isbn: '9780132350884',
    title: 'Clean Code',
    author: 'Robert C. Martin',
    totalCopies: 6,
    availableCopies: 3,
    archived: false,
  },
  {
    isbn: '9781449373320',
    title: 'Designing Data-Intensive Applications',
    author: 'Martin Kleppmann',
    totalCopies: 10,
    availableCopies: 4,
    archived: false,
  },
  {
    isbn: '9780201633610',
    title: 'Design Patterns',
    author: 'Erich Gamma et al.',
    totalCopies: 4,
    availableCopies: 0,
    archived: false,
  },
  {
    isbn: '9780134494166',
    title: 'Clean Architecture',
    author: 'Robert C. Martin',
    totalCopies: 5,
    availableCopies: 5,
    archived: false,
  },
  {
    isbn: '9780321349606',
    title: 'Java Concurrency in Practice',
    author: 'Brian Goetz',
    totalCopies: 3,
    availableCopies: 2,
    archived: true,
  },
];

const ISBN_REGEX = /^(?:\d{10}|\d{13})$/;

function normalizeIsbn(raw: string): string {
  return raw.replace(/[-\s]/g, '').trim();
}

function nowTime(): string {
  return new Date().toISOString().split('T')[1].replace('Z', '');
}

function emitLog(
  logs: Slf4jLogEntry[],
  configuredLevel: LogLevel,
  level: LogLevel,
  message: string
) {
  if (LOG_LEVEL_WEIGHT[level] >= LOG_LEVEL_WEIGHT[configuredLevel]) {
    logs.push({
      id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      timestamp: nowTime(),
      level,
      logger: 'c.l.c.service.LibraryCatalogService',
      message,
    });
  }
}

function buildLargeCatalogDataset(total: number): BookRecord[] {
  const sample = new Array<BookRecord>(total);
  for (let i = 0; i < total; i++) {
    sample[i] = {
      isbn: `978000${String(i).padStart(7, '0')}`,
      title: `Distributed Systems Monograph Vol. ${i + 1}`,
      author: `Resilience Author ${(i % 45) + 1}`,
      totalCopies: 5,
      availableCopies: (i % 5) + 1,
      archived: false,
    };
  }
  return sample;
}

export function simulateRegisterBook(
  rawInput: unknown,
  props: CatalogProperties,
  mode: PortMockMode
): SimulationOutcome {
  const logs: Slf4jLogEntry[] = [];
  const portCalls: string[] = [];

  if (rawInput === null || rawInput === undefined) {
    emitLog(logs, props.libraryLogLevel, 'ERROR', 'Book registration rejected: input payload is null');
    return {
      operation: 'registerBook(Object)',
      result: {
        success: false,
        data: null,
        errorCode: 'INVALID_INPUT',
        message: 'Book registration payload must not be null.',
        warnings: [],
      },
      logs,
      portCalls,
      durationMs: 1,
    };
  }

  const isBookShape =
    typeof rawInput === 'object' &&
    !Array.isArray(rawInput) &&
    'isbn' in rawInput &&
    'title' in rawInput &&
    'author' in rawInput &&
    'totalCopies' in rawInput &&
    'availableCopies' in rawInput &&
    typeof (rawInput as Record<string, unknown>).totalCopies === 'number';

  if (!isBookShape) {
    const runtimeType = Array.isArray(rawInput)
      ? 'java.util.ArrayList'
      : typeof rawInput === 'object'
        ? 'java.util.LinkedHashMap'
        : `java.lang.${typeof rawInput}`;
    emitLog(
      logs,
      props.libraryLogLevel,
      'ERROR',
      `Book registration rejected due to wrong runtime type. Expected BookRecord, received ${runtimeType}`
    );
    return {
      operation: 'registerBook(Object)',
      result: {
        success: false,
        data: null,
        errorCode: 'WRONG_RUNTIME_TYPE',
        message: `Expected BookRecord payload, but received runtime type: ${runtimeType}`,
        warnings: [],
      },
      logs,
      portCalls,
      durationMs: 1,
    };
  }

  const candidate = rawInput as BookRecord;
  const normalizedIsbn = normalizeIsbn(String(candidate.isbn ?? ''));
  if (!ISBN_REGEX.test(normalizedIsbn)) {
    const err = 'ISBN must contain 10 or 13 digits (hyphens allowed).';
    emitLog(logs, props.libraryLogLevel, 'ERROR', `Book registration failed validation for isbn=${candidate.isbn}: ${err}`);
    return {
      operation: 'registerBook(Object)',
      result: { success: false, data: null, errorCode: 'INVALID_INPUT', message: err, warnings: [] },
      logs,
      portCalls,
      durationMs: 1,
    };
  }

  if (!candidate.title?.trim() || !candidate.author?.trim()) {
    const err = !candidate.title?.trim() ? 'Book title must not be blank.' : 'Book author must not be blank.';
    emitLog(logs, props.libraryLogLevel, 'ERROR', `Book registration failed validation for isbn=${normalizedIsbn}: ${err}`);
    return {
      operation: 'registerBook(Object)',
      result: { success: false, data: null, errorCode: 'INVALID_INPUT', message: err, warnings: [] },
      logs,
      portCalls,
      durationMs: 1,
    };
  }

  if (candidate.totalCopies < 0 || candidate.availableCopies < 0 || candidate.availableCopies > candidate.totalCopies) {
    const err =
      candidate.availableCopies > candidate.totalCopies
        ? `Available copies (${candidate.availableCopies}) cannot exceed total copies (${candidate.totalCopies}).`
        : 'Copy counts must not be negative.';
    emitLog(logs, props.libraryLogLevel, 'ERROR', `Book registration failed validation for isbn=${normalizedIsbn}: ${err}`);
    return {
      operation: 'registerBook(Object)',
      result: { success: false, data: null, errorCode: 'INVALID_INPUT', message: err, warnings: [] },
      logs,
      portCalls,
      durationMs: 1,
    };
  }

  portCalls.push(`bookCatalogPort.saveBook(isbn=${normalizedIsbn})`);

  if (mode === 'db_failure') {
    emitLog(
      logs,
      props.libraryLogLevel,
      'ERROR',
      `Repository persistence failure while saving book isbn=${normalizedIsbn}: Connection pool exhausted (simulated SQL timeout)`
    );
    return {
      operation: 'registerBook(Object)',
      result: {
        success: false,
        data: null,
        errorCode: 'REPOSITORY_FAILURE',
        message: `Unable to save book ${normalizedIsbn} due to catalog repository failure: Connection pool exhausted`,
        warnings: [],
      },
      logs,
      portCalls,
      durationMs: 4,
    };
  }

  const saved: BookRecord = {
    isbn: normalizedIsbn,
    title: candidate.title.trim(),
    author: candidate.author.trim(),
    totalCopies: candidate.totalCopies,
    availableCopies: candidate.availableCopies,
    archived: Boolean(candidate.archived),
  };

  emitLog(
    logs,
    props.libraryLogLevel,
    'INFO',
    `Registered book isbn=${saved.isbn} title='${saved.title}' copies=${saved.availableCopies}/${saved.totalCopies}`
  );

  return {
    operation: 'registerBook(Object)',
    result: {
      success: true,
      data: saved,
      errorCode: null,
      message: 'Book registered successfully.',
      warnings: [],
    },
    logs,
    portCalls,
    durationMs: 2,
  };
}

export function simulateBorrowBook(
  rawMemberId: unknown,
  rawIsbn: unknown,
  activeMemberBorrows: number,
  props: CatalogProperties,
  mode: PortMockMode
): SimulationOutcome {
  const logs: Slf4jLogEntry[] = [];
  const portCalls: string[] = [];

  if (rawMemberId === null || rawMemberId === undefined || rawIsbn === null || rawIsbn === undefined) {
    emitLog(logs, props.libraryLogLevel, 'ERROR', 'Borrow request rejected: memberId or isbn is null');
    return {
      operation: 'borrowBook(Object, Object)',
      result: {
        success: false,
        data: null,
        errorCode: 'INVALID_INPUT',
        message: 'Both memberId and isbn are required to borrow a book.',
        warnings: [],
      },
      logs,
      portCalls,
      durationMs: 1,
    };
  }

  if (typeof rawMemberId !== 'string' || typeof rawIsbn !== 'string') {
    const memberType = typeof rawMemberId === 'number' ? 'java.lang.Integer' : typeof rawMemberId;
    const isbnType = Array.isArray(rawIsbn) ? 'java.util.ArrayList' : typeof rawIsbn;
    emitLog(
      logs,
      props.libraryLogLevel,
      'ERROR',
      `Borrow request rejected due to wrong runtime type. memberIdType=${memberType}, isbnType=${isbnType}`
    );
    return {
      operation: 'borrowBook(Object, Object)',
      result: {
        success: false,
        data: null,
        errorCode: 'WRONG_RUNTIME_TYPE',
        message: `Expected String arguments for memberId and isbn, but received (${memberType}, ${isbnType}).`,
        warnings: [],
      },
      logs,
      portCalls,
      durationMs: 1,
    };
  }

  const memberId = rawMemberId.trim();
  const isbn = normalizeIsbn(rawIsbn);

  if (!memberId) {
    emitLog(logs, props.libraryLogLevel, 'ERROR', 'Borrow request rejected: memberId is blank');
    return {
      operation: 'borrowBook(Object, Object)',
      result: { success: false, data: null, errorCode: 'INVALID_INPUT', message: 'Member ID must not be blank.', warnings: [] },
      logs,
      portCalls,
      durationMs: 1,
    };
  }

  if (!ISBN_REGEX.test(isbn)) {
    emitLog(logs, props.libraryLogLevel, 'ERROR', `Borrow request rejected for memberId=${memberId}: invalid ISBN '${rawIsbn}'`);
    return {
      operation: 'borrowBook(Object, Object)',
      result: {
        success: false,
        data: null,
        errorCode: 'INVALID_INPUT',
        message: 'ISBN must contain 10 or 13 digits (hyphens allowed).',
        warnings: [],
      },
      logs,
      portCalls,
      durationMs: 1,
    };
  }

  portCalls.push(`bookCatalogPort.countActiveBorrowsByMember("${memberId}")`);

  if (mode === 'db_failure') {
    emitLog(
      logs,
      props.libraryLogLevel,
      'ERROR',
      `Repository persistence failure during borrow for memberId=${memberId} isbn=${isbn}: Read replica timeout`
    );
    return {
      operation: 'borrowBook(Object, Object)',
      result: {
        success: false,
        data: null,
        errorCode: 'REPOSITORY_FAILURE',
        message: 'Unable to process borrow request due to catalog repository failure: Read replica timeout',
        warnings: [],
      },
      logs,
      portCalls,
      durationMs: 5,
    };
  }

  if (activeMemberBorrows >= props.maxBorrowLimit) {
    emitLog(
      logs,
      props.libraryLogLevel,
      'WARN',
      `Borrow denied for memberId=${memberId}: activeBorrows=${activeMemberBorrows} reached maxBorrowLimit=${props.maxBorrowLimit}`
    );
    return {
      operation: 'borrowBook(Object, Object)',
      result: {
        success: false,
        data: null,
        errorCode: 'BORROW_LIMIT_EXCEEDED',
        message: `Member ${memberId} has reached the maximum borrow limit of ${props.maxBorrowLimit} active books.`,
        warnings: [],
      },
      logs,
      portCalls,
      durationMs: 2,
    };
  }

  portCalls.push(`bookCatalogPort.findByIsbn("${isbn}")`);
  const book =
    mode === 'empty'
      ? undefined
      : SEED_BOOKS.find((b) => b.isbn === isbn) ??
        (mode === 'large_dataset'
          ? {
              isbn,
              title: 'Large Dataset Catalog Volume',
              author: 'Resilience Author',
              totalCopies: 4,
              availableCopies: 2,
              archived: false,
            }
          : undefined);

  if (!book) {
    emitLog(logs, props.libraryLogLevel, 'WARN', `Borrow denied for memberId=${memberId}: book isbn=${isbn} not found`);
    return {
      operation: 'borrowBook(Object, Object)',
      result: {
        success: false,
        data: null,
        errorCode: 'BOOK_NOT_FOUND',
        message: `Book with ISBN ${isbn} was not found in the catalog.`,
        warnings: [],
      },
      logs,
      portCalls,
      durationMs: 2,
    };
  }

  if (book.archived) {
    emitLog(logs, props.libraryLogLevel, 'WARN', `Borrow denied for memberId=${memberId}: book isbn=${isbn} is archived`);
    return {
      operation: 'borrowBook(Object, Object)',
      result: {
        success: false,
        data: null,
        errorCode: 'BOOK_ARCHIVED',
        message: `Book with ISBN ${isbn} is archived and cannot be borrowed.`,
        warnings: [],
      },
      logs,
      portCalls,
      durationMs: 2,
    };
  }

  if (book.availableCopies <= 0) {
    emitLog(logs, props.libraryLogLevel, 'WARN', `Borrow denied for memberId=${memberId}: book isbn=${isbn} has 0 available copies`);
    return {
      operation: 'borrowBook(Object, Object)',
      result: {
        success: false,
        data: null,
        errorCode: 'NO_COPIES_AVAILABLE',
        message: `No copies are currently available for ISBN ${isbn}.`,
        warnings: [],
      },
      logs,
      portCalls,
      durationMs: 2,
    };
  }

  const remainingQuota = props.maxBorrowLimit - (activeMemberBorrows + 1);
  portCalls.push(`bookCatalogPort.recordBorrow("${memberId}", "${isbn}", ${remainingQuota})`);
  const receipt: BorrowReceipt = {
    receiptId: `rcpt-${Math.random().toString(36).slice(2, 8)}`,
    memberId,
    isbn,
    borrowedAt: new Date().toISOString(),
    remainingQuota,
  };

  emitLog(
    logs,
    props.libraryLogLevel,
    'INFO',
    `Borrow completed receiptId=${receipt.receiptId} memberId=${memberId} isbn=${isbn} remainingQuota=${remainingQuota}`
  );

  return {
    operation: 'borrowBook(Object, Object)',
    result: {
      success: true,
      data: receipt,
      errorCode: null,
      message: 'Book borrowed successfully.',
      warnings: [],
    },
    logs,
    portCalls,
    durationMs: 3,
  };
}

export function simulateSearchCatalog(
  query: string,
  requestedPage: number,
  requestedPageSize: number,
  props: CatalogProperties,
  mode: PortMockMode
): SimulationOutcome {
  const logs: Slf4jLogEntry[] = [];
  const portCalls: string[] = [];

  if (requestedPage < 0) {
    emitLog(logs, props.libraryLogLevel, 'ERROR', `Catalog search rejected: negative page index ${requestedPage}`);
    return {
      operation: 'searchCatalog(String, int, int)',
      result: {
        success: false,
        data: null,
        errorCode: 'INVALID_INPUT',
        message: 'Page index must be zero or greater.',
        warnings: [],
      },
      logs,
      portCalls,
      durationMs: 1,
    };
  }

  const normalizedQuery = query.trim();
  if (normalizedQuery.length > props.maxQueryLength) {
    emitLog(
      logs,
      props.libraryLogLevel,
      'ERROR',
      `Catalog search rejected: query length ${normalizedQuery.length} exceeds maxQueryLength=${props.maxQueryLength}`
    );
    return {
      operation: 'searchCatalog(String, int, int)',
      result: {
        success: false,
        data: null,
        errorCode: 'INVALID_INPUT',
        message: `Search query exceeds maximum allowed length of ${props.maxQueryLength} characters.`,
        warnings: [],
      },
      logs,
      portCalls,
      durationMs: 1,
    };
  }

  const warnings: string[] = [];
  let effectivePageSize = requestedPageSize;
  let truncatedByLimit = false;
  let capAppliedMessage: string | null = null;

  if (effectivePageSize <= 0) {
    effectivePageSize = props.defaultPageSize;
    capAppliedMessage = `Non-positive page size defaulted to ${effectivePageSize}.`;
    warnings.push(capAppliedMessage);
  } else if (effectivePageSize > props.maxPageSize) {
    effectivePageSize = props.maxPageSize;
    truncatedByLimit = true;
    capAppliedMessage = `Requested page size ${requestedPageSize} capped to maxPageSize=${effectivePageSize}.`;
    warnings.push(capAppliedMessage);
    emitLog(logs, props.libraryLogLevel, 'WARN', capAppliedMessage);
  }

  portCalls.push('bookCatalogPort.countAllBooks()');

  if (mode === 'db_failure') {
    emitLog(logs, props.libraryLogLevel, 'ERROR', 'Repository persistence failure during catalog search: Deadlock detected');
    return {
      operation: 'searchCatalog(String, int, int)',
      result: {
        success: false,
        data: null,
        errorCode: 'REPOSITORY_FAILURE',
        message: 'Unable to query catalog due to repository failure: Deadlock detected',
        warnings: [],
      },
      logs,
      portCalls,
      durationMs: 4,
    };
  }

  if (mode === 'empty') {
    emitLog(logs, props.libraryLogLevel, 'INFO', `Catalog search completed on empty repository for query='${normalizedQuery}'`);
    const emptyPage: CatalogPage<BookRecord> = {
      items: [],
      page: requestedPage,
      pageSize: effectivePageSize,
      totalCount: 0,
      truncatedByLimit,
      capAppliedMessage,
    };
    return {
      operation: 'searchCatalog(String, int, int)',
      result: {
        success: true,
        data: emptyPage,
        errorCode: null,
        message: 'Catalog is currently empty.',
        warnings,
      },
      logs,
      portCalls,
      durationMs: 1,
    };
  }

  const source = mode === 'large_dataset' ? buildLargeCatalogDataset(5000) : SEED_BOOKS;
  const offset = requestedPage * effectivePageSize;
  portCalls.push(`bookCatalogPort.findBooksPage(offset=${offset}, limit=${effectivePageSize})`);

  const pageRows = source.slice(offset, offset + effectivePageSize);
  const lower = normalizedQuery.toLowerCase();
  const filtered = pageRows.filter(
    (b) =>
      !lower ||
      b.title.toLowerCase().includes(lower) ||
      b.author.toLowerCase().includes(lower) ||
      b.isbn.toLowerCase().includes(lower)
  );

  emitLog(
    logs,
    props.libraryLogLevel,
    'DEBUG',
    `Catalog search page=${requestedPage} size=${effectivePageSize} totalCount=${source.length} returned=${filtered.length}`
  );

  const page: CatalogPage<BookRecord> = {
    items: filtered,
    page: requestedPage,
    pageSize: effectivePageSize,
    totalCount: source.length,
    truncatedByLimit,
    capAppliedMessage,
  };

  return {
    operation: 'searchCatalog(String, int, int)',
    result: {
      success: true,
      data: page,
      errorCode: null,
      message: 'Catalog page retrieved successfully.',
      warnings,
    },
    logs,
    portCalls,
    durationMs: mode === 'large_dataset' ? 6 : 2,
  };
}

export function simulateScanBatch(
  rawIsbns: unknown[] | null,
  props: CatalogProperties,
  mode: PortMockMode
): SimulationOutcome {
  const logs: Slf4jLogEntry[] = [];
  const portCalls: string[] = [];

  if (rawIsbns === null) {
    emitLog(logs, props.libraryLogLevel, 'ERROR', 'Batch inventory scan rejected: input list is null');
    return {
      operation: 'scanInventoryBatch(List<?>)',
      result: {
        success: false,
        data: null,
        errorCode: 'INVALID_INPUT',
        message: 'Batch ISBN list must not be null.',
        warnings: [],
      },
      logs,
      portCalls,
      durationMs: 1,
    };
  }

  if (rawIsbns.length === 0) {
    emitLog(logs, props.libraryLogLevel, 'INFO', 'Batch inventory scan completed immediately for empty ISBN list');
    return {
      operation: 'scanInventoryBatch(List<?>)',
      result: {
        success: true,
        data: [],
        errorCode: null,
        message: 'No ISBNs supplied; returned empty scan result.',
        warnings: [],
      },
      logs,
      portCalls,
      durationMs: 1,
    };
  }

  if (rawIsbns.length > props.maxBatchScanSize) {
    emitLog(
      logs,
      props.libraryLogLevel,
      'ERROR',
      `Batch inventory scan rejected: requested size ${rawIsbns.length} exceeds maxBatchScanSize=${props.maxBatchScanSize}`
    );
    return {
      operation: 'scanInventoryBatch(List<?>)',
      result: {
        success: false,
        data: null,
        errorCode: 'BATCH_LIMIT_EXCEEDED',
        message: `Batch scan size ${rawIsbns.length} exceeds configured limit of ${props.maxBatchScanSize}.`,
        warnings: [],
      },
      logs,
      portCalls,
      durationMs: 1,
    };
  }

  const normalizedIsbns: string[] = [];
  for (let i = 0; i < rawIsbns.length; i++) {
    const item = rawIsbns[i];
    if (item === null || item === undefined) {
      emitLog(logs, props.libraryLogLevel, 'ERROR', `Batch inventory scan rejected: null ISBN at index ${i}`);
      return {
        operation: 'scanInventoryBatch(List<?>)',
        result: {
          success: false,
          data: null,
          errorCode: 'INVALID_INPUT',
          message: `Batch contains a null ISBN at index ${i}.`,
          warnings: [],
        },
        logs,
        portCalls,
        durationMs: 1,
      };
    }
    if (typeof item !== 'string') {
      const actualType = typeof item === 'number' ? 'java.lang.Integer' : 'java.lang.Object';
      emitLog(logs, props.libraryLogLevel, 'ERROR', `Batch inventory scan rejected at index ${i}: wrong runtime type ${actualType}`);
      return {
        operation: 'scanInventoryBatch(List<?>)',
        result: {
          success: false,
          data: null,
          errorCode: 'WRONG_RUNTIME_TYPE',
          message: `Expected String ISBN at index ${i}, but received runtime type: ${actualType}`,
          warnings: [],
        },
        logs,
        portCalls,
        durationMs: 1,
      };
    }
    const normalized = normalizeIsbn(item);
    if (!ISBN_REGEX.test(normalized)) {
      emitLog(logs, props.libraryLogLevel, 'ERROR', `Batch inventory scan rejected at index ${i}: invalid ISBN '${item}'`);
      return {
        operation: 'scanInventoryBatch(List<?>)',
        result: {
          success: false,
          data: null,
          errorCode: 'INVALID_INPUT',
          message: `Invalid ISBN format at batch index ${i}.`,
          warnings: [],
        },
        logs,
        portCalls,
        durationMs: 1,
      };
    }
    normalizedIsbns.push(normalized);
  }

  if (mode === 'db_failure') {
    portCalls.push(`bookCatalogPort.findByIsbn("${normalizedIsbns[0]}")`);
    emitLog(
      logs,
      props.libraryLogLevel,
      'ERROR',
      'Repository persistence failure during batch inventory scan: Socket closed unexpectedly'
    );
    return {
      operation: 'scanInventoryBatch(List<?>)',
      result: {
        success: false,
        data: null,
        errorCode: 'REPOSITORY_FAILURE',
        message: 'Batch inventory scan aborted due to repository failure: Socket closed unexpectedly',
        warnings: [],
      },
      logs,
      portCalls,
      durationMs: 3,
    };
  }

  const found: BookRecord[] = [];
  for (const isbn of normalizedIsbns.slice(0, 5)) {
    portCalls.push(`bookCatalogPort.findByIsbn("${isbn}")`);
  }
  if (normalizedIsbns.length > 5) {
    portCalls.push(`... (${normalizedIsbns.length - 5} additional findByIsbn calls)`);
  }

  for (const isbn of normalizedIsbns) {
    if (mode === 'empty') continue;
    const match = SEED_BOOKS.find((b) => b.isbn === isbn);
    if (match) found.push(match);
  }

  emitLog(logs, props.libraryLogLevel, 'INFO', `Batch inventory scan resolved ${found.length} of ${normalizedIsbns.length} ISBNs`);

  return {
    operation: 'scanInventoryBatch(List<?>)',
    result: {
      success: true,
      data: found,
      errorCode: null,
      message: 'Batch inventory scan completed.',
      warnings: [],
    },
    logs,
    portCalls,
    durationMs: 3,
  };
}

export function simulateRawPortLookup(
  lookupKey: string,
  props: CatalogProperties,
  mode: PortMockMode
): SimulationOutcome {
  const logs: Slf4jLogEntry[] = [];
  const portCalls: string[] = [];

  if (!lookupKey.trim()) {
    emitLog(logs, props.libraryLogLevel, 'ERROR', 'Raw port lookup rejected: lookupKey is blank');
    return {
      operation: 'inspectRawPortEntry(String)',
      result: { success: false, data: null, errorCode: 'INVALID_INPUT', message: 'Lookup key must not be blank.', warnings: [] },
      logs,
      portCalls,
      durationMs: 1,
    };
  }

  const key = lookupKey.trim();
  portCalls.push(`bookCatalogPort.fetchRawCatalogPayload("${key}")`);

  if (mode === 'db_failure') {
    emitLog(logs, props.libraryLogLevel, 'ERROR', `Repository persistence failure during raw port lookup key=${key}: Connection reset`);
    return {
      operation: 'inspectRawPortEntry(String)',
      result: {
        success: false,
        data: null,
        errorCode: 'REPOSITORY_FAILURE',
        message: 'Raw port lookup failed due to repository error: Connection reset',
        warnings: [],
      },
      logs,
      portCalls,
      durationMs: 4,
    };
  }

  if (mode === 'wrong_runtime_type') {
    emitLog(
      logs,
      props.libraryLogLevel,
      'ERROR',
      `Raw port lookup failed runtime type check for key=${key}. Expected BookRecord, received java.util.LinkedHashMap`
    );
    return {
      operation: 'inspectRawPortEntry(String)',
      result: {
        success: false,
        data: null,
        errorCode: 'WRONG_RUNTIME_TYPE',
        message: `Port returned unexpected runtime type java.util.LinkedHashMap instead of BookRecord for key ${key}.`,
        warnings: [],
      },
      logs,
      portCalls,
      durationMs: 2,
    };
  }

  if (mode === 'empty') {
    emitLog(logs, props.libraryLogLevel, 'WARN', `Raw port lookup returned null for key=${key}`);
    return {
      operation: 'inspectRawPortEntry(String)',
      result: {
        success: false,
        data: null,
        errorCode: 'BOOK_NOT_FOUND',
        message: `No catalog payload found for key ${key}.`,
        warnings: [],
      },
      logs,
      portCalls,
      durationMs: 2,
    };
  }

  const record = SEED_BOOKS.find((b) => b.isbn === normalizeIsbn(key)) ?? SEED_BOOKS[0];
  return {
    operation: 'inspectRawPortEntry(String)',
    result: {
      success: true,
      data: record,
      errorCode: null,
      message: 'Raw catalog payload validated successfully.',
      warnings: [],
    },
    logs,
    portCalls,
    durationMs: 2,
  };
}

export function simulateReturnBook(
  rawMemberId: unknown,
  rawIsbn: unknown,
  rawDaysBorrowed: unknown,
  props: CatalogProperties,
  mode: PortMockMode
): SimulationOutcome {
  const logs: Slf4jLogEntry[] = [];
  const portCalls: string[] = [];

  if (
    rawMemberId === null ||
    rawMemberId === undefined ||
    rawIsbn === null ||
    rawIsbn === undefined ||
    rawDaysBorrowed === null ||
    rawDaysBorrowed === undefined
  ) {
    emitLog(logs, props.libraryLogLevel, 'ERROR', 'Book return rejected: memberId, isbn, or daysBorrowed is null');
    return {
      operation: 'returnBook(Object, Object, Object)',
      result: {
        success: false,
        data: null,
        errorCode: 'INVALID_INPUT',
        message: 'memberId, isbn, and daysBorrowed are all required to return a book.',
        warnings: [],
      },
      logs,
      portCalls,
      durationMs: 1,
    };
  }

  const isInt = typeof rawDaysBorrowed === 'number' && Number.isInteger(rawDaysBorrowed);
  if (typeof rawMemberId !== 'string' || typeof rawIsbn !== 'string' || !isInt) {
    const memberType = typeof rawMemberId === 'number' ? 'java.lang.Integer' : typeof rawMemberId;
    const isbnType = typeof rawIsbn === 'object' ? 'java.util.LinkedHashMap' : typeof rawIsbn;
    const daysType =
      typeof rawDaysBorrowed === 'string'
        ? 'java.lang.String'
        : typeof rawDaysBorrowed === 'number'
          ? 'java.lang.Double'
          : typeof rawDaysBorrowed;
    emitLog(
      logs,
      props.libraryLogLevel,
      'ERROR',
      `Book return rejected due to wrong runtime type. memberIdType=${memberType}, isbnType=${isbnType}, daysBorrowedType=${daysType}`
    );
    return {
      operation: 'returnBook(Object, Object, Object)',
      result: {
        success: false,
        data: null,
        errorCode: 'WRONG_RUNTIME_TYPE',
        message: `Expected (String, String, Integer) for returnBook, but received (${memberType}, ${isbnType}, ${daysType}).`,
        warnings: [],
      },
      logs,
      portCalls,
      durationMs: 1,
    };
  }

  const memberId = rawMemberId.trim();
  if (!memberId) {
    emitLog(logs, props.libraryLogLevel, 'ERROR', 'Book return rejected: memberId is blank');
    return {
      operation: 'returnBook(Object, Object, Object)',
      result: { success: false, data: null, errorCode: 'INVALID_INPUT', message: 'Member ID must not be blank.', warnings: [] },
      logs,
      portCalls,
      durationMs: 1,
    };
  }

  const isbn = normalizeIsbn(rawIsbn);
  if (!ISBN_REGEX.test(isbn)) {
    emitLog(logs, props.libraryLogLevel, 'ERROR', `Book return rejected for memberId=${memberId}: invalid ISBN '${rawIsbn}'`);
    return {
      operation: 'returnBook(Object, Object, Object)',
      result: {
        success: false,
        data: null,
        errorCode: 'INVALID_INPUT',
        message: 'ISBN must contain 10 or 13 digits (hyphens allowed).',
        warnings: [],
      },
      logs,
      portCalls,
      durationMs: 1,
    };
  }

  const daysBorrowed = rawDaysBorrowed as number;
  if (daysBorrowed < 0) {
    emitLog(
      logs,
      props.libraryLogLevel,
      'ERROR',
      `Book return rejected for memberId=${memberId} isbn=${isbn}: negative daysBorrowed=${daysBorrowed}`
    );
    return {
      operation: 'returnBook(Object, Object, Object)',
      result: {
        success: false,
        data: null,
        errorCode: 'INVALID_INPUT',
        message: 'Days borrowed must be zero or greater.',
        warnings: [],
      },
      logs,
      portCalls,
      durationMs: 1,
    };
  }

  portCalls.push(`bookCatalogPort.findByIsbn("${isbn}")`);

  if (mode === 'db_failure') {
    emitLog(
      logs,
      props.libraryLogLevel,
      'ERROR',
      `Repository persistence failure during return for memberId=${memberId} isbn=${isbn}: Primary write node unavailable`
    );
    return {
      operation: 'returnBook(Object, Object, Object)',
      result: {
        success: false,
        data: null,
        errorCode: 'REPOSITORY_FAILURE',
        message: 'Unable to process book return due to catalog repository failure: Primary write node unavailable',
        warnings: [],
      },
      logs,
      portCalls,
      durationMs: 4,
    };
  }

  const existing =
    mode === 'empty'
      ? undefined
      : SEED_BOOKS.find((b) => b.isbn === isbn) ??
        (mode === 'large_dataset'
          ? {
              isbn,
              title: 'Large Dataset Catalog Volume',
              author: 'Resilience Author',
              totalCopies: 5,
              availableCopies: 2,
              archived: false,
            }
          : undefined);

  if (!existing) {
    emitLog(logs, props.libraryLogLevel, 'WARN', `Book return denied for memberId=${memberId}: book isbn=${isbn} not found`);
    return {
      operation: 'returnBook(Object, Object, Object)',
      result: {
        success: false,
        data: null,
        errorCode: 'BOOK_NOT_FOUND',
        message: `Book with ISBN ${isbn} was not found in the catalog.`,
        warnings: [],
      },
      logs,
      portCalls,
      durationMs: 2,
    };
  }

  if (existing.availableCopies >= existing.totalCopies) {
    emitLog(
      logs,
      props.libraryLogLevel,
      'ERROR',
      `Book return rejected for memberId=${memberId} isbn=${isbn}: availableCopies=${existing.availableCopies} already at totalCopies=${existing.totalCopies}`
    );
    return {
      operation: 'returnBook(Object, Object, Object)',
      result: {
        success: false,
        data: null,
        errorCode: 'COPIES_ALREADY_AT_CAPACITY',
        message: `Cannot return ISBN ${isbn} because all ${existing.totalCopies} copies are already marked available.`,
        warnings: [],
      },
      logs,
      portCalls,
      durationMs: 2,
    };
  }

  const overdueDays = Math.max(0, daysBorrowed - props.gracePeriodDays);
  const rawFine = overdueDays * props.dailyFineAmount;
  const warnings: string[] = [];
  let appliedFine = rawFine;
  if (rawFine > props.maxFineAmount) {
    appliedFine = props.maxFineAmount;
    const capMsg = `Calculated fine ${rawFine.toFixed(2)} capped to maxFineAmount=${props.maxFineAmount.toFixed(2)}.`;
    warnings.push(capMsg);
    emitLog(logs, props.libraryLogLevel, 'WARN', capMsg);
  }

  const updatedAvailableCopies = existing.availableCopies + 1;
  const fineStr = appliedFine.toFixed(2);
  portCalls.push(`bookCatalogPort.saveBook(isbn=${isbn}, availableCopies=${updatedAvailableCopies}/${existing.totalCopies})`);
  portCalls.push(`bookCatalogPort.recordReturn("${memberId}", "${isbn}", overdueDays=${overdueDays}, fine=${fineStr})`);

  const receipt: ReturnReceipt = {
    receiptId: `ret-${Math.random().toString(36).slice(2, 8)}`,
    memberId,
    isbn,
    daysBorrowed,
    overdueDays,
    fineAmount: fineStr,
    updatedAvailableCopies,
    returnedAt: new Date().toISOString(),
  };

  emitLog(
    logs,
    props.libraryLogLevel,
    'INFO',
    `Book return completed receiptId=${receipt.receiptId} memberId=${memberId} isbn=${isbn} overdueDays=${overdueDays} fine=${fineStr} available=${updatedAvailableCopies}/${existing.totalCopies}`
  );

  return {
    operation: 'returnBook(Object, Object, Object)',
    result: {
      success: true,
      data: receipt,
      errorCode: null,
      message: 'Book returned successfully.',
      warnings,
    },
    logs,
    portCalls,
    durationMs: 3,
  };
}
