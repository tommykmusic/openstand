// An in-memory IndexedDB for tests, as strict as browsers (stricter in places), so code that works
// with it works in Chromium too:
// - requests complete later, one per turn of the event loop, in the order they were made;
// - a transaction is active only while the code that made it runs and inside its requests'
//   callbacks: a request made after an await throws TransactionInactiveError (browsers still
//   allow one from a promise callback queued by a request's callback; this does not);
// - it commits by itself once nothing is pending, all or nothing; a failed request, an exception
//   in a callback, abort() or writing more than the quota has room for aborts it instead;
// - the quota is checked as Chromium checks it when a transaction commits: what the transaction
//   put must fit in the room left before it, whatever it deleted, and one that put nothing always
//   commits;
// - transactions run one at a time, in the order they were made;
// - opening a newer version asks the open connections to close (versionchange).
//
// Controls for tests: quota (bytes, for every database together; blobs count by their size),
// failOpen ("error" or "throw"), failNext(operation), closeAll(name) (the browser closing
// connections, as when site data is cleared), and records(name, store), bytes(name), usage(),
// opens, transactions and exceptions to look inside.

const later = (callback) => setImmediate(callback);
const failure = (name, message = name) => new DOMException(message, name);
const compareKeys = (x, y) => (x < y ? -1 : x > y ? 1 : 0);

// The bytes a stored value takes against the quota.
function sizeOf(value) {
  if (value instanceof Blob) return value.size;
  if (typeof value === "string") return value.length;
  if (Array.isArray(value)) return value.reduce((sum, item) => sum + sizeOf(item), 0);
  if (value && typeof value === "object") {
    return Object.entries(value).reduce((sum, [key, item]) => sum + key.length + sizeOf(item), 0);
  }
  return 8;
}

function errorEvent(target) {
  return {
    type: "error",
    target,
    defaultPrevented: false,
    propagationStopped: false,
    preventDefault() {
      this.defaultPrevented = true;
    },
    stopPropagation() {
      this.propagationStopped = true;
    },
  };
}

class FakeRequest {
  constructor(source, transaction, operation, run) {
    this.source = source;
    this.transaction = transaction;
    this.operation = operation;
    this.run = run;
    this.readyState = "pending";
    this.result = undefined;
    this.error = null;
    this.onsuccess = null;
    this.onerror = null;
  }
}

class FakeObjectStore {
  constructor(transaction, name) {
    this.transaction = transaction;
    this.name = name;
    this.keyPath = transaction.db.data.stores.get(name).keyPath;
  }

  request(operation, run, { write = false } = {}) {
    const tx = this.transaction;
    if (tx.state !== "active") throw failure("TransactionInactiveError");
    if (write && tx.mode === "readonly") throw failure("ReadOnlyError");
    const request = new FakeRequest(this, tx, operation, run);
    tx.pending.push(request);
    return request;
  }

  get(key) {
    return this.request("get", (rows) => structuredClone(rows.get(key)));
  }

  getAll() {
    return this.request("getAll", (rows) =>
      [...rows.keys()].sort(compareKeys).map((key) => structuredClone(rows.get(key))),
    );
  }

  count() {
    return this.request("count", (rows) => rows.size);
  }

  put(value) {
    const key = value?.[this.keyPath];
    if (typeof key !== "string" && typeof key !== "number") throw failure("DataError");
    // Values are copied when put, as a structured clone.
    const copy = structuredClone(value);
    const run = (rows) => {
      rows.set(key, copy);
      this.transaction.written += sizeOf(copy);
      return key;
    };
    return this.request("put", run, { write: true });
  }

  delete(key) {
    const run = (rows) => {
      rows.delete(key);
    };
    return this.request("delete", run, { write: true });
  }

  clear() {
    const run = (rows) => {
      rows.clear();
    };
    return this.request("clear", run, { write: true });
  }
}

class FakeTransaction {
  constructor(db, names, mode) {
    this.db = db;
    this.names = names;
    this.mode = mode;
    this.state = "active"; // active, inactive (waiting or running), finished
    this.pending = [];
    this.working = null; // the stores' rows while it runs, committed at the end
    this.written = 0; // bytes put, checked against the quota at the end
    this.error = null;
    this.oncomplete = null;
    this.onerror = null;
    this.onabort = null;
    const data = db.data;
    data.queue.push(this);
    // The code that made it can use it until it returns to the event loop.
    later(() => {
      if (this.state === "active") this.state = "inactive";
      data.pump();
    });
  }

