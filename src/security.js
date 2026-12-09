import crypto from "node:crypto";
import { promisify } from "node:util";
import session from "express-session";

const scrypt = promisify(crypto.scrypt);
const KEY_LEN = 64;

// ---------- Hasła (scrypt z wbudowanego modułu crypto, bez dodatkowych zależności) ----------

export async function hashPassword(password) {
  const salt = crypto.randomBytes(16);
  const key = await scrypt(password, salt, KEY_LEN);
  return `scrypt$${salt.toString("base64")}$${key.toString("base64")}`;
}

export async function verifyPassword(password, stored) {
  const [scheme, saltB64, keyB64] = String(stored).split("$");
  if (scheme !== "scrypt" || !saltB64 || !keyB64) return false;
  const expected = Buffer.from(keyB64, "base64");
  const actual = await scrypt(password, Buffer.from(saltB64, "base64"), expected.length);
  return crypto.timingSafeEqual(expected, actual);
}

// Hash do porównania, gdy użytkownik nie istnieje – żeby czas odpowiedzi nie zdradzał,
// czy dany e-mail jest zarejestrowany.
export const DUMMY_HASH_PROMISE = hashPassword(crypto.randomBytes(16).toString("hex"));

// ---------- CSRF (synchronizer token trzymany w sesji) ----------

export function csrf(req, res, next) {
  if (!req.session.csrfToken) {
    req.session.csrfToken = crypto.randomBytes(24).toString("base64url");
  }
  res.locals.csrfToken = req.session.csrfToken;

  if (req.method === "POST") {
    const sent = Buffer.from(String(req.body?._csrf ?? ""));
    const expected = Buffer.from(req.session.csrfToken);
    if (sent.length !== expected.length || !crypto.timingSafeEqual(sent, expected)) {
      const err = new Error("Sesja wygasła lub formularz jest nieprawidłowy. Odśwież stronę i spróbuj ponownie.");
      err.status = 403;
      return next(err);
    }
  }
  next();
}

// ---------- Prosty limit prób logowania (w pamięci, per IP) ----------

export function loginRateLimit({ max = 10, windowMs = 15 * 60 * 1000 } = {}) {
  const hits = new Map();
  return (req, res, next) => {
    if (req.method !== "POST") return next();
    const now = Date.now();
    const entry = hits.get(req.ip);
    if (!entry || entry.reset < now) {
      hits.set(req.ip, { count: 1, reset: now + windowMs });
    } else if (++entry.count > max) {
      const err = new Error("Za dużo prób logowania. Spróbuj ponownie za kilka minut.");
      err.status = 429;
      return next(err);
    }
    if (hits.size > 10_000) {
      for (const [ip, e] of hits) if (e.reset < now) hits.delete(ip);
    }
    next();
  };
}

// ---------- Magazyn sesji w SQLite (domyślny MemoryStore nie nadaje się na produkcję) ----------

export class SqliteSessionStore extends session.Store {
  constructor(db) {
    super();
    this.q = {
      get: db.prepare("SELECT data FROM sessions WHERE sid = ? AND expires > ?"),
      set: db.prepare(
        "INSERT INTO sessions (sid, data, expires) VALUES (?, ?, ?) " +
          "ON CONFLICT(sid) DO UPDATE SET data = excluded.data, expires = excluded.expires",
      ),
      touch: db.prepare("UPDATE sessions SET expires = ? WHERE sid = ?"),
      destroy: db.prepare("DELETE FROM sessions WHERE sid = ?"),
      prune: db.prepare("DELETE FROM sessions WHERE expires <= ?"),
    };
    this.pruneTimer = setInterval(() => this.q.prune.run(Date.now()), 60 * 60 * 1000);
    this.pruneTimer.unref();
  }

  #expires(sess) {
    return sess?.cookie?.expires ? new Date(sess.cookie.expires).getTime() : Date.now() + 86_400_000;
  }

  get(sid, cb) {
    try {
      const row = this.q.get.get(sid, Date.now());
      cb(null, row ? JSON.parse(row.data) : null);
    } catch (err) {
      cb(err);
    }
  }

  set(sid, sess, cb) {
    try {
      this.q.set.run(sid, JSON.stringify(sess), this.#expires(sess));
      cb?.(null);
    } catch (err) {
      cb?.(err);
    }
  }

  touch(sid, sess, cb) {
    try {
      this.q.touch.run(this.#expires(sess), sid);
      cb?.(null);
    } catch (err) {
      cb?.(err);
    }
  }

  destroy(sid, cb) {
    try {
      this.q.destroy.run(sid);
      cb?.(null);
    } catch (err) {
      cb?.(err);
    }
  }
}
