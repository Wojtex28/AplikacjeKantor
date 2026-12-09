// Wszystkie kwoty trzymamy jako liczby całkowite w jednostkach podstawowych (grosze, centy...),
// a kursy jako liczby całkowite w dziesięciotysięcznych (NBP podaje 4 miejsca po przecinku).
// Dzięki temu żadna operacja na pieniądzach nie przechodzi przez floaty.
import { BASE } from "./currencies.js";

const RATE_SCALE = 10_000n;

/** Maksymalna kwota jednej operacji: 1 000 000,00 */
export const MAX_AMOUNT_MINOR = 100_000_000;

/**
 * Zamienia tekst wpisany przez użytkownika ("1 234,5" / "1234.50") na grosze.
 * Zwraca null, jeśli kwota jest niepoprawna, ujemna, zerowa lub ma więcej niż 2 miejsca po przecinku.
 */
export function parseAmount(input) {
  if (typeof input !== "string") return null;
  const normalized = input.trim().replace(/[\s ]/g, "").replace(",", ".");
  const match = /^(\d{1,7})(?:\.(\d{1,2}))?$/.exec(normalized);
  if (!match) return null;
  const minor = Number(match[1]) * 100 + Number((match[2] ?? "").padEnd(2, "0"));
  if (minor <= 0 || minor > MAX_AMOUNT_MINOR) return null;
  return minor;
}

/** Kurs z API (np. 4.2513) → liczba całkowita w dziesięciotysięcznych (42513). */
export function rateToUnits(rate) {
  if (typeof rate !== "number" || !Number.isFinite(rate) || rate <= 0) {
    throw new Error(`Niepoprawny kurs: ${rate}`);
  }
  return Math.round(rate * Number(RATE_SCALE));
}

/**
 * Przelicza kwotę między walutami po kursach kupna/sprzedaży kantoru.
 * - waluta obca → PLN: kantor kupuje walutę po kursie `bid`
 * - PLN → waluta obca: kantor sprzedaje walutę po kursie `ask`
 * - waluta obca → waluta obca: przez PLN (najpierw bid, potem ask)
 * Wynik zaokrąglamy w dół do pełnego grosza/centa – tak jak robi każdy kantor.
 *
 * @param {number} amountMinor kwota w jednostkach podstawowych waluty `from`
 * @param {Record<string, {bid:number, ask:number}>} rates kursy w dziesięciotysięcznych
 */
export function convert(amountMinor, from, to, rates) {
  if (from === to) throw new Error("Waluty muszą się różnić");
  let pln = BigInt(amountMinor);
  if (from !== BASE) {
    const r = rates[from];
    if (!r) throw new Error(`Brak kursu dla ${from}`);
    pln = (pln * BigInt(r.bid)) / RATE_SCALE;
  }
  if (to === BASE) return Number(pln);
  const r = rates[to];
  if (!r) throw new Error(`Brak kursu dla ${to}`);
  return Number((pln * RATE_SCALE) / BigInt(r.ask));
}

const formatters = new Map();

/** 123456 → "1 234,56" (polski format, bez symbolu waluty). */
export function formatAmount(minor) {
  if (!formatters.has("amount")) {
    formatters.set(
      "amount",
      new Intl.NumberFormat("pl-PL", { minimumFractionDigits: 2, maximumFractionDigits: 2 }),
    );
  }
  return formatters.get("amount").format(minor / 100);
}

/** 42513 → "4,2513" */
export function formatRate(units) {
  if (!formatters.has("rate")) {
    formatters.set(
      "rate",
      new Intl.NumberFormat("pl-PL", { minimumFractionDigits: 4, maximumFractionDigits: 4 }),
    );
  }
  return formatters.get("rate").format(units / Number(RATE_SCALE));
}

/** "2026-12-09 09:21:00" (UTC z SQLite) → "9.12.2026, 10:21" (czas polski) */
export function formatDateTime(sqliteUtc) {
  if (!formatters.has("date")) {
    formatters.set(
      "date",
      new Intl.DateTimeFormat("pl-PL", { timeZone: "Europe/Warsaw", dateStyle: "short", timeStyle: "short" }),
    );
  }
  return formatters.get("date").format(new Date(`${sqliteUtc.replace(" ", "T")}Z`));
}
