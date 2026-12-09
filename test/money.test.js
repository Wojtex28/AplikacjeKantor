import { test } from "node:test";
import assert from "node:assert/strict";
import { parseAmount, convert, rateToUnits, formatAmount, formatRate } from "../src/money.js";

const rates = {
  EUR: { bid: 42000, ask: 42800 }, // 4,2000 / 4,2800
  USD: { bid: 36000, ask: 36800 },
};

test("parseAmount akceptuje polski i angielski zapis", () => {
  assert.equal(parseAmount("100"), 10000);
  assert.equal(parseAmount("100,5"), 10050);
  assert.equal(parseAmount("100.05"), 10005);
  assert.equal(parseAmount(" 1 234,56 "), 123456);
  assert.equal(parseAmount("1 234,56"), 123456);
});

test("parseAmount odrzuca śmieci, zero, minus i 3 miejsca po przecinku", () => {
  for (const bad of ["", "abc", "0", "0,00", "-5", "1,234", "1e5", "10000000", undefined, null, ["1"]]) {
    assert.equal(parseAmount(bad), null, `powinno odrzucić ${JSON.stringify(bad)}`);
  }
});

test("convert: PLN → waluta po kursie sprzedaży, zaokrąglenie w dół", () => {
  // 100,00 PLN / 4,28 = 23,364... EUR → 23,36
  assert.equal(convert(10000, "PLN", "EUR", rates), 2336);
});

test("convert: waluta → PLN po kursie kupna", () => {
  // 10,00 EUR * 4,20 = 42,00 PLN
  assert.equal(convert(1000, "EUR", "PLN", rates), 4200);
});

test("convert: waluta → waluta przez PLN", () => {
  // 10 EUR → 42,00 PLN → 42 / 3,68 = 11,413 USD → 11,41
  assert.equal(convert(1000, "EUR", "USD", rates), 1141);
});

test("convert: wymiana tam i z powrotem nigdy nie daje zysku", () => {
  for (const amount of [1, 99, 12345, 100_000_000]) {
    const eur = convert(amount, "PLN", "EUR", rates);
    assert.ok(convert(eur, "EUR", "PLN", rates) <= amount);
  }
});

test("rateToUnits i formatowanie", () => {
  assert.equal(rateToUnits(4.2513), 42513);
  assert.equal(rateToUnits(0.3611), 3611);
  assert.throws(() => rateToUnits(-1));
  assert.equal(formatRate(42513), "4,2513");
  assert.equal(formatAmount(1234567).replace(/\s/g, " "), "12 345,67");
});
