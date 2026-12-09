import { Router } from "express";
import { CODES, isCurrency } from "../currencies.js";
import { parseAmount, convert, formatAmount } from "../money.js";
import { InsufficientFundsError } from "../db.js";

const requireLogin = (req, res, next) => (req.user ? next() : res.redirect("/login"));

export default function kantorRoutes({ repo, ratesService }) {
  const router = Router();
  router.use(["/kantor", "/wplata", "/wymiana", "/historia"], requireLogin);

  router.get("/kantor", (req, res) => {
    const { rates, effectiveDate } = ratesService.current();
    const balances = repo.getBalances(req.user.id);

    // Szacunkowa wartość wszystkich środków w PLN (po kursie kupna kantoru).
    let totalPln = 0;
    for (const code of CODES) {
      if (!balances[code]) continue;
      if (code === "PLN") totalPln += balances[code];
      else if (rates[code]) totalPln += convert(balances[code], code, "PLN", rates);
    }

    res.render("kantor", {
      title: "Twój kantor",
      balances,
      totalPln,
      rates,
      effectiveDate,
      history: repo.getHistory(req.user.id, 5),
    });
  });

  // ---------- Wpłata ----------

  const renderDeposit = (res, status, values, error) =>
    res.status(status).render("deposit", { title: "Wpłata", values, error });

  router.get("/wplata", (req, res) => {
    const currency = isCurrency(req.query.waluta) ? req.query.waluta : "PLN";
    renderDeposit(res, 200, { amount: "", currency }, null);
  });

  router.post("/wplata", (req, res) => {
    const values = { amount: String(req.body.amount ?? ""), currency: String(req.body.currency ?? "") };
    const amount = parseAmount(values.amount);

    if (!isCurrency(values.currency)) return renderDeposit(res, 400, values, "Wybierz walutę z listy.");
    if (amount === null) {
      return renderDeposit(res, 400, values, "Podaj kwotę większą od zera (max 1 000 000, do 2 miejsc po przecinku).");
    }

    repo.deposit(req.user.id, values.currency, amount);
    req.flash("success", `Wpłacono ${formatAmount(amount)} ${values.currency}.`);
    res.redirect("/kantor");
  });

  // ---------- Wymiana ----------

  const renderExchange = (req, res, status, values, error) => {
    const { rates, effectiveDate } = ratesService.current();
    res.status(status).render("exchange", {
      title: "Wymiana",
      values,
      error,
      rates,
      effectiveDate,
      ratesAvailable: ratesService.isAvailable(),
      balances: repo.getBalances(req.user.id),
    });
  };

  router.get("/wymiana", (req, res) => {
    const from = isCurrency(req.query.z) ? req.query.z : "PLN";
    const to = isCurrency(req.query.na) && req.query.na !== from ? req.query.na : from === "EUR" ? "PLN" : "EUR";
    renderExchange(req, res, 200, { amount: "", from, to }, null);
  });

  router.post("/wymiana", (req, res) => {
    const values = {
      amount: String(req.body.amount ?? ""),
      from: String(req.body.from ?? ""),
      to: String(req.body.to ?? ""),
    };
    const fail = (msg) => renderExchange(req, res, 400, values, msg);

    if (!ratesService.isAvailable()) return fail("Kursy walut są chwilowo niedostępne. Spróbuj później.");
    if (!isCurrency(values.from) || !isCurrency(values.to)) return fail("Wybierz waluty z listy.");
    if (values.from === values.to) return fail("Wybierz dwie różne waluty.");

    const fromAmount = parseAmount(values.amount);
    if (fromAmount === null) return fail("Podaj kwotę większą od zera (do 2 miejsc po przecinku).");

    const { rates, effectiveDate } = ratesService.current();
    const toAmount = convert(fromAmount, values.from, values.to, rates);
    if (toAmount <= 0) return fail("Kwota jest za mała, żeby ją wymienić.");

    try {
      repo.exchange(req.user.id, {
        from: values.from,
        to: values.to,
        fromAmount,
        toAmount,
        rateDate: effectiveDate,
      });
    } catch (err) {
      if (err instanceof InsufficientFundsError) return fail(`Masz za mało środków w ${values.from}.`);
      throw err;
    }

    req.flash(
      "success",
      `Wymieniono ${formatAmount(fromAmount)} ${values.from} na ${formatAmount(toAmount)} ${values.to}.`,
    );
    res.redirect("/kantor");
  });

  // ---------- Historia ----------

  router.get("/historia", (req, res) => {
    res.render("history", { title: "Historia", history: repo.getHistory(req.user.id, 200) });
  });

  return router;
}
