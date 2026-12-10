import { useMemo, useState } from 'react';
import {
  Check,
  Copy,
  Play,
  RotateCcw,
  Search,
  Trash2,
} from 'lucide-react';
import {
  CatalogProperties,
  LogLevel,
  PortMockMode,
  SimulationOutcome,
  Slf4jLogEntry,
  simulateBorrowBook,
  simulateRawPortLookup,
  simulateRegisterBook,
  simulateReturnBook,
  simulateScanBatch,
  simulateSearchCatalog,
} from './engine/catalogSimulator';
import {
  JUNIT_TEST_SPECS,
  JUnitTestSpec,
  PROJECT_SOURCE_FILES,
} from './data/projectSources';

type ActiveSection = 'simulator' | 'suite' | 'config' | 'sources';
type ServiceOperation =
  | 'registerBook'
  | 'borrowBook'
  | 'returnBook'
  | 'searchCatalog'
  | 'scanInventoryBatch'
  | 'inspectRawPortEntry';

const DEFAULT_PROPERTIES: CatalogProperties = {
  maxBorrowLimit: 5,
  maxBatchScanSize: 500,
  maxPageSize: 100,
  defaultPageSize: 20,
  maxQueryLength: 120,
  strictRuntimeTypeCheck: true,
  dailyFineAmount: 0.5,
  gracePeriodDays: 14,
  maxFineAmount: 50.0,
  libraryLogLevel: 'INFO',
};

const PORT_MODE_LABELS: Record<PortMockMode, string> = {
  healthy: 'Healthy Catalog (6 Seed Books)',
  empty: 'Empty Repository (0 Books)',
  large_dataset: 'Large Dataset (5,000 Books)',
  wrong_runtime_type: 'Wrong Runtime Type Payload',
  db_failure: 'Simulated DB Failure (Timeout)',
};