  objectStore(name) {
    if (this.state === "finished") throw failure("InvalidStateError");
    if (!this.names.includes(name)) throw failure("NotFoundError");
    return new FakeObjectStore(this, name);
  }

  abort() {
    if (this.state === "finished") throw failure("InvalidStateError");
    this.finish(null);
  }

  start() {
    const stores = this.db.data.stores;
    this.working = new Map(this.names.map((name) => [name, new Map(stores.get(name).rows)]));
    later(() => this.step());
  }

  step() {
    if (this.state === "finished") return;
    const request = this.pending.shift();
    if (!request) {
      this.commit();
      return;
    }
    request.readyState = "done";
    const planned = this.db.factory.takeFailure(request.operation);
    try {
      if (planned) throw planned;
      request.result = request.run(this.working.get(request.source.name));
    } catch (error) {
      request.error = error;
    }
    this.state = "active";
    if (request.error) {
      const event = errorEvent(request);
      this.dispatch(request.onerror, request, event);
      if (!event.propagationStopped) this.dispatch(this.onerror, this, event);
      if (!event.defaultPrevented) this.finish(request.error);
    } else {
      this.dispatch(request.onsuccess, request, { type: "success", target: request });
    }
    if (this.state === "active") this.state = "inactive";
    if (this.state !== "finished") later(() => this.step());
  }

  // An exception thrown by a callback aborts the transaction, as in a browser.
  dispatch(handler, target, event) {
    if (typeof handler !== "function" || this.state === "finished") return;
    try {
      handler.call(target, event);
    } catch (error) {
      this.db.factory.exceptions.push(error);
      this.finish(failure("AbortError"));
    }
  }

  commit() {
    const data = this.db.data;
    if (this.mode === "readwrite") {
      const { quota } = this.db.factory;
      if (this.written > 0 && this.written > quota - this.db.factory.usage()) {
        this.finish(failure("QuotaExceededError"));
        return;
      }
      for (const [name, rows] of this.working) data.stores.get(name).rows = rows;
    }
    this.state = "finished";
    this.oncomplete?.({ type: "complete", target: this });
    data.done(this);
  }

  // Aborts: nothing it did is kept, and its pending requests fail with AbortError.
  finish(error) {
    if (this.state === "finished") return;
    this.state = "finished";
    this.error = error;
    this.working = null;
    const pending = this.pending.splice(0);
    later(() => {
      for (const request of pending) {
        request.readyState = "done";
        request.error = failure("AbortError");
        request.onerror?.(errorEvent(request));
      }
      this.onabort?.({ type: "abort", target: this });
      this.db.data.done(this);
    });
  }
}

class FakeDatabase {
  constructor(data, factory) {
    this.data = data;
    this.factory = factory;
    this.name = data.name;
    this.closed = false;
    this.upgrading = false;
    this.onversionchange = null;
    this.onclose = null;
    data.connections.add(this);
  }

  get version() {
    return this.data.version;
  }

  get objectStoreNames() {
    const names = [...this.data.stores.keys()].sort();
    return Object.assign(names, { contains: (name) => names.includes(name) });
  }

  createObjectStore(name, { keyPath } = {}) {
    if (!this.upgrading) throw failure("InvalidStateError");
    if (this.data.stores.has(name)) throw failure("ConstraintError");
    this.data.stores.set(name, { keyPath, rows: new Map() });
  }

  transaction(names, mode = "readonly") {
    if (this.closed) throw failure("InvalidStateError");
    if (mode !== "readonly" && mode !== "readwrite") throw new TypeError(`Bad mode ${mode}`);
    const list = [].concat(names);
    if (!list.length) throw failure("InvalidAccessError");
    for (const name of list) {
      if (!this.data.stores.has(name)) throw failure("NotFoundError");
    }
    this.factory.transactions += 1;
    return new FakeTransaction(this, list, mode);
  }

  close() {
    this.closed = true;
    this.data.connections.delete(this);
    this.data.closed();
  }
}

class DatabaseData {
  constructor(name, factory) {
    this.name = name;
    this.factory = factory;
    this.version = 0;
    this.stores = new Map();
    this.connections = new Set();
    this.queue = []; // transactions waiting to run
    this.running = null;
    this.waiting = []; // upgrades waiting for connections to close
  }

  // Runs the next transaction once the one before it is done.
  pump() {
    while (!this.running && this.queue.length) {
      const next = this.queue[0];
      if (next.state === "active") return; // still being set up; it calls pump when it is not
      this.queue.shift();
      if (next.state === "finished") continue;
      this.running = next;
      next.start();
    }
  }

