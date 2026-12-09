# Kantor

Internetowy kantor wymiany walut – symulator. Zakładasz konto, zasilasz wirtualne saldo
i wymieniasz między PLN, EUR, USD, GBP, CHF i NOK po aktualnych kursach kupna i sprzedaży
z [tabeli C NBP](https://api.nbp.pl/).

> Projekt z czasów nauki (2019), odświeżony w 2026 – nowy backend, nowy wygląd, te same pomysły.

## Uruchomienie

Wymagany Node.js 20.12 lub nowszy. Baza (SQLite) tworzy się sama w `data/kantor.db` – nic nie trzeba instalować ani konfigurować.

```bash
npm install
npm start          # http://localhost:4000
npm run dev        # to samo, z automatycznym restartem po zmianach
npm test
```

Opcjonalna konfiguracja w pliku `.env` (wzór w `.env.example`):

| Zmienna          | Domyślnie          | Opis                                                    |
| ---------------- | ------------------ | ------------------------------------------------------- |
| `PORT`           | `4000`             | Port serwera                                            |
| `DB_FILE`        | `data/kantor.db`   | Ścieżka do pliku bazy                                   |
| `SESSION_SECRET` | losowy przy starcie | Sekret ciasteczek sesji – **wymagany** w produkcji     |
| `NODE_ENV`       | –                  | `production` włącza ciasteczka `Secure`                 |
| `TRUST_PROXY`    | –                  | Ustaw, jeśli aplikacja stoi za reverse proxy (np. na hostingu) |

## Jak to działa

- **Kursy** – pobierane z API NBP przy starcie i co godzinę, zapisywane w bazie. Gdy NBP nie odpowiada,
  kantor działa na ostatnich zapisanych kursach; jeśli nie ma żadnych, wymiana jest wstrzymana.
- **Wymiana** – waluta → PLN po kursie kupna, PLN → waluta po kursie sprzedaży, waluta → waluta przez PLN.
  Wynik zaokrąglamy w dół do pełnego grosza, jak w prawdziwym kantorze.
- **Pieniądze** – wszystkie kwoty to liczby całkowite w groszach/centach, kursy to liczby całkowite
  w dziesięciotysięcznych. Żadnych floatów w rachunkach.
- **Transakcje** – sprawdzenie salda, obciążenie, uznanie i wpis w historii dzieją się w jednej transakcji SQLite,
  a baza ma `CHECK (amount >= 0)`, więc saldo nie zejdzie poniżej zera.

## Struktura

```
src/
  server.js        start aplikacji
  app.js           konfiguracja Express (sesje, helmet, CSRF, obsługa błędów)
  db.js            schemat SQLite i zapytania
  rates.js         pobieranie kursów z NBP
  money.js         parsowanie, przeliczanie i formatowanie kwot
  security.js      hasła (scrypt), CSRF, limit logowań, magazyn sesji
  routes/          logowanie/rejestracja oraz pulpit, wpłata, wymiana, historia
views/             szablony EJS
public/            CSS, skrypt podglądu wymiany, favicon
test/              testy (node:test)
```

## Co się zmieniło względem wersji z 2019

| Było                                                   | Jest                                                              |
| ------------------------------------------------------ | ----------------------------------------------------------------- |
| `api.ratesapi.io` (już nie istnieje)                   | oficjalne API NBP, kursy kupna/sprzedaży, cache w bazie           |
| MongoDB + Mongoose, trzeba było stawiać serwer bazy    | SQLite w jednym pliku                                             |
| kwoty jako float, wymiana zaokrąglana do pełnych złotych | grosze jako liczby całkowite, zaokrąglenie do grosza              |
| brak walidacji – dało się „wpłacić” ujemną kwotę lub `NaN` | walidacja kwot, walut i danych logowania                        |
| odczyt salda i zapis osobno (wyścig = podwójne wydanie) | jedna transakcja + ograniczenie w bazie                          |
| sekret sesji w kodzie, sesje w pamięci                 | sekret z env, sesje w SQLite, regeneracja ID po logowaniu         |
| brak ochrony CSRF, wylogowanie GET-em                  | tokeny CSRF we wszystkich formularzach, wylogowanie POST-em       |
| `request` (porzucony), Node 10, Bootstrap 4 z CDN      | wbudowany `fetch`, Node 20+, Express 5, własny CSS                |
| brak historii, brak testów                             | historia operacji, podgląd wymiany na żywo, 19 testów             |
