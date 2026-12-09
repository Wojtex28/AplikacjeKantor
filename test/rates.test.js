import { test } from "node:test";
import assert from "node:assert/strict";
import { parseNbpTableC, createRatesService } from "../src/rates.js";
import { openDatabase } from "../src/db.js";
import { NBP_SAMPLE, fakeFetch, silentLogger } from "./helpers.js";

test("parseNbpTableC wyciąga nasze waluty i zamienia kursy na liczby całkowite", () => {
  const { effectiveDate, rates } = parseNbpTableC(NBP_SAMPLE);
  assert.equal(effectiveDate, "2026-12-09");
  assert.deepEqual(rates.find((r) => r.currency === "EUR"), { currency: "EUR", bid: 41872, ask: 42718 });
  assert.equal(rates.length, 5);
});

test("parseNbpTableC odrzuca dziwne odpowiedzi", () => {
  assert.throws(() => parseNbpTableC({}));
  assert.throws(() => parseNbpTableC([{ effectiveDate: "x", rates: [] }]));
});

test("gdy NBP nie działa, zostają ostatnie zapisane kursy", async () => {
  const repo = openDatabase(":memory:");
  let fetchImpl = fakeFetch();
  const service = createRatesService(repo, { fetchImpl: (...a) => fetchImpl(...a), logger: silentLogger });

  assert.equal(service.isAvailable(), false);
  assert.equal(await service.refresh(), true);
  assert.equal(service.isAvailable(), true);

  fetchImpl = fakeFetch(null, 503);
  assert.equal(await service.refresh(), false);
  assert.equal(service.isAvailable(), true);
  assert.equal(service.current().rates.EUR.bid, 41872);
  repo.close();
});