  done(transaction) {
    this.queue = this.queue.filter((item) => item !== transaction);
    if (this.running === transaction) this.running = null;
    later(() => this.pump());
  }

  closed() {
    if (this.connections.size || !this.waiting.length) return;
    for (const upgrade of this.waiting.splice(0)) later(upgrade);
  }

  bytes() {
    let total = 0;
    for (const store of this.stores.values()) {
      for (const value of store.rows.values()) total += sizeOf(value);
    }
    return total;
  }
}

class FakeOpenRequest {
  constructor() {
    this.readyState = "pending";
    this.result = undefined;
    this.error = null;
    this.onsuccess = null;
    this.onerror = null;
    this.onupgradeneeded = null;
    this.onblocked = null;
  }
}

export function createFakeIndexedDB({ quota = Infinity } = {}) {
  const databases = new Map();
  const failures = [];

  const fail = (request, error) => {
    request.readyState = "done";
    request.error = error;
    request.onerror?.(errorEvent(request));
  };

  function upgrade(request, data, version, isNew) {
    const db = new FakeDatabase(data, factory);
    const oldVersion = data.version;
    const before = new Set(data.stores.keys());
    data.version = version;
    db.upgrading = true;
    request.readyState = "done";
    request.result = db;
    try {
      const event = { type: "upgradeneeded", oldVersion, newVersion: version, target: request };
      request.onupgradeneeded?.(event);
    } catch (error) {
      factory.exceptions.push(error);
      for (const name of data.stores.keys()) if (!before.has(name)) data.stores.delete(name);
      data.version = oldVersion;
      db.close();
      request.result = undefined;
      fail(request, failure("AbortError"));
      return;
    }
    db.upgrading = false;
    if (isNew) databases.set(data.name, data);
    request.onsuccess?.({ type: "success", target: request });
  }

  function open(request, name, version) {
    if (factory.failOpen === "error") {
      fail(request, failure("UnknownError", "The database could not be opened"));
      return;
    }
    const isNew = !databases.has(name);
    const data = databases.get(name) ?? new DatabaseData(name, factory);
    const wanted = version ?? Math.max(1, data.version);
    if (wanted < data.version) {
      fail(request, failure("VersionError"));
      return;
    }
    if (wanted === data.version) {
      request.readyState = "done";
      request.result = new FakeDatabase(data, factory);
      request.onsuccess?.({ type: "success", target: request });
      return;
    }
    const versions = { oldVersion: data.version, newVersion: wanted };
    for (const db of [...data.connections]) {
      db.onversionchange?.({ type: "versionchange", ...versions, target: db });
    }
    if (data.connections.size) {
      request.onblocked?.({ type: "blocked", ...versions, target: request });
      data.waiting.push(() => upgrade(request, data, wanted, isNew));
      return;
    }
    upgrade(request, data, wanted, isNew);
  }

  const factory = {
    quota,
    failOpen: null,
    opens: 0,
    transactions: 0, // started, on every database
    exceptions: [], // thrown by callbacks; each one aborted its transaction
    open(name, version) {
      factory.opens += 1;
      if (factory.failOpen === "throw") {
        throw failure("InvalidStateError", "IndexedDB is not allowed here");
      }
      if (version !== undefined && (!Number.isInteger(version) || version < 1)) {
        throw new TypeError(`Bad version ${version}`);
      }
      const request = new FakeOpenRequest();
      later(() => open(request, name, version));
      return request;
    },
    // The next request of this operation ("put", "get", "getAll", "delete", "clear", "count")
    // fails with a DOMException of this name.
    failNext(operation, name = "UnknownError") {
      failures.push({ operation, name });
    },
    takeFailure(operation) {
      const index = failures.findIndex((item) => item.operation === operation);
      if (index < 0) return null;
      return failure(failures.splice(index, 1)[0].name);
    },
    // The browser closes every connection, as when the user clears site data.
    closeAll(name) {
      const data = databases.get(name);
      for (const db of [...(data?.connections ?? [])]) {
        db.close();
        db.onclose?.({ type: "close", target: db });
      }
    },
    records(name, store) {
      const rows = databases.get(name)?.stores.get(store)?.rows;
      if (!rows) return [];
      return [...rows.keys()].sort(compareKeys).map((key) => structuredClone(rows.get(key)));
    },
    bytes(name) {
      return databases.get(name)?.bytes() ?? 0;
    },
    // What every database keeps, as the quota counts it.
    usage() {
      return [...databases.values()].reduce((sum, data) => sum + data.bytes(), 0);
    },
  };
  return factory;
}
