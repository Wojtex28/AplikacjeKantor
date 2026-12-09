import { openDatabase } from "../src/db.js";
import { createRatesService } from "../src/rates.js";
import { createApp } from "../src/app.js";

/** Przykładowa odpowiedź NBP (tabela C) w formacie zwracanym przez API. */
export const NBP_SAMPLE = [
  {
    table: "C",
    no: "238/C/NBP/2026",
    tradingDate: "2026-12-08",
    effectiveDate: "2026-12-09",
    rates: [
      { currency: "dolar amerykański", code: "USD", bid: 3.5911, ask: 3.6637 },
      { currency: "dolar australijski", code: "AUD", bid: 2.3712, ask: 2.4192 },
      { currency: "euro", code: "EUR", bid: 4.1872, ask: 4.2718 },
      { currency: "frank szwajcarski", code: "CHF", bid: 4.4703, ask: 4.5607 },
      { currency: "funt szterling", code: "GBP", bid: 4.7854, ask: 4.8820 },
      { currency: "korona norweska", code: "NOK", bid: 0.3533, ask: 0.3605 },
    ],
  },
];

export const fakeFetch = (body = NBP_SAMPLE, status = 200) => async () => ({
  ok: status >= 200 && status < 300,
  status,
  json: async () => body,
});

export const silentLogger = { info() {}, warn() {} };

export async function startTestServer({ fetchImpl = fakeFetch() } = {}) {
  const repo = openDatabase(":memory:");
  const ratesService = createRatesService(repo, { fetchImpl, logger: silentLogger });
  await ratesService.refresh();
  const app = createApp({ repo, ratesService, sessionSecret: "test" });
  const server = await new Promise((resolve) => {
    const s = app.listen(0, () => resolve(s));
  });
  const base = `http://127.0.0.1:${server.address().port}`;
  return {
    repo,
    base,
    client: () => new Client(base),
    close: () => new Promise((resolve) => server.close(() => { repo.close(); resolve(); })),
  };
}

/** Minimalny "przeglądarkowy" klient: trzyma ciasteczko sesji i wyciąga token CSRF z formularzy. */
export class Client {
  constructor(base) {
    this.base = base;
    this.cookie = "";
  }

  async request(method, path, form) {
    const res = await fetch(this.base + path, {
      method,
      redirect: "manual",
      headers: {
        ...(this.cookie && { cookie: this.cookie }),
        ...(form && { "content-type": "application/x-www-form-urlencoded" }),
      },
      body: form ? new URLSearchParams(form).toString() : undefined,
    });
    const setCookie = res.headers.get("set-cookie");
    if (setCookie) this.cookie = setCookie.split(";")[0];
    const text = await res.text();
    const csrf = /name="_csrf" value="([^"]+)"/.exec(text);
    if (csrf) this.csrf = csrf[1];
    return { status: res.status, location: res.headers.get("location"), text };
  }

  get(path) {
    return this.request("GET", path);
  }

  /** POST z aktualnym tokenem CSRF – jak przeglądarka: najpierw otwiera stronę z formularzem. */
  async post(path, form, { csrfFrom = path } = {}) {
    await this.get(csrfFrom);
    return this.request("POST", path, { _csrf: this.csrf, ...form });
  }
}
