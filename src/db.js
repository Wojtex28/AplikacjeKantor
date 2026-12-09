import fs from "node:fs";
import path from "node:path";
import Database from "better-sqlite3";
import { CODES } from "./currencies.js";

const SCHEMA = `
CREATE TABLE IF NOT EXISTS users (
  id            INTEGER PRIMARY KEY,
  email         TEXT NOT NULL UNIQUE COLLATE NOCASE,
  password_hash TEXT NOT NULL,
  created_at    TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS balances (
  user_id  INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  currency TEXT    NOT NULL,
  amount   INTEGER NOT NULL DEFAULT 0 CHECK (amount >= 0),
  PRIMARY KEY (user_id, currency)
);

CREATE TABLE IF NOT EXISTS transactions (
  id           INTEGER PRIMARY KEY,
  user_id      INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  type         TEXT    NOT NULL CHECK (type IN ('deposit', 'exchange')),
  from_currency TEXT,
  from_amount   INTEGER,
  to_currency   TEXT    NOT NULL,
  to_amount     INTEGER NOT NULL,
  rate_date     TEXT,
  created_at    TEXT    NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_transactions_user ON transactions(user_id, id DESC);

CREATE TABLE IF NOT EXISTS rates (
  currency       TEXT PRIMARY KEY,
  bid            INTEGER NOT NULL,
  ask            INTEGER NOT NULL,
  effective_date TEXT NOT NULL,
  fetched_at     TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS sessions (
  sid     TEXT PRIMARY KEY,
  data    TEXT NOT NULL,
  expires INTEGER NOT NULL
);
`;

export function openDatabase(file = process.env.DB_FILE ?? "data/kantor.db") {
  if (file !== ":memory:") fs.mkdirSync(path.dirname(file), { recursive: true });
  const db = new Database(file);
  db.pragma("journal_mode = WAL");
  db.pragma("foreign_keys = ON");
  db.exec(SCHEMA);
  return createRepository(db);
}

class InsufficientFundsError extends Error {}
export { InsufficientFundsError };

function createRepository(db) {
  const q = {
    insertUser: db.prepare("INSERT INTO users (email, password_hash) VALUES (?, ?)"),
    userByEmail: db.prepare("SELECT * FROM users WHERE email = ?"),
    userById: db.prepare("SELECT id, email, created_at FROM users WHERE id = ?"),
    insertBalance: db.prepare("INSERT INTO balances (user_id, currency, amount) VALUES (?, ?, 0)"),
    balances: db.prepare("SELECT currency, amount FROM balances WHERE user_id = ?"),
    balance: db.prepare("SELECT amount FROM balances WHERE user_id = ? AND currency = ?"),
    addBalance: db.prepare(
      "UPDATE balances SET amount = amount + @delta WHERE user_id = @userId AND currency = @currency",
    ),
    insertTx: db.prepare(`
      INSERT INTO transactions (user_id, type, from_currency, from_amount, to_currency, to_amount, rate_date)
      VALUES (@userId, @type, @fromCurrency, @fromAmount, @toCurrency, @toAmount, @rateDate)`),
    history: db.prepare(
      "SELECT * FROM transactions WHERE user_id = ? ORDER BY id DESC LIMIT ?",
    ),
    upsertRate: db.prepare(`
      INSERT INTO rates (currency, bid, ask, effective_date, fetched_at)
      VALUES (@currency, @bid, @ask, @effectiveDate, datetime('now'))
      ON CONFLICT(currency) DO UPDATE SET
        bid = excluded.bid, ask = excluded.ask,
        effective_date = excluded.effective_date, fetched_at = excluded.fetched_at`),
    rates: db.prepare("SELECT * FROM rates"),
  };

  const createUser = db.transaction((email, passwordHash) => {
    const { lastInsertRowid } = q.insertUser.run(email, passwordHash);
    const userId = Number(lastInsertRowid);
    for (const code of CODES) q.insertBalance.run(userId, code);
    return userId;
  });

  const deposit = db.transaction((userId, currency, amount) => {
    q.addBalance.run({ userId, currency, delta: amount });
    q.insertTx.run({
      userId, type: "deposit", fromCurrency: null, fromAmount: null,
      toCurrency: currency, toAmount: amount, rateDate: null,
    });
  });

  const exchange = db.transaction((userId, { from, to, fromAmount, toAmount, rateDate }) => {
    const current = q.balance.get(userId, from)?.amount ?? 0;
    if (current < fromAmount) throw new InsufficientFundsError();
    q.addBalance.run({ userId, currency: from, delta: -fromAmount });
    q.addBalance.run({ userId, currency: to, delta: toAmount });
    q.insertTx.run({
      userId, type: "exchange", fromCurrency: from, fromAmount,
      toCurrency: to, toAmount, rateDate,
    });
  });

  const saveRates = db.transaction((effectiveDate, list) => {
    for (const r of list) q.upsertRate.run({ ...r, effectiveDate });
  });

  return {
    raw: db,
    createUser,
    findUserByEmail: (email) => q.userByEmail.get(email),
    findUserById: (id) => q.userById.get(id),
    getBalances(userId) {
      const out = Object.fromEntries(CODES.map((c) => [c, 0]));
      for (const row of q.balances.all(userId)) out[row.currency] = row.amount;
      return out;
    },
    getHistory: (userId, limit = 20) => q.history.all(userId, limit),
    deposit,
    exchange,
    saveRates,
    getRates: () => q.rates.all(),
    close: () => db.close(),
  };
}
