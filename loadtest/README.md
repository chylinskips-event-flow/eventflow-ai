# Testy obciążenia (lokalnie)

Skrypty w Node (bez zewnętrznych narzędzi). Działają **wyłącznie** na lokalnym Supabase w Dockerze
i lokalnym buildzie produkcyjnym Next. Adres bazy inny niż `127.0.0.1`/`localhost` przerywa start.
Maile trafiają do atrapy (`e2e/fake-resend.mjs`), nic nie wychodzi na zewnątrz.

Nie uruchamiać na Preview: Preview korzysta z bazy produkcyjnej.

## Uruchomienie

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

Wyniki (JSON) trafiają do `loadtest/wyniki/` (poza repozytorium).

## Scenariusze

| Scenariusz | Co udaje |
|---|---|
| `sesja` | Sala na sesji na żywo: każdy telefon odświeża stronę sesji co 10 s (jak `router.refresh`), ~20% odświeżeń kończy się głosem na pytanie albo odpowiedzią w ankiecie |
| `strona` | Przeglądanie: strona wydarzenia → agenda → sesja, przerwy 3–8 s |
| `rejestracja` | N nowych osób wysyła formularz rejestracji w oknie `--window` s |
| `checkin` | N osób przychodzi w oknie `--window` s, obsługuje je `--stations` stanowisk recepcji |
| `race.mjs` | Zapisy w tej samej chwili: ostatnie bilety, ten sam e-mail, limit pytań, podwójny skan, licznik głosów, ankieta |

Kolumna `dbTxPerRequest` to liczba transakcji bazy na jedno żądanie (z `pg_stat_database`),
czyli ile zapytań do Supabase kosztuje jedno odświeżenie lub akcja.

## Ograniczenia pomiaru

- Jeden proces `next start` na jednym komputerze. Na Vercelu serwer skaluje się poziomo, więc progi
  czasu odpowiedzi nie przenoszą się 1:1. Przenosi się liczba zapytań do bazy na żądanie.
- Docker Desktop na Windows gubi połączenia przy setkach żądań w tej samej milisekundzie
  (ECONNREFUSED / `fetch failed`). Dlatego testy rozkładają wejścia osób w czasie.
- Identyfikatory Server Actions pochodzą z `.next/server/server-reference-manifest.json`,
  więc po każdej zmianie kodu trzeba przebudować (`--build`).
