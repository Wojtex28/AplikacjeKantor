// Kursy kupna/sprzedaży z tabeli C Narodowego Banku Polskiego.
// API jest darmowe i nie wymaga klucza: https://api.nbp.pl/
// (stare api.ratesapi.io, z którego korzystała pierwsza wersja, dawno nie żyje).
import { FOREIGN } from "./currencies.js";
import { rateToUnits } from "./money.js";

export const NBP_TABLE_C_URL = "https://api.nbp.pl/api/exchangerates/tables/C/?format=json";

/** Parsuje odpowiedź NBP do postaci { effectiveDate, rates: [{currency, bid, ask}] }. */
export function parseNbpTableC(json) {
  const table = Array.isArray(json) ? json[0] : null;
  if (!table || !Array.isArray(table.rates) || !table.effectiveDate) {
    throw new Error("Nieoczekiwany format odpowiedzi NBP");
  }
  const rates = [];
  for (const code of FOREIGN) {
    const r = table.rates.find((x) => x.code === code);
    if (!r) throw new Error(`NBP nie zwrócił kursu ${code}`);
    const bid = rateToUnits(r.bid);
    const ask = rateToUnits(r.ask);
    if (bid > ask) throw new Error(`Kurs kupna ${code} wyższy od sprzedaży`);
    rates.push({ currency: code, bid, ask });
  }
  return { effectiveDate: table.effectiveDate, rates };
}

/**
 * Serwis kursów: trzyma ostatnie kursy w bazie, odświeża je cyklicznie.
 * Gdy NBP nie odpowiada, aplikacja dalej działa na ostatnich zapisanych kursach.
 */
export function createRatesService(repo, { fetchImpl = globalThis.fetch, logger = console } = {}) {
  let timer = null;

  async function refresh() {
    try {
      const res = await fetchImpl(NBP_TABLE_C_URL, {
        headers: { Accept: "application/json" },
        signal: AbortSignal.timeout(10_000),
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const { effectiveDate, rates } = parseNbpTableC(await res.json());
      repo.saveRates(effectiveDate, rates);
      logger.info?.(`Kursy NBP zaktualizowane (tabela z ${effectiveDate})`);
      return true;
    } catch (err) {
      logger.warn?.(`Nie udało się pobrać kursów NBP: ${err.message}`);
      return false;
    }
  }

  return {
    refresh,
    /** @returns {{ rates: Record<string,{bid:number,ask:number}>, effectiveDate: string|null }} */
    current() {
      const rows = repo.getRates();
      const rates = {};
      let effectiveDate = null;
      for (const row of rows) {
        rates[row.currency] = { bid: row.bid, ask: row.ask };
        if (!effectiveDate || row.effective_date < effectiveDate) effectiveDate = row.effective_date;
      }
      return { rates, effectiveDate };
    },
    isAvailable() {
      const { rates } = this.current();
      return FOREIGN.every((c) => rates[c]);
    },
    start(intervalMs = 60 * 60 * 1000) {
      refresh();
      timer = setInterval(refresh, intervalMs);
      timer.unref();
    },
    stop() {
      clearInterval(timer);
    },
  };
}
