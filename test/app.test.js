import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { startTestServer, fakeFetch } from "./helpers.js";

let srv;
before(async () => {
  srv = await startTestServer();
});
after(() => srv.close());

async function registeredClient(email) {
  const c = srv.client();
  const res = await c.post("/register", { email, password: "tajnehaslo", passwordRepeat: "tajnehaslo" });
  assert.equal(res.status, 302);
  assert.equal(res.location, "/kantor");
  return c;
}

test("strona główna pokazuje kursy NBP", async () => {
  const res = await srv.client().get("/");
  assert.equal(res.status, 200);
  assert.match(res.text, /4,1872/);
  assert.match(res.text, /tabela C z 2026-12-09/);
});

test("pulpit wymaga logowania", async () => {
  for (const path of ["/kantor", "/wplata", "/wymiana", "/historia"]) {
    const res = await srv.client().get(path);
    assert.equal(res.status, 302, path);
    assert.equal(res.location, "/login");
  }
});

test("POST bez tokenu CSRF jest odrzucany", async () => {
  const c = srv.client();
  await c.get("/register");
  const res = await c.request("POST", "/register", { email: "a@b.pl", password: "12345678", passwordRepeat: "12345678" });
  assert.equal(res.status, 403);
});

test("rejestracja: walidacja i duplikaty", async () => {
  const c = srv.client();
  let res = await c.post("/register", { email: "zly-email", password: "tajnehaslo", passwordRepeat: "tajnehaslo" });
  assert.equal(res.status, 400);
  res = await c.post("/register", { email: "x@y.pl", password: "krotkie", passwordRepeat: "krotkie" });
  assert.equal(res.status, 400);
  res = await c.post("/register", { email: "x@y.pl", password: "tajnehaslo", passwordRepeat: "innehaslo" });
  assert.equal(res.status, 400);

  await registeredClient("dup@kantor.pl");
  res = await srv.client().post("/register", { email: "DUP@kantor.pl", password: "tajnehaslo", passwordRepeat: "tajnehaslo" });
  assert.equal(res.status, 400);
  assert.match(res.text, /już istnieje/);
});

test("logowanie i wylogowanie", async () => {
  await registeredClient("login@kantor.pl");
  const c = srv.client();
  let res = await c.post("/login", { email: "login@kantor.pl", password: "zlehaslo" });
  assert.equal(res.status, 401);
  res = await c.post("/login", { email: "Login@Kantor.pl", password: "tajnehaslo" });
  assert.equal(res.location, "/kantor");
  res = await c.get("/kantor");
  assert.equal(res.status, 200);
  res = await c.post("/logout", {});
  assert.equal(res.location, "/");
  res = await c.get("/kantor");
  assert.equal(res.location, "/login");
});

test("wpłata, wymiana i historia", async () => {
  const c = await registeredClient("jan@kantor.pl");
  const user = srv.repo.findUserByEmail("jan@kantor.pl");

  let res = await c.post("/wplata", { amount: "1000,00", currency: "PLN" });
  assert.equal(res.location, "/kantor");
  assert.equal(srv.repo.getBalances(user.id).PLN, 100000);

  // 1000 PLN / 4,2718 = 234,0933... → 234,09 EUR
  res = await c.post("/wymiana", { amount: "1000", from: "PLN", to: "EUR" });
  assert.equal(res.location, "/kantor");
  let b = srv.repo.getBalances(user.id);
  assert.equal(b.PLN, 0);
  assert.equal(b.EUR, 23409);

  // 100 EUR → 418,72 PLN → / 3,6637 USD = 114,28 USD
  await c.post("/wymiana", { amount: "100", from: "EUR", to: "USD" });
  b = srv.repo.getBalances(user.id);
  assert.equal(b.EUR, 13409);
  assert.equal(b.USD, 11428);

  res = await c.get("/historia");
  assert.match(res.text, /Wpłata/);
  assert.equal((res.text.match(/history__item/g) ?? []).length, 3);
});

test("wymiana: brak środków, te same waluty, zła kwota", async () => {
  const c = await registeredClient("biedny@kantor.pl");
  let res = await c.post("/wymiana", { amount: "10", from: "PLN", to: "EUR" });
  assert.equal(res.status, 400);
  assert.match(res.text, /za mało środków/);

  res = await c.post("/wymiana", { amount: "10", from: "EUR", to: "EUR" });
  assert.equal(res.status, 400);

  res = await c.post("/wymiana", { amount: "-10", from: "PLN", to: "EUR" });
  assert.equal(res.status, 400);

  res = await c.post("/wymiana", { amount: "10", from: "BTC", to: "EUR" });
  assert.equal(res.status, 400);

  // Grosz po kursie sprzedaży EUR daje 0 centów – nie pozwalamy "przepalić" pieniędzy.
  await c.post("/wplata", { amount: "1", currency: "PLN" });
  res = await c.post("/wymiana", { amount: "0,01", from: "PLN", to: "EUR" });
  assert.equal(res.status, 400);
});

test("wymiana jest zablokowana, dopóki nie ma kursów", async () => {
  const offline = await startTestServer({ fetchImpl: fakeFetch(null, 503) });
  try {
    const c = offline.client();
    await c.post("/register", { email: "o@kantor.pl", password: "tajnehaslo", passwordRepeat: "tajnehaslo" });
    await c.post("/wplata", { amount: "100", currency: "PLN" });
    const res = await c.post("/wymiana", { amount: "10", from: "PLN", to: "EUR" });
    assert.equal(res.status, 400);
    assert.match(res.text, /niedostępne/);
    assert.equal((await c.get("/kantor")).status, 200);
  } finally {
    await offline.close();
  }
});

test("dane użytkownika są escapowane w widokach", async () => {
  const c = srv.client();
  const res = await c.post("/register", { email: "<script>x</script>@a.pl", password: "1", passwordRepeat: "1" });
  assert.equal(res.status, 400);
  assert.doesNotMatch(res.text, /<script>x<\/script>/);
});
