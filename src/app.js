import path from "node:path";
import crypto from "node:crypto";
import { fileURLToPath } from "node:url";
import express from "express";
import session from "express-session";
import helmet from "helmet";
import { CURRENCIES, CODES } from "./currencies.js";
import { formatAmount, formatRate, formatDateTime } from "./money.js";
import { csrf, SqliteSessionStore } from "./security.js";
import authRoutes from "./routes/auth.js";
import kantorRoutes from "./routes/kantor.js";

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");

/**
 * Buduje aplikację Express. Zależności (baza, kursy) wstrzykujemy z zewnątrz,
 * żeby dało się ją łatwo przetestować.
 */
export function createApp({ repo, ratesService, sessionSecret, secureCookies = false }) {
  const app = express();

  app.set("view engine", "ejs");
  app.set("views", path.join(ROOT, "views"));
  if (process.env.TRUST_PROXY) app.set("trust proxy", 1);

  app.use(helmet());
  app.use(express.static(path.join(ROOT, "public"), { maxAge: "1h" }));
  app.use(express.urlencoded({ extended: false, limit: "10kb" }));

  app.use(
    session({
      name: "kantor.sid",
      secret: sessionSecret || crypto.randomBytes(32).toString("hex"),
      store: new SqliteSessionStore(repo.raw),
      resave: false,
      saveUninitialized: false,
      cookie: {
        httpOnly: true,
        sameSite: "lax",
        secure: secureCookies,
        maxAge: 7 * 24 * 60 * 60 * 1000,
      },
    }),
  );

  // Zalogowany użytkownik, komunikaty "flash" i helpery dostępne w każdym widoku.
  app.use((req, res, next) => {
    req.user = req.session.userId ? repo.findUserById(req.session.userId) : null;
    if (req.session.userId && !req.user) delete req.session.userId;

    res.locals.currentUser = req.user;
    res.locals.flash = req.session.flash ?? null;
    delete req.session.flash;
    req.flash = (type, text) => {
      req.session.flash = { type, text };
    };

    Object.assign(res.locals, { CURRENCIES, CODES, formatAmount, formatRate, formatDateTime, path: req.path });
    next();
  });

  app.use(csrf);

  app.get("/", (req, res) => {
    if (req.user) return res.redirect("/kantor");
    const { rates, effectiveDate } = ratesService.current();
    res.render("home", { title: "Kantor", rates, effectiveDate });
  });

  app.use(authRoutes({ repo }));
  app.use(kantorRoutes({ repo, ratesService }));

  app.use((req, res) => {
    res.status(404).render("error", { title: "Nie znaleziono", status: 404, message: "Tej strony nie ma." });
  });

  // eslint-disable-next-line no-unused-vars
  app.use((err, req, res, next) => {
    const status = err.status ?? 500;
    if (status >= 500) console.error(err);
    res.status(status).render("error", {
      title: "Błąd",
      status,
      message: status >= 500 ? "Coś poszło nie tak po naszej stronie." : err.message,
    });
  });

  return app;
}
