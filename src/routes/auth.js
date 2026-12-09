import { Router } from "express";
import { hashPassword, verifyPassword, DUMMY_HASH_PROMISE, loginRateLimit } from "../security.js";

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function readCredentials(body) {
  const email = String(body.email ?? "").trim().toLowerCase();
  const password = String(body.password ?? "");
  return { email, password };
}

/** Nowe ID sesji po zalogowaniu – chroni przed "session fixation". */
function logIn(req, userId) {
  return new Promise((resolve, reject) => {
    req.session.regenerate((err) => {
      if (err) return reject(err);
      req.session.userId = userId;
      req.session.save((err2) => (err2 ? reject(err2) : resolve()));
    });
  });
}

export default function authRoutes({ repo }) {
  const router = Router();

  const guestOnly = (req, res, next) => (req.user ? res.redirect("/kantor") : next());

  router.get("/register", guestOnly, (req, res) => {
    res.render("register", { title: "Rejestracja", email: "", error: null });
  });

  router.post("/register", guestOnly, async (req, res) => {
    const { email, password } = readCredentials(req.body);
    const passwordRepeat = String(req.body.passwordRepeat ?? "");

    let error = null;
    if (!EMAIL_RE.test(email) || email.length > 254) error = "Podaj poprawny adres e-mail.";
    else if (password.length < 8) error = "Hasło musi mieć co najmniej 8 znaków.";
    else if (password.length > 200) error = "Hasło jest za długie.";
    else if (password !== passwordRepeat) error = "Hasła się nie zgadzają.";
    else if (repo.findUserByEmail(email)) error = "Konto z tym adresem już istnieje.";

    if (error) return res.status(400).render("register", { title: "Rejestracja", email, error });

    const userId = repo.createUser(email, await hashPassword(password));
    await logIn(req, userId);
    req.flash("success", "Konto założone. Zacznij od wpłaty środków.");
    res.redirect("/kantor");
  });

  router.get("/login", guestOnly, (req, res) => {
    res.render("login", { title: "Logowanie", email: "", error: null });
  });

  router.post("/login", guestOnly, loginRateLimit(), async (req, res) => {
    const { email, password } = readCredentials(req.body);
    const user = repo.findUserByEmail(email);
    const ok = await verifyPassword(password, user?.password_hash ?? (await DUMMY_HASH_PROMISE));

    if (!user || !ok) {
      return res
        .status(401)
        .render("login", { title: "Logowanie", email, error: "Nieprawidłowy e-mail lub hasło." });
    }
    await logIn(req, user.id);
    res.redirect("/kantor");
  });

  // Wylogowanie przez POST (z tokenem CSRF) – link GET dałoby się wywołać z obcej strony.
  router.post("/logout", (req, res, next) => {
    req.session.destroy((err) => {
      if (err) return next(err);
      res.clearCookie("kantor.sid");
      res.redirect("/");
    });
  });

  return router;
}
