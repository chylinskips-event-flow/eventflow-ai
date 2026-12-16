# Testy obciążenia

Skrypty w Node (bez zewnętrznych narzędzi). Dwa cele:

- **local** (domyślny): lokalny Supabase w Dockerze i lokalny build produkcyjny Next.
  Adres bazy inny niż `127.0.0.1`/`localhost` przerywa start. Maile trafiają do atrapy
  (`e2e/fake-resend.mjs`), nic nie wychodzi na zewnątrz.
- **staging** (`--target staging`): osobny projekt Supabase i Preview gałęzi `staging` na Vercelu
  (jak je założyć: `docs/srodowisko-testowe.md`). Opis niżej, w części „Staging”.

**Produkcja nie jest celem.** Nie uruchamiać na zwykłym Preview: korzysta z bazy produkcyjnej.

## Uruchomienie lokalnie

```
npx supabase start
node loadtest/seed.mjs                 # organizacja, wydarzenie na żywo, 600 uczestników, bilety
node loadtest/server.mjs --build       # atrapa maili + next build + next start na :3200 (zostaw w tle)
```

W drugim terminalu:

```
node loadtest/run.mjs sesja --vus 100,200,300,500 --duration 90
node loadtest/run.mjs strona --vus 100,200,300,500 --duration 90
node loadtest/run.mjs rejestracja --vus 100,200,300,500 --window 60
node loadtest/run.mjs checkin --vus 100,200,300,500 --window 120 --stations 4
node loadtest/race.mjs
```

Wyniki (JSON) trafiają do `loadtest/wyniki/` (poza repozytorium). Sprzątanie danych z seeda:
`node loadtest/cleanup.mjs`.

## Staging

1. Skopiuj `loadtest/staging.env.example` do `loadtest/.env.staging` (plik jest w `.gitignore`)
   i uzupełnij: adres Preview gałęzi `staging`, adres i klucz `service_role` Supabase **stagingu**
   oraz ref projektu **produkcyjnego** (do bezpiecznika).
2. Gałąź `staging` na GitHubie musi mieć ten sam kod co lokalny commit, z którego uruchamiasz skrypty
   (identyfikatory akcji odczytywane są z wdrożenia, ale scenariusze zakładają te same formularze).
3. Kolejność:

```
node loadtest/seed.mjs --target staging
node loadtest/check-actions.mjs --target staging      # same odczyty: czy da się znaleźć akcje
node loadtest/run.mjs strona --target staging --vus 50,100,200 --duration 90
node loadtest/run.mjs sesja --target staging --vus 50,100,200 --duration 90
node loadtest/run.mjs checkin --target staging --vus 50,100,200 --window 120 --stations 4
node loadtest/run.mjs rejestracja --target staging --vus 50,100 --window 60
node loadtest/race.mjs --target staging
node loadtest/cleanup.mjs --target staging
```

Każde polecenie wypisuje cel i czeka na wpisanie „tak” (`--yes` pomija pytanie).

### Bezpieczniki

Skrypt nie wystartuje, jeśli którykolwiek warunek nie jest spełniony:

- `LT_APP_URL` to https, bez ścieżki, nie `eventro.pl` ani jej subdomena, i dokładnie Preview gałęzi `staging`
  (`<projekt>-git-staging-<zespół>.vercel.app`; Preview innych gałęzi korzystają z bazy produkcyjnej);
- `LT_SUPABASE_URL` ma postać `https://<ref>.supabase.co`, a ref jest **inny** niż `LT_PRODUCTION_SUPABASE_REF`;
- klucz `service_role` (stary klucz JWT) ma rolę `service_role` i ref projektu stagingu, a nie produkcji;
- przed testem aplikacja musi pokazać wydarzenie z seeda (`/e/lt-konf-…` → 200 i jego nazwa w treści). Jeśli nie pokazuje,
  zmienne Supabase gałęzi `staging` wskazują inną bazę i test się nie zaczyna;
- `run.mjs` kończy poziom i nie uruchamia kolejnych, gdy odsetek błędów przekroczy `--max-errors`
  (na stagingu domyślnie 5%).

### Różnice względem testu lokalnego

- Identyfikatory Server Actions odczytywane są z wdrożenia (pliki JS stron i dane RSC), bo Next.js
  zmienia je przy każdym buildzie, a staging buduje Vercel. Lokalnie: z manifestu `.next`.