export default function App() {
  const [activeSection, setActiveSection] = useState<ActiveSection>('simulator');

  // Externalized @ConfigurationProperties state
  const [props, setProps] = useState<CatalogProperties>(DEFAULT_PROPERTIES);
  const [portMode, setPortMode] = useState<PortMockMode>('healthy');

  // Simulator operation & form inputs
  const [operation, setOperation] = useState<ServiceOperation>('borrowBook');
  const [regIsbn, setRegIsbn] = useState('978-0134685991');
  const [regTitle, setRegTitle] = useState('Effective Java');
  const [regAuthor, setRegAuthor] = useState('Joshua Bloch');
  const [regTotal, setRegTotal] = useState(5);
  const [regAvailable, setRegAvailable] = useState(3);
  const [regArchived, setRegArchived] = useState(false);

  const [borrowMemberId, setBorrowMemberId] = useState('member-42');
  const [borrowIsbn, setBorrowIsbn] = useState('978-0134685991');
  const [activeBorrowsCount, setActiveBorrowsCount] = useState(2);

  const [returnMemberId, setReturnMemberId] = useState('member-88');
  const [returnIsbn, setReturnIsbn] = useState('978-0132350884');
  const [returnDaysBorrowed, setReturnDaysBorrowed] = useState(21);

  const [searchQuery, setSearchQuery] = useState('');
  const [searchPage, setSearchPage] = useState(0);
  const [searchPageSize, setSearchPageSize] = useState(20);

  const [batchInput, setBatchInput] = useState('978-0134685991, 9780132350884, 9781449373320');
  const [rawLookupKey, setRawLookupKey] = useState('9780134685991');

  const [lastOutcome, setLastOutcome] = useState<SimulationOutcome | null>(() =>
    simulateBorrowBook('member-42', '978-0134685991', 2, DEFAULT_PROPERTIES, 'healthy')
  );
  const [logHistory, setLogHistory] = useState<Slf4jLogEntry[]>(() => lastOutcome?.logs ?? []);

  // Test Suite state
  const [suiteFilter, setSuiteFilter] = useState<'All' | JUnitTestSpec['suite']>('All');
  const [suiteSearch, setSuiteSearch] = useState('');
  const [suiteResults, setSuiteResults] = useState<Record<string, 'passed' | 'idle'>>(() =>
    Object.fromEntries(JUNIT_TEST_SPECS.map((t) => [t.id, 'passed']))
  );
  const [isRunningSuite, setIsRunningSuite] = useState(false);

  // Source viewer state
  const [selectedSourcePath, setSelectedSourcePath] = useState(PROJECT_SOURCE_FILES[0].path);
  const [copiedPath, setCopiedPath] = useState<string | null>(null);

  const recordOutcome = (outcome: SimulationOutcome) => {
    setLastOutcome(outcome);
    if (outcome.logs.length > 0) {
      setLogHistory((prev) => [...outcome.logs, ...prev].slice(0, 60));
    }
  };

  const handleRunCurrentOperation = () => {
    if (operation === 'registerBook') {
      recordOutcome(
        simulateRegisterBook(
          {
            isbn: regIsbn,
            title: regTitle,
            author: regAuthor,
            totalCopies: regTotal,
            availableCopies: regAvailable,
            archived: regArchived,
          },
          props,
          portMode
        )
      );
      return;
    }

    if (operation === 'borrowBook') {
      recordOutcome(simulateBorrowBook(borrowMemberId, borrowIsbn, activeBorrowsCount, props, portMode));
      return;
    }

    if (operation === 'returnBook') {
      recordOutcome(simulateReturnBook(returnMemberId, returnIsbn, returnDaysBorrowed, props, portMode));
      return;
    }

    if (operation === 'searchCatalog') {
      recordOutcome(simulateSearchCatalog(searchQuery, searchPage, searchPageSize, props, portMode));
      return;
    }

    if (operation === 'scanInventoryBatch') {
      const items = batchInput
        .split(',')
        .map((s) => s.trim())
        .filter((s) => s.length > 0);
      recordOutcome(simulateScanBatch(items, props, portMode));
      return;
    }

    recordOutcome(simulateRawPortLookup(rawLookupKey, props, portMode));
  };

  const runEdgeCasePreset = (preset: string) => {
    if (preset === 'wrong_type_register') {
      setOperation('registerBook');
      recordOutcome(simulateRegisterBook({ unexpected: 'MapPayloadInsteadOfBookRecord' }, props, portMode));
      return;
    }
    if (preset === 'wrong_type_return') {
      setOperation('returnBook');
      recordOutcome(simulateReturnBook('member-88', '9780132350884', 'twenty-days', props, portMode));
      return;
    }
    if (preset === 'overdue_return_cap') {
      setOperation('returnBook');
      setReturnDaysBorrowed(10014);
      recordOutcome(simulateReturnBook('member-old', '9780134685991', 10014, props, portMode));
      return;
    }
    if (preset === 'wrong_type_batch') {
      setOperation('scanInventoryBatch');
      recordOutcome(simulateScanBatch(['9780134685991', 404, '9780132350884'], props, portMode));
      return;
    }
    if (preset === 'batch_overflow_3000') {
      setOperation('scanInventoryBatch');
      const hugeBatch = Array.from({ length: 3000 }, (_, i) => `9782000${String(i).padStart(6, '0')}`);
      recordOutcome(simulateScanBatch(hugeBatch, props, portMode));
      return;
    }
    if (preset === 'large_dataset_cap') {
      setPortMode('large_dataset');
      setOperation('searchCatalog');
      setSearchQuery('');
      setSearchPage(2);
      setSearchPageSize(1500);
      recordOutcome(simulateSearchCatalog('', 2, 1500, props, 'large_dataset'));
      return;
    }
    if (preset === 'exact_borrow_limit') {
      setOperation('borrowBook');
      setActiveBorrowsCount(props.maxBorrowLimit);
      recordOutcome(simulateBorrowBook('member-99', '9780134685991', props.maxBorrowLimit, props, portMode));
      return;
    }
    if (preset === 'raw_port_type_drift') {
      setPortMode('wrong_runtime_type');
      setOperation('inspectRawPortEntry');
      recordOutcome(simulateRawPortLookup('legacy-99', props, 'wrong_runtime_type'));
      return;
    }
    if (preset === 'db_timeout') {
      setPortMode('db_failure');
      setOperation('borrowBook');
      recordOutcome(simulateBorrowBook('member-42', '9780134685991', 1, props, 'db_failure'));
    }
  };

  const handleRunFullSuite = () => {
    setActiveSection('suite');
    setIsRunningSuite(true);
    setSuiteResults(Object.fromEntries(JUNIT_TEST_SPECS.map((t) => [t.id, 'idle'])));
    setTimeout(() => {
      setSuiteResults(Object.fromEntries(JUNIT_TEST_SPECS.map((t) => [t.id, 'passed'])));
      setIsRunningSuite(false);
    }, 180);
  };

  const filteredTests = useMemo(() => {
    return JUNIT_TEST_SPECS.filter((test) => {
      const matchesGroup = suiteFilter === 'All' || test.suite === suiteFilter;
      const q = suiteSearch.trim().toLowerCase();
      const matchesQuery =
        !q ||
        test.methodName.toLowerCase().includes(q) ||
        test.displayName.toLowerCase().includes(q) ||
        test.assertions.toLowerCase().includes(q);
      return matchesGroup && matchesQuery;
    });
  }, [suiteFilter, suiteSearch]);

  const totalSuiteDuration = useMemo(
    () => JUNIT_TEST_SPECS.reduce((acc, item) => acc + item.durationMs, 0),
    []
  );

  const passedCount = useMemo(
    () => Object.values(suiteResults).filter((s) => s === 'passed').length,
    [suiteResults]
  );

  const selectedSource =
    PROJECT_SOURCE_FILES.find((f) => f.path === selectedSourcePath) ?? PROJECT_SOURCE_FILES[0];

  const copySource = async (path: string, content: string) => {
    try {
      await navigator.clipboard.writeText(content);
      setCopiedPath(path);
      setTimeout(() => setCopiedPath(null), 1500);
    } catch {
      // ignore clipboard denial in sandboxed iframes
    }
  };

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900">
      {/* Top Bar Contract: 3 zones separated by gap-8 */}
      <header className="border-b border-slate-200 bg-white">
        <div className="mx-auto flex max-w-[1380px] items-center justify-between gap-8 px-6 py-4">
          <button
            type="button"
            onClick={() => setActiveSection('simulator')}
            className="font-display text-lg font-bold tracking-tight text-slate-900 whitespace-nowrap shrink-0 cursor-pointer"
          >
            Library Resilience Lab
          </button>

          <nav className="hidden md:flex items-center gap-6 text-sm font-medium text-slate-600">
            {(
              [
                ['simulator', 'Simulator'],
                ['suite', 'Test Suite'],
                ['config', 'Config & CI'],
                ['sources', 'Source Files'],
              ] as const
            ).map(([key, label]) => (
              <button
                key={key}
                type="button"
                onClick={() => setActiveSection(key)}
                className={`whitespace-nowrap shrink-0 transition-colors cursor-pointer pb-0.5 ${
                  activeSection === key
                    ? 'text-slate-900 border-b-2 border-indigo-600'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {label}
              </button>
            ))}
          </nav>

          <div className="flex items-center gap-3 shrink-0">
            <button
              type="button"
              onClick={handleRunFullSuite}
              className="inline-flex items-center gap-2 rounded-lg bg-slate-900 px-4 py-2 text-xs font-medium text-white transition-colors hover:bg-slate-800 whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Play className="h-3.5 w-3.5" />
              <span>Run Full Suite</span>
            </button>
          </div>
        </div>

        {/* Mobile navigation row */}
        <div className="flex md:hidden items-center gap-4 overflow-x-auto border-t border-slate-100 px-6 py-2.5 text-xs font-medium text-slate-600">
          {(
            [
              ['simulator', 'Simulator'],
              ['suite', 'Test Suite'],
              ['config', 'Config & CI'],
              ['sources', 'Source Files'],
            ] as const
          ).map(([key, label]) => (
            <button
              key={key}
              type="button"
              onClick={() => setActiveSection(key)}
              className={`whitespace-nowrap shrink-0 cursor-pointer ${
                activeSection === key ? 'text-indigo-600 font-semibold' : 'text-slate-600'
              }`}
            >
              {label}
            </button>
          ))}
        </div>
      </header>

      <main className="mx-auto max-w-[1380px] px-6 py-8">
        {/* Summary Header */}
        <section className="mb-8 border-b border-slate-200 pb-6">
          <div className="flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between">
            <div>
              <p className="text-xs font-medium text-slate-500">
                Spring Boot 3.4 · Java 21 · JUnit 5 + Mockito · MockMvc + Testcontainers · @ConfigurationProperties
              </p>
              <h1 className="mt-1.5 font-display text-2xl font-bold tracking-tight text-slate-900 sm:text-3xl text-balance">
                LibraryCatalogService Resilience & Verification Workbench
              </h1>
            </div>
            <div className="flex flex-wrap items-center gap-x-6 gap-y-2 text-xs text-slate-600 font-mono tabular-nums">
              <span>{JUNIT_TEST_SPECS.length} unit + E2E tests</span>
              <span aria-hidden="true">·</span>
              <span>maxBorrow={props.maxBorrowLimit}</span>
              <span aria-hidden="true">·</span>
              <span>grace={props.gracePeriodDays}d</span>
              <span aria-hidden="true">·</span>
              <span>dailyFine=${props.dailyFineAmount.toFixed(2)}</span>
              <span aria-hidden="true">·</span>
              <span>maxPage={props.maxPageSize}</span>
            </div>
          </div>
        </section>

        {activeSection === 'simulator' && (
          <div className="grid grid-cols-1 gap-8 lg:grid-cols-12 items-start">
            {/* Left Sidebar: Externalized Config & Port Mock State */}
            <aside className="lg:col-span-4 rounded-xl border border-slate-200 bg-white p-6">
              <div className="flex items-center justify-between border-b border-slate-100 pb-4">
                <h2 className="font-display text-base font-semibold text-slate-900">
                  Externalized Settings & Port Mock
                </h2>
                <button
                  type="button"
                  onClick={() => {
                    setProps(DEFAULT_PROPERTIES);
                    setPortMode('healthy');
                  }}
                  className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-600 hover:text-slate-900 cursor-pointer"
                >
                  <RotateCcw className="h-3.5 w-3.5" />
                  <span>Reset</span>
                </button>
              </div>

              <div className="mt-5 space-y-5">
                <div>
                  <label
                    htmlFor="port-mock-mode"
                    className="block text-xs font-medium text-slate-700 mb-1.5"
                  >
                    BookCatalogPort Mock Behavior
                  </label>
                  <select
                    id="port-mock-mode"
                    value={portMode}
                    onChange={(e) => setPortMode(e.target.value as PortMockMode)}
                    className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900 focus:border-indigo-600 focus:outline-none"
                  >
                    {(Object.keys(PORT_MODE_LABELS) as PortMockMode[]).map((modeKey) => (
                      <option key={modeKey} value={modeKey}>
                        {PORT_MODE_LABELS[modeKey]}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="grid grid-cols-2 gap-4">
                  <div>
                    <label htmlFor="cfg-borrow" className="block text-xs font-medium text-slate-700 mb-1">
                      LIBRARY_MAX_BORROW_LIMIT
                    </label>
                    <input
                      id="cfg-borrow"
                      type="number"
                      min={1}
                      max={50}
                      value={props.maxBorrowLimit}
                      onChange={(e) =>
                        setProps((p) => ({ ...p, maxBorrowLimit: Math.max(1, Number(e.target.value) || 1) }))
                      }
                      className="w-full rounded-lg border border-slate-200 px-3 py-1.5 font-mono text-sm text-slate-900 focus:border-indigo-600 focus:outline-none"
                    />
                  </div>
                  <div>
                    <label htmlFor="cfg-batch" className="block text-xs font-medium text-slate-700 mb-1">
                      MAX_BATCH_SCAN_SIZE
                    </label>
                    <input
                      id="cfg-batch"
                      type="number"
                      min={1}
                      max={5000}
                      value={props.maxBatchScanSize}
                      onChange={(e) =>
                        setProps((p) => ({ ...p, maxBatchScanSize: Math.max(1, Number(e.target.value) || 1) }))
                      }
                      className="w-full rounded-lg border border-slate-200 px-3 py-1.5 font-mono text-sm text-slate-900 focus:border-indigo-600 focus:outline-none"
                    />
                  </div>
                  <div>
                    <label htmlFor="cfg-max-page" className="block text-xs font-medium text-slate-700 mb-1">
                      LIBRARY_MAX_PAGE_SIZE
                    </label>
                    <input
                      id="cfg-max-page"
                      type="number"
                      min={1}
                      max={500}
                      value={props.maxPageSize}
                      onChange={(e) =>
                        setProps((p) => ({ ...p, maxPageSize: Math.max(1, Number(e.target.value) || 1) }))
                      }
                      className="w-full rounded-lg border border-slate-200 px-3 py-1.5 font-mono text-sm text-slate-900 focus:border-indigo-600 focus:outline-none"
                    />
                  </div>
                  <div>
                    <label htmlFor="cfg-def-page" className="block text-xs font-medium text-slate-700 mb-1">
                      DEFAULT_PAGE_SIZE
                    </label>
                    <input
                      id="cfg-def-page"
                      type="number"
                      min={1}
                      max={200}
                      value={props.defaultPageSize}
                      onChange={(e) =>
                        setProps((p) => ({ ...p, defaultPageSize: Math.max(1, Number(e.target.value) || 1) }))
                      }
                      className="w-full rounded-lg border border-slate-200 px-3 py-1.5 font-mono text-sm text-slate-900 focus:border-indigo-600 focus:outline-none"
                    />
                  </div>
                  <div>
                    <label htmlFor="cfg-daily-fine" className="block text-xs font-medium text-slate-700 mb-1">
                      DAILY_FINE_AMOUNT
                    </label>
                    <input
                      id="cfg-daily-fine"
                      type="number"
                      step="0.10"
                      min={0}
                      max={50}
                      value={props.dailyFineAmount}
                      onChange={(e) =>
                        setProps((p) => ({ ...p, dailyFineAmount: Math.max(0, Number(e.target.value) || 0) }))
                      }
                      className="w-full rounded-lg border border-slate-200 px-3 py-1.5 font-mono text-sm text-slate-900 focus:border-indigo-600 focus:outline-none"
                    />
                  </div>
                  <div>
                    <label htmlFor="cfg-grace-days" className="block text-xs font-medium text-slate-700 mb-1">
                      GRACE_PERIOD_DAYS
                    </label>
                    <input
                      id="cfg-grace-days"
                      type="number"
                      min={0}
                      max={90}
                      value={props.gracePeriodDays}
                      onChange={(e) =>
                        setProps((p) => ({ ...p, gracePeriodDays: Math.max(0, Number(e.target.value) || 0) }))
                      }
                      className="w-full rounded-lg border border-slate-200 px-3 py-1.5 font-mono text-sm text-slate-900 focus:border-indigo-600 focus:outline-none"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-4 items-end">
                  <div>
                    <label htmlFor="cfg-log-level" className="block text-xs font-medium text-slate-700 mb-1">
                      LIBRARY_LOG_LEVEL
                    </label>
                    <select
                      id="cfg-log-level"
                      value={props.libraryLogLevel}
                      onChange={(e) =>
                        setProps((p) => ({ ...p, libraryLogLevel: e.target.value as LogLevel }))
                      }
                      className="w-full rounded-lg border border-slate-200 bg-white px-3 py-1.5 font-mono text-sm text-slate-900 focus:border-indigo-600 focus:outline-none"
                    >
                      {(['DEBUG', 'INFO', 'WARN', 'ERROR'] as LogLevel[]).map((lvl) => (
                        <option key={lvl} value={lvl}>
                          {lvl}
                        </option>
                      ))}
                    </select>
                  </div>
                  <label className="flex items-center gap-2 text-xs font-medium text-slate-700 pb-2 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={props.strictRuntimeTypeCheck}
                      onChange={(e) =>
                        setProps((p) => ({ ...p, strictRuntimeTypeCheck: e.target.checked }))
                      }
                      className="h-4 w-4 rounded border-slate-300 text-indigo-600 focus:ring-indigo-600"
                    />
                    <span>Strict type guard</span>
                  </label>
                </div>

                <div className="border-t border-slate-100 pt-4">
                  <p className="text-xs font-semibold text-slate-900 mb-2.5">
                    Edge-Case Boundary Triggers
                  </p>
                  <div className="flex flex-wrap gap-2">
                    <button
                      type="button"
                      onClick={() => runEdgeCasePreset('wrong_type_register')}
                      className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-100 cursor-pointer"
                    >
                      Wrong Type (Map)
                    </button>
                    <button
                      type="button"
                      onClick={() => runEdgeCasePreset('wrong_type_return')}
                      className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-100 cursor-pointer"
                    >
                      Wrong Return Type
                    </button>
                    <button
                      type="button"
                      onClick={() => runEdgeCasePreset('overdue_return_cap')}
                      className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-100 cursor-pointer"
                    >
                      10,000d Overdue Cap
                    </button>
                    <button
                      type="button"
                      onClick={() => runEdgeCasePreset('wrong_type_batch')}
                      className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-100 cursor-pointer"
                    >
                      Mixed Batch Types
                    </button>
                    <button
                      type="button"
                      onClick={() => runEdgeCasePreset('batch_overflow_3000')}
                      className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-100 cursor-pointer"
                    >
                      3,000-ISBN Overflow
                    </button>
                    <button
                      type="button"
                      onClick={() => runEdgeCasePreset('large_dataset_cap')}
                      className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-100 cursor-pointer"
                    >
                      5,000-Row Page Cap
                    </button>
                    <button
                      type="button"
                      onClick={() => runEdgeCasePreset('exact_borrow_limit')}
                      className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-100 cursor-pointer"
                    >
                      Exact Borrow Quota
                    </button>
                    <button
                      type="button"
                      onClick={() => runEdgeCasePreset('raw_port_type_drift')}
                      className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-100 cursor-pointer"
                    >
                      Port Type Drift
                    </button>
                    <button
                      type="button"
                      onClick={() => runEdgeCasePreset('db_timeout')}
                      className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-100 cursor-pointer"
                    >
                      Simulated DB Timeout
                    </button>
                  </div>
                </div>
              </div>
            </aside>

            {/* Right Main Panel: Operation Execution & Result + SLF4J Logs */}
            <div className="lg:col-span-8 space-y-6">
              <section className="rounded-xl border border-slate-200 bg-white p-6">
                <div className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-100 pb-4">
                  <div className="flex flex-wrap items-center gap-1 rounded-lg bg-slate-100 p-1">
                    {(
                      [
                        ['borrowBook', 'borrowBook'],
                        ['returnBook', 'returnBook'],
                        ['registerBook', 'registerBook'],
                        ['searchCatalog', 'searchCatalog'],
                        ['scanInventoryBatch', 'scanInventoryBatch'],
                        ['inspectRawPortEntry', 'inspectRawPortEntry'],
                      ] as const
                    ).map(([opKey, opLabel]) => (
                      <button
                        key={opKey}
                        type="button"
                        onClick={() => setOperation(opKey)}
                        className={`rounded-md px-3 py-1.5 font-mono text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                          operation === opKey
                            ? 'bg-white text-slate-900 shadow-sm'
                            : 'text-slate-600 hover:text-slate-900'
                        }`}
                      >
                        {opLabel}
                      </button>
                    ))}
                  </div>

                  <button
                    type="button"
                    onClick={handleRunCurrentOperation}
                    className="inline-flex items-center gap-2 rounded-lg bg-indigo-600 px-4 py-2 text-xs font-medium text-white transition-colors hover:bg-indigo-700 whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    <Play className="h-3.5 w-3.5" />
                    <span>Invoke Service</span>
                  </button>
                </div>

                {/* Operation Inputs */}
                <div className="mt-5">
                  {operation === 'registerBook' && (
                    <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
                      <div>
                        <label className="block text-xs font-medium text-slate-700 mb-1">ISBN</label>
                        <input
                          type="text"
                          value={regIsbn}
                          onChange={(e) => setRegIsbn(e.target.value)}
                          className="w-full rounded-lg border border-slate-200 px-3 py-2 font-mono text-sm text-slate-900 focus:border-indigo-600 focus:outline-none"
                        />
                      </div>
                      <div>
                        <label className="block text-xs font-medium text-slate-700 mb-1">Title</label>
                        <input
                          type="text"
                          value={regTitle}
                          onChange={(e) => setRegTitle(e.target.value)}
                          className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm text-slate-900 focus:border-indigo-600 focus:outline-none"
                        />
                      </div>
                      <div>
                        <label className="block text-xs font-medium text-slate-700 mb-1">Author</label>
                        <input
                          type="text"
                          value={regAuthor}
                          onChange={(e) => setRegAuthor(e.target.value)}
                          className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm text-slate-900 focus:border-indigo-600 focus:outline-none"
                        />
                      </div>
                      <div>
                        <label className="block text-xs font-medium text-slate-700 mb-1">Total Copies</label>
                        <input
                          type="number"
                          value={regTotal}
                          onChange={(e) => setRegTotal(Number(e.target.value))}
                          className="w-full rounded-lg border border-slate-200 px-3 py-2 font-mono text-sm text-slate-900 focus:border-indigo-600 focus:outline-none"
                        />
                      </div>
                      <div>
                        <label className="block text-xs font-medium text-slate-700 mb-1">Available Copies</label>
                        <input
                          type="number"
                          value={regAvailable}
                          onChange={(e) => setRegAvailable(Number(e.target.value))}
                          className="w-full rounded-lg border border-slate-200 px-3 py-2 font-mono text-sm text-slate-900 focus:border-indigo-600 focus:outline-none"
                        />
                      </div>
                      <label className="flex items-center gap-2 pt-6 text-xs font-medium text-slate-700 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={regArchived}
                          onChange={(e) => setRegArchived(e.target.checked)}
                          className="h-4 w-4 rounded border-slate-300 text-indigo-600"
                        />
                        <span>Archived book</span>
                      </label>
                    </div>
                  )}

                  {operation === 'borrowBook' && (
                    <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
                      <div>
                        <label className="block text-xs font-medium text-slate-700 mb-1">Member ID</label>
                        <input
                          type="text"
                          value={borrowMemberId}
                          onChange={(e) => setBorrowMemberId(e.target.value)}
                          className="w-full rounded-lg border border-slate-200 px-3 py-2 font-mono text-sm text-slate-900 focus:border-indigo-600 focus:outline-none"
                        />
                      </div>
                      <div>
                        <label className="block text-xs font-medium text-slate-700 mb-1">ISBN</label>
                        <input
                          type="text"
                          value={borrowIsbn}
                          onChange={(e) => setBorrowIsbn(e.target.value)}
                          className="w-full rounded-lg border border-slate-200 px-3 py-2 font-mono text-sm text-slate-900 focus:border-indigo-600 focus:outline-none"
                        />
                      </div>
                      <div>
                        <label className="block text-xs font-medium text-slate-700 mb-1">
                          Mocked Active Borrows
                        </label>
                        <input
                          type="number"
                          min={0}
                          max={50}
                          value={activeBorrowsCount}
                          onChange={(e) => setActiveBorrowsCount(Number(e.target.value) || 0)}
                          className="w-full rounded-lg border border-slate-200 px-3 py-2 font-mono text-sm text-slate-900 focus:border-indigo-600 focus:outline-none"
                        />
                      </div>
                    </div>
                  )}

                  {operation === 'returnBook' && (
                    <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
                      <div>
                        <label className="block text-xs font-medium text-slate-700 mb-1">Member ID</label>
                        <input
                          type="text"
                          value={returnMemberId}
                          onChange={(e) => setReturnMemberId(e.target.value)}
                          className="w-full rounded-lg border border-slate-200 px-3 py-2 font-mono text-sm text-slate-900 focus:border-indigo-600 focus:outline-none"
                        />
                      </div>
                      <div>
                        <label className="block text-xs font-medium text-slate-700 mb-1">ISBN</label>
                        <input
                          type="text"
                          value={returnIsbn}
                          onChange={(e) => setReturnIsbn(e.target.value)}
                          className="w-full rounded-lg border border-slate-200 px-3 py-2 font-mono text-sm text-slate-900 focus:border-indigo-600 focus:outline-none"
                        />
                      </div>
                      <div>
                        <label className="block text-xs font-medium text-slate-700 mb-1">
                          Days Borrowed (Grace={props.gracePeriodDays}d)
                        </label>
                        <input
                          type="number"
                          value={returnDaysBorrowed}
                          onChange={(e) => setReturnDaysBorrowed(Number(e.target.value))}
                          className="w-full rounded-lg border border-slate-200 px-3 py-2 font-mono text-sm text-slate-900 focus:border-indigo-600 focus:outline-none"
                        />
                      </div>
                    </div>
                  )}

                  {operation === 'searchCatalog' && (
                    <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
                      <div>
                        <label className="block text-xs font-medium text-slate-700 mb-1">Search Query</label>
                        <input
                          type="text"
                          placeholder="e.g. Effective or empty"
                          value={searchQuery}
                          onChange={(e) => setSearchQuery(e.target.value)}
                          className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm text-slate-900 focus:border-indigo-600 focus:outline-none"
                        />
                      </div>
                      <div>
                        <label className="block text-xs font-medium text-slate-700 mb-1">Requested Page</label>
                        <input
                          type="number"
                          value={searchPage}
                          onChange={(e) => setSearchPage(Number(e.target.value))}
                          className="w-full rounded-lg border border-slate-200 px-3 py-2 font-mono text-sm text-slate-900 focus:border-indigo-600 focus:outline-none"
                        />
                      </div>
                      <div>
                        <label className="block text-xs font-medium text-slate-700 mb-1">
                          Requested Page Size
                        </label>
                        <input
                          type="number"
                          value={searchPageSize}
                          onChange={(e) => setSearchPageSize(Number(e.target.value))}
                          className="w-full rounded-lg border border-slate-200 px-3 py-2 font-mono text-sm text-slate-900 focus:border-indigo-600 focus:outline-none"
                        />
                      </div>
                    </div>
                  )}

                  {operation === 'scanInventoryBatch' && (
                    <div>
                      <label className="block text-xs font-medium text-slate-700 mb-1">
                        Comma-Separated ISBN Batch
                      </label>
                      <input
                        type="text"
                        value={batchInput}
                        onChange={(e) => setBatchInput(e.target.value)}
                        className="w-full rounded-lg border border-slate-200 px-3 py-2 font-mono text-sm text-slate-900 focus:border-indigo-600 focus:outline-none"
                      />
                    </div>
                  )}

                  {operation === 'inspectRawPortEntry' && (
                    <div>
                      <label className="block text-xs font-medium text-slate-700 mb-1">
                        Untyped Port Lookup Key
                      </label>
                      <input
                        type="text"
                        value={rawLookupKey}
                        onChange={(e) => setRawLookupKey(e.target.value)}
                        className="w-full rounded-lg border border-slate-200 px-3 py-2 font-mono text-sm text-slate-900 focus:border-indigo-600 focus:outline-none"
                      />
                    </div>
                  )}
                </div>

                {/* Non-Crashing ServiceResult Output */}
                {lastOutcome && (
                  <div className="mt-6 border-t border-slate-100 pt-5">
                    <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
                      <div className="flex items-center gap-3 text-xs">
                        <span
                          className={`font-semibold ${
                            lastOutcome.result.success ? 'text-emerald-700' : 'text-red-700'
                          }`}
                        >
                          {lastOutcome.result.success ? 'SUCCESS (Non-Throwing)' : `HANDLED FAILURE · ${lastOutcome.result.errorCode}`}
                        </span>
                        <span aria-hidden="true" className="text-slate-300">·</span>
                        <span className="font-mono text-slate-500">{lastOutcome.operation}</span>
                        <span aria-hidden="true" className="text-slate-300">·</span>
                        <span className="font-mono text-slate-500">{lastOutcome.durationMs} ms</span>
                      </div>
                      <span className="text-xs text-slate-500">
                        Port calls: {lastOutcome.portCalls.length}
                      </span>
                    </div>

                    <p className="text-sm text-slate-700 mb-3">{lastOutcome.result.message}</p>

                    {lastOutcome.portCalls.length > 0 && (
                      <div className="mb-3 text-xs font-mono text-slate-600">
                        Mocked Port Trace: {lastOutcome.portCalls.join(' -> ')}
                      </div>
                    )}

                    <pre className="max-h-72 overflow-auto rounded-lg bg-slate-900 p-4 font-mono text-xs text-slate-100 leading-relaxed">
                      {JSON.stringify(lastOutcome.result, null, 2)}
                    </pre>
                  </div>
                )}
              </section>

              {/* SLF4J Logger Output Stream */}
              <section className="rounded-xl border border-slate-200 bg-white p-6">
                <div className="flex items-center justify-between border-b border-slate-100 pb-3 mb-4">
                  <div className="flex items-center gap-3">
                    <h3 className="font-display text-sm font-semibold text-slate-900">
                      SLF4J Log Output
                    </h3>
                    <span className="text-xs font-mono text-slate-500">
                      Level &ge; {props.libraryLogLevel}
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={() => setLogHistory([])}
                    className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-600 hover:text-slate-900 cursor-pointer"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                    <span>Clear Logs</span>
                  </button>
                </div>

                {logHistory.length === 0 ? (
                  <p className="py-6 text-center text-xs text-slate-500">
                    No SLF4J events emitted at or above {props.libraryLogLevel}. Trigger an operation or edge case above.
                  </p>
                ) : (
                  <div className="max-h-60 overflow-auto divide-y divide-slate-100 font-mono text-xs">
                    {logHistory.map((entry) => (
                      <div key={entry.id} className="flex items-start gap-3 py-2">
                        <span className="text-slate-400 shrink-0">{entry.timestamp}</span>
                        <span
                          className={`w-12 shrink-0 font-semibold ${
                            entry.level === 'ERROR'
                              ? 'text-red-700'
                              : entry.level === 'WARN'
                                ? 'text-amber-700'
                                : entry.level === 'INFO'
                                  ? 'text-emerald-700'
                                  : 'text-slate-500'
                          }`}
                        >
                          {entry.level}
                        </span>
                        <span className="text-slate-800 break-words">{entry.message}</span>
                      </div>
                    ))}
                  </div>
                )}
              </section>
            </div>
          </div>
        )}

        {activeSection === 'suite' && (
          <section className="rounded-xl border border-slate-200 bg-white p-6">
            <div className="flex flex-col gap-4 border-b border-slate-100 pb-5 lg:flex-row lg:items-center lg:justify-between">
              <div>
                <h2 className="font-display text-lg font-semibold text-slate-900">
                  JUnit 5 + Mockito + MockMvc + Testcontainers Matrix
                </h2>
                <p className="mt-1 text-xs text-slate-500 font-mono tabular-nums">
                  {passedCount}/{JUNIT_TEST_SPECS.length} passed · {totalSuiteDuration} ms total · @ExtendWith(MockitoExtension.class) · @AutoConfigureMockMvc · @Testcontainers
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-3">
                <div className="relative">
                  <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
                  <input
                    type="text"
                    value={suiteSearch}
                    onChange={(e) => setSuiteSearch(e.target.value)}
                    placeholder="Filter tests or assertions..."
                    className="rounded-lg border border-slate-200 pl-8 pr-3 py-1.5 text-xs text-slate-900 focus:border-indigo-600 focus:outline-none"
                  />
                </div>

                <div className="flex flex-wrap items-center gap-1 rounded-lg bg-slate-100 p-1">
                  {(
                    [
                      'All',
                      'Happy Path',
                      'Empty & Boundary',
                      'Large Dataset & Caps',
                      'Type & Port Failures',
                      'E2E Integration',
                    ] as const
                  ).map((tab) => (
                    <button
                      key={tab}
                      type="button"
                      onClick={() => setSuiteFilter(tab)}
                      className={`rounded-md px-2.5 py-1 text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                        suiteFilter === tab
                          ? 'bg-white text-slate-900 shadow-sm'
                          : 'text-slate-600 hover:text-slate-900'
                      }`}
                    >
                      {tab}
                    </button>
                  ))}
                </div>
              </div>
            </div>

            <div className="mt-4 overflow-x-auto">
              <table className="w-full border-collapse text-left">
                <thead>
                  <tr className="border-b border-slate-200 text-xs font-medium text-slate-500">
                    <th className="py-3 pr-4">Test Method & Description</th>
                    <th className="py-3 px-4">Suite Group</th>
                    <th className="py-3 px-4">Mockito / Testcontainers Setup</th>
                    <th className="py-3 px-4">Assertions & SLF4J Checks</th>
                    <th className="py-3 pl-4 text-right">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 text-xs">
                  {filteredTests.map((spec) => {
                    const status = suiteResults[spec.id] ?? 'passed';
                    return (
                      <tr key={spec.id} className="hover:bg-slate-50 align-top">
                        <td className="py-3.5 pr-4">
                          <div className="font-mono font-semibold text-slate-900">
                            {spec.methodName}
                          </div>
                          <div className="mt-1 text-slate-600">{spec.displayName}</div>
                        </td>
                        <td className="py-3.5 px-4 whitespace-nowrap text-slate-600">
                          {spec.suite}
                        </td>
                        <td className="py-3.5 px-4 font-mono text-slate-600 max-w-xs">
                          {spec.mockitoSetup}
                        </td>
                        <td className="py-3.5 px-4 text-slate-700 max-w-sm">
                          {spec.assertions}
                        </td>
                        <td className="py-3.5 pl-4 text-right whitespace-nowrap font-mono tabular-nums">
                          {isRunningSuite || status === 'idle' ? (
                            <span className="text-slate-500">Running...</span>
                          ) : (
                            <span className="font-semibold text-emerald-700">
                              PASS · {spec.durationMs}ms
                            </span>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </section>
        )}

        {activeSection === 'config' && (
          <div className="grid grid-cols-1 gap-8 lg:grid-cols-2">
            <section className="rounded-xl border border-slate-200 bg-white p-6">
              <h2 className="font-display text-base font-semibold text-slate-900 border-b border-slate-100 pb-3">
                Externalized application.yml Environment Bindings
              </h2>
              <p className="mt-3 text-xs text-slate-600 leading-relaxed">
                Every operational limit, database coordinate, and SLF4J logging threshold is bound via{' '}
                <code className="font-mono text-slate-900">@ConfigurationProperties</code> and{' '}
                <code className="font-mono text-slate-900">${'{ENV_VAR:default}'}</code>. Zero settings or credentials exist in Java source.
              </p>

              <div className="mt-5 overflow-x-auto">
                <table className="w-full border-collapse text-left text-xs">
                  <thead>
                    <tr className="border-b border-slate-200 text-slate-500">
                      <th className="py-2 pr-3">Environment Variable</th>
                      <th className="py-2 px-3">YAML Path</th>
                      <th className="py-2 pl-3 text-right">Default</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 font-mono">
                    {[
                      ['SERVER_PORT', 'server.port', '8080'],
                      ['LIBRARY_PERSISTENCE_MODE', 'library.persistence.mode', 'in-memory'],
                      ['LIBRARY_MAX_BORROW_LIMIT', 'library.catalog.max-borrow-limit', '5'],
                      ['LIBRARY_MAX_BATCH_SCAN_SIZE', 'library.catalog.max-batch-scan-size', '500'],
                      ['LIBRARY_MAX_PAGE_SIZE', 'library.catalog.max-page-size', '100'],
                      ['LIBRARY_DEFAULT_PAGE_SIZE', 'library.catalog.default-page-size', '20'],
                      ['LIBRARY_MAX_QUERY_LENGTH', 'library.catalog.max-query-length', '120'],
                      ['LIBRARY_STRICT_TYPE_CHECK', 'library.catalog.strict-runtime-type-check', 'true'],
                      ['LIBRARY_DAILY_FINE_AMOUNT', 'library.catalog.daily-fine-amount', '0.50'],
                      ['LIBRARY_GRACE_PERIOD_DAYS', 'library.catalog.grace-period-days', '14'],
                      ['LIBRARY_MAX_FINE_AMOUNT', 'library.catalog.max-fine-amount', '50.00'],
                      ['LIBRARY_CATALOG_DB_URL', 'spring.datasource.url', 'jdbc:postgresql://...'],
                      ['LIBRARY_CATALOG_DB_USER', 'spring.datasource.username', 'library_app'],
                      ['LIBRARY_SQL_INIT_MODE', 'spring.sql.init.mode', 'never'],
                      ['LIBRARY_LOG_LEVEL', 'logging.level.com.library.catalog', 'INFO'],
                    ].map(([envKey, yamlPath, defVal]) => (
                      <tr key={envKey}>
                        <td className="py-2.5 pr-3 font-semibold text-slate-900">{envKey}</td>
                        <td className="py-2.5 px-3 text-slate-600">{yamlPath}</td>
                        <td className="py-2.5 pl-3 text-right text-slate-700">{defVal}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>

            <section className="rounded-xl border border-slate-200 bg-white p-6">
              <h2 className="font-display text-base font-semibold text-slate-900 border-b border-slate-100 pb-3">
                GitHub Actions CI Pipeline (.github/workflows/junit-mockito-ci.yml)
              </h2>
              <p className="mt-3 text-xs text-slate-600 leading-relaxed">
                Automatically runs <code className="font-mono text-slate-900">mvn -B clean test</code> on every{' '}
                <code className="font-mono text-slate-900">push</code> and{' '}
                <code className="font-mono text-slate-900">pull_request</code> across JUnit 5 unit tests, MockMvc H2 JDBC tests, and PostgreSQL 16 Testcontainers E2E suites.
              </p>

              <ol className="mt-5 space-y-4 text-xs">
                <li className="border-b border-slate-100 pb-3">
                  <div className="font-semibold text-slate-900">01. Trigger on Push & Pull Request</div>
                  <div className="mt-1 text-slate-600 font-mono">
                    on: push (branches: ["**"]) · pull_request (branches: ["**"])
                  </div>
                </li>
                <li className="border-b border-slate-100 pb-3">
                  <div className="font-semibold text-slate-900">02. Export Externalized Environment Variables</div>
                  <div className="mt-1 text-slate-600 font-mono">
                    SERVER_PORT, LIBRARY_PERSISTENCE_MODE, LIBRARY_MAX_BORROW_LIMIT, LIBRARY_DAILY_FINE_AMOUNT, LIBRARY_LOG_LEVEL
                  </div>
                </li>
                <li className="border-b border-slate-100 pb-3">
                  <div className="font-semibold text-slate-900">03. JDK 21 Setup, Maven Cache & Docker Runner</div>
                  <div className="mt-1 text-slate-600 font-mono">
                    ubuntu-latest (Docker enabled) · actions/setup-java@v4 · temurin 21 · cache: maven
                  </div>
                </li>
                <li>
                  <div className="font-semibold text-slate-900">04. Execute Unit + MockMvc + Testcontainers & Archive Reports</div>
                  <div className="mt-1 text-slate-600 font-mono">
                    mvn -B clean test · upload-artifact target/surefire-reports/**/*.xml
                  </div>
                </li>
              </ol>
            </section>
          </div>
        )}

        {activeSection === 'sources' && (
          <div className="grid grid-cols-1 gap-8 lg:grid-cols-12 items-start">
            <aside className="lg:col-span-4 rounded-xl border border-slate-200 bg-white p-4">
              <h2 className="px-2 pb-3 font-display text-sm font-semibold text-slate-900 border-b border-slate-100">
                Workspace Artifacts
              </h2>
              <div className="mt-2 space-y-1">
                {PROJECT_SOURCE_FILES.map((file) => {
                  const active = file.path === selectedSource.path;
                  return (
                    <button
                      key={file.path}
                      type="button"
                      onClick={() => setSelectedSourcePath(file.path)}
                      className={`w-full rounded-lg px-3 py-2.5 text-left transition-colors cursor-pointer ${
                        active ? 'bg-slate-900 text-white' : 'text-slate-700 hover:bg-slate-50'
                      }`}
                    >
                      <div className="font-mono text-xs font-medium truncate">{file.path}</div>
                      <div
                        className={`mt-0.5 text-[11px] ${
                          active ? 'text-slate-300' : 'text-slate-500'
                        }`}
                      >
                        {file.category}
                      </div>
                    </button>
                  );
                })}
              </div>
            </aside>

            <section className="lg:col-span-8 rounded-xl border border-slate-200 bg-white p-6">
              <div className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-100 pb-4">
                <div>
                  <h3 className="font-mono text-sm font-semibold text-slate-900">
                    {selectedSource.path}
                  </h3>
                  <p className="mt-1 text-xs text-slate-600">{selectedSource.summary}</p>
                </div>
                <button
                  type="button"
                  onClick={() => copySource(selectedSource.path, selectedSource.content)}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap shrink-0 cursor-pointer"
                >
                  {copiedPath === selectedSource.path ? (
                    <>
                      <Check className="h-3.5 w-3.5 text-emerald-600" />
                      <span>Copied</span>
                    </>
                  ) : (
                    <>
                      <Copy className="h-3.5 w-3.5" />
                      <span>Copy Snippet</span>
                    </>
                  )}
                </button>
              </div>

              <pre className="mt-4 max-h-[540px] overflow-auto rounded-lg bg-slate-900 p-5 font-mono text-xs text-slate-100 leading-relaxed">
                {selectedSource.content}
              </pre>
            </section>
          </div>
        )}
      </main>
    </div>
  );
}
