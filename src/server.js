import { openDatabase } from "./db.js";
import { createRatesService } from "./rates.js";
import { createApp } from "./app.js";

// Wczytaj .env, jeśli istnieje (wbudowane w Node 20.12+, bez paczki dotenv).
try {
  process.loadEnvFile();
} catch {
  /* brak pliku .env – korzystamy ze zmiennych środowiskowych */
}

const isProduction = process.env.NODE_ENV === "production";

if (isProduction && !process.env.SESSION_SECRET) {
  console.error("Ustaw zmienną SESSION_SECRET – bez niej sesje nie przetrwają restartu.");
  process.exit(1);
}

if (!process.env.SESSION_SECRET) {
  console.warn("Brak SESSION_SECRET – używam losowego, sesje znikną po restarcie serwera.");
}

const repo = openDatabase();
const ratesService = createRatesService(repo);
ratesService.start();

const app = createApp({
  repo,
  ratesService,
  sessionSecret: process.env.SESSION_SECRET,
  secureCookies: isProduction,
});

const port = Number(process.env.PORT) || 4000;
const server = app.listen(port, () => {
  console.log(`Kantor działa na http://localhost:${port}`);
});

function shutdown() {
  ratesService.stop();
  server.close(() => {
    repo.close();
    process.exit(0);
  });
}
process.on("SIGINT", shutdown);
process.on("SIGTERM", shutdown);