- Kolumna `dbTxPerRequest` jest pusta: liczba transakcji pochodzi z lokalnej bazy w Dockerze.
  Na stagingu obciążenie bazy widać w panelu Supabase (Reports).
- Adresy osób testowych to `delivered+…@resend.dev` (adres testowy Resend: udaje doręczenie).
  Każda rejestracja to jednak wysyłka w Resend: liczy się do limitów konta (opis w `docs/srodowisko-testowe.md`).
- Nagłówek `X-Forwarded-For` z rejestracji Vercel nadpisuje, więc wszystkie żądania mają jeden adres IP.
- Rejestracja i kasa biletów mają limit prób na adres IP (domyślnie 300 na wydarzenie i 600 na wszystkie
  wydarzenia w 10 minut). Przy jednym IP scenariusz `rejestracja` dostałby resztę odpowiedzi z komunikatem
  „Zbyt wiele prób rejestracji…”. Na czas testu ustaw w zmiennych Vercel **tylko dla gałęzi `staging`**
  (Preview → staging) `REGISTRATION_RATE_LIMIT_IP_PER_EVENT` i `REGISTRATION_RATE_LIMIT_IP_GLOBAL`
  (dodatnie liczby całkowite, np. `100000`) i zrób redeploy. Nieprawidłowa wartość jest ignorowana (zostaje
  domyślna). Limity na e-mail (5 na wydarzenie, 20 łącznie w 10 minut) zostają. Lokalnie loadtest podaje
  różne adresy w `X-Forwarded-For`, więc nadpisanie nie jest potrzebne. Limit działa po wgraniu migracji
  `20261226100000_rate_limit_hits.sql`; bez niej rejestracja przechodzi bez limitu (ostrzeżenie w logu).
- Preview i produkcja są w tym samym projekcie Vercel (wspólne limity konta): testy wieczorem,
  z obserwacją produkcji, zaczynając od małych poziomów.

## Scenariusze

| Scenariusz | Co udaje |
|---|---|
| `sesja` | Sala na sesji na żywo: każdy telefon pobiera stan sesji (`…/agenda/{id}/state`) co 7–13 s, jak strona; ~20% odświeżeń kończy się głosem na pytanie albo odpowiedzią w ankiecie |
| `strona` | Przeglądanie: strona wydarzenia → agenda → sesja, przerwy 3–8 s |
| `rejestracja` | N nowych osób wysyła formularz rejestracji w oknie `--window` s |
| `checkin` | N osób przychodzi w oknie `--window` s, obsługuje je `--stations` stanowisk recepcji |
| `race.mjs` | Zapisy w tej samej chwili: ostatnie bilety, ten sam e-mail, limit pytań, podwójny skan, licznik głosów, ankieta (200 osób jak telefon: ostatni wybór, ponawianie). Zalew 600 żądań naraz tylko z nazwy: `race.mjs ankietaZalew` |
| `check-actions.mjs` | Same odczyty: czy identyfikatory akcji da się odczytać z działającej aplikacji (lokalnie porównuje z manifestem) |
| `cleanup.mjs` | Usuwa dane z ostatniego seeda (tylko identyfikatory z pliku stanu, po sprawdzeniu, że to dane testowe) |

Kolumna `dbTxPerRequest` to liczba transakcji bazy na jedno żądanie (z `pg_stat_database`),
czyli ile zapytań do Supabase kosztuje jedno odświeżenie lub akcja.

## Ograniczenia pomiaru

- Jeden proces `next start` na jednym komputerze. Na Vercelu serwer skaluje się poziomo, więc progi
  czasu odpowiedzi nie przenoszą się 1:1. Przenosi się liczba zapytań do bazy na żądanie.
- Żądania do aplikacji idą przez `node:http(s)` z pulą połączeń HTTP/1.1 (`appRequest` w `lib.mjs`), nie przez
  globalny `fetch`: `fetch` w Node wysyłał równoległe POST-y (Server Actions) jeden po drugim, co wyglądało jak
  kolejka po stronie serwera. Nowe skrypty powinny używać `appGet`/`callAction`/`appRequest`.
- Docker Desktop na Windows gubi połączenia przy setkach żądań w tej samej milisekundzie
  (ECONNREFUSED / `fetch failed`). Dlatego testy rozkładają wejścia osób w czasie.
- Lokalnie identyfikatory Server Actions pochodzą z `.next/server/server-reference-manifest.json`,
  więc po każdej zmianie kodu trzeba przebudować (`--build`).
