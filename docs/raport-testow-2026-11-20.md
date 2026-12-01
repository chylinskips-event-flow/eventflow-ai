# Raport z testów aplikacji Eventro, 20.11.2026

Testowany kod: `main` = `b7d5621`, czyli to, co działa na produkcji. Otwarte PR #16–#20 są poza `main` (osobna sekcja niżej).

## 1. Zakres i metoda

| Co | Jak | Wynik |
|---|---|---|
| Testy jednostkowe | `vitest run` | **429/429 zaliczone** (48 plików) |
| Typy | `tsc --noEmit` | bez błędów |
| Build produkcyjny | `next build` | bez błędów |
| Lint | `eslint .` | 17 błędów, 28 ostrzeżeń, bez zmian od miesiąca: głównie cudzysłowy w JSX i reguły React Compiler (setState w efekcie, `Date.now()` w renderze) |
| Otwarte PR-y | `git merge-tree` | wszystkie 5 scalają się z `main` i między sobą **bez konfliktów** |
| Przegląd kodu | 14 agentów: 10 podsystemów + 4 pełne ścieżki (uczestnik, organizator, obsługa i partner, plany) | 111 zgłoszeń → 72 unikalne → każde sprawdzone przez 3 niezależnych sceptyków → **65 potwierdzonych**, 7 odrzuconych |
| Baza z zewnątrz | zapytania z publicznym kluczem `anon`, tylko liczby wierszy i długości wartości | potwierdzony wyciek tokenów (pkt 2.1) |
| Przeglądarka | produkcja `eventro.pl`, strony publiczne, bez wysyłania formularzy | wyniki w pkt 4 |

**Czego nie przetestowano na żywo i dlaczego**
- Scenariusze z zapisem: rejestracja, płatność, check-in, zatwierdzanie, maile, Q&A, Mixer. Baza jest wspólna dla Preview i produkcji, a bez Twojej zgody nic w niej nie zapisuję. Lokalnej bazy nie da się postawić, bo na komputerze nie ma Dockera.
- Panel organizatora i partnera: wymaga zalogowania magic linkiem. W przeglądarce aplikacji nie byłeś zalogowany.
- Zachowanie na prawdziwym telefonie (skaner, B1).

Ścieżki uczestnika, organizatora, obsługi i partnera zostały za to prześledzone w kodzie krok po kroku, jak w teście end-to-end.

---

## 2. Pilne: krytyczne i wysokie (7)

### 2.1 KRYTYCZNE: każdy może odczytać token linku recepcji, a z nim listę uczestników i check-in
- **Gdzie:** `supabase/migrations/20260619161740_add_rls_policies.sql:11`
- **Przyczyna:** polityka „public can view published or live events” nie ogranicza kolumn, więc klucz `anon` (jawny w kodzie strony) czyta `events.reception_token`.
- **Potwierdzone na produkcji:** token dla Next Stop Łódź jest odczytywalny (36 znaków; wartości nie pobierałem).
- **Skutek:** z tokenem ktoś obcy otwiera `/e/{slug}/recepcja/{token}`, widzi imiona, nazwiska i firmy wszystkich zatwierdzonych uczestników i może ich meldować oraz cofać zameldowania.
- **Tą samą drogą wyciekają też:**
  - `sessions.qa_present_token` (rzutnik Q&A z pytaniami i autorami);
  - `partners.qr_code_token` (wizyta na stoisku bez bycia na nim: punkty, questy, leady);
  - `quests.config` z poprawnymi odpowiedziami quizów i hasłami stoisk.
- **Doraźnie:** w panelu → Recepcja kliknij **Wyłącz link**.
- **Poprawka:** migracja odbierająca rolom `anon` i `authenticated` odczyt tych kolumn (albo przeniesienie tokenów do osobnej tabeli bez dostępu publicznego). Do tego odczyt w panelu przez klienta serwerowego.

### 2.2 KRYTYCZNE: darmowa rejestracja omija płatne bilety
- **Gdzie:** `src/app/(participant)/e/[slug]/register/actions.ts:93` i `page.tsx:507`
- **Przyczyna:** przycisk „Zarejestruj się” w nagłówku strony zawsze prowadzi do `/register`, nawet gdy wydarzenie sprzedaje tylko płatne bilety. `registerAttendee` nie sprawdza typów biletów.
- **Skutek:** każdy dostaje zatwierdzony udział z kodem QR bez płacenia i poza limitem miejsc.
- **Poprawka:** gdy wydarzenie ma bilety, `/register` i akcja odmawiają, a przycisk prowadzi do sekcji biletów.

### 2.3 WYSOKIE: dowolny zalogowany użytkownik może zdjąć lub podmienić subdomenę cudzego wydarzenia
- **Gdzie:** `src/app/(organizer)/admin/events/[eventId]/actions.ts:267` (`unpublishEvent`, `softDeleteEvent`, `updateEvent`, `retrySubdomain`)
- **Przyczyna:** akcje nie wołają `getOwnEvent`. Cudze opublikowane wydarzenie da się odczytać przez publiczną politykę. Zmianę w bazie RLS po cichu blokuje, ale wywołanie Vercela (`removeDomain`/`addDomain`) idzie i tak.
- **Poprawka:** `getOwnEvent` na początku każdej akcji.

### 2.4 WYSOKIE: organizator może usunąć zdjęcia galerii innych wydarzeń
- **Gdzie:** `content/event-sections-actions.ts:247` (`removeGaleriaImage`)
- **Przyczyna:** `storagePath` przychodzi od klienta i trafia do `storage.remove()` bez sprawdzenia, że należy do tej sekcji.

### 2.5 WYSOKIE: płatność P24 może zostać anulowana mimo pobrania pieniędzy
- **Gdzie:** `src/app/api/p24/webhook/route.ts:120`
- **Przyczyna:** gdy zapytanie weryfikujące do P24 przekroczy czas albo dostanie błąd 5xx, webhook anuluje zamówienie i zwalnia miejsce. Ponowienia od P24 są potem ignorowane.
- **Skutek:** klient zapłacił, nie ma biletu, a strona powrotu twierdzi, że nic nie pobrano.

### 2.6 WYSOKIE: kod rabatowy działa z symbolem wieloznacznym
- **Gdzie:** `checkout/actions.ts:240`
- **Przyczyna:** wyszukiwanie kodu przez `ilike(code)` bez escapowania. Wpisanie `%` albo początku kodu, np. `VIP%`, aktywuje dowolny kod wydarzenia.

### 2.7 WYSOKIE: zapisany XSS na domenie platformy
- **Gdzie:** `src/app/(participant)/e/[slug]/welcome/page.tsx:61`
- **Przyczyna:** szablony `welcome_*` w trybie HTML trafiają do strony przez `dangerouslySetInnerHTML` bez czyszczenia.
- **Skutek:** organizator, czyli każdy, kto założy konto, może wstrzyknąć skrypt, który wykona się na `eventro.pl` u uczestników i innych organizatorów. Ciasteczka sesji Supabase są dostępne dla JavaScriptu, więc można przejąć sesję.

---

## 3. Średnie (25)

| # | Problem | Gdzie |
|---|---|---|
| 8 | Akcje Mixera nie sprawdzają, że `mixerId` należy do wydarzenia (cudzy mixer: następna runda, reset, uczestnicy) | `mixer/actions.ts:708` |
| 9 | Okna sprzedaży biletów i ważność kodów zapisywane bez strefy czasowej: czytane jako UTC, przesunięcie o 1–2 h | `tickets/actions.ts:61` |
| 10 | Sugestie dopasowań w pamięci podręcznej pokazują osoby, które potem ukryły profil lub zostały odrzucone | `src/lib/matchmaking.ts:164` |
| 11 | Widok Mixera u uczestnika znika, gdy jest on w dwóch mikserach wydarzenia | `src/lib/mixer/participant.ts:72` |
| 12 | Płatność P24 po 20 min rezerwacji: albo sprzedaż ponad pulę, albo cicho przepada | `p24/webhook/route.ts:65` |
| 13 | Licznik użyć kodu rabatowego rośnie już przy rozpoczęciu płatności, nie cofa się i nie jest atomowy | `checkout/actions.ts:376` |
| 14 | Kod 100% lub rabat ≥ cenie: transakcja P24 na 0 zł zawsze kończy się błędem (np. kody dla prelegentów) | `checkout/actions.ts:331` |
| 15 | Płatny bilet ignoruje zgodę marketingową i źle dzieli imię dwuczłonowe | `p24/webhook/route.ts:178` |
| 16 | Odpowiedzi quizów i hasła stoisk w `quests.config` czytelne publicznie | migracja `gamification_schema.sql:101` |
| 17 | Token stoiska partnera czytelny publicznie: punkty i leady bez wizyty | `add_rls_policies.sql:44` |
| 18 | Wycofanie stanu nagrody po duplikacie dopisuje +1: każdy ponowny skan dodaje fantomową sztukę | `rewards/actions.ts:354` |
| 19 | Wizyta na stoisku nalicza punkty, gdy grywalizacja jest wyłączona | `booth/[token]/actions.ts:38` |
| 20 | Dwa aktywne questy tego samego typu lub partnera psują zaliczanie | `booth/[token]/actions.ts:44` |
| 21 | Link recepcji działa po usunięciu lub zawieszeniu wydarzenia | `src/lib/reception.ts:18` |
| 22 | Porzucone rezerwacje uploadu galerii blokują uploady wszystkim organizatorom (wspólny budżet) | `src/lib/gallery.ts:125` |
| 23 | Publiczny bucket `attendee-avatars` pozwala wylistować wszystkie zdjęcia i ID uczestników | migracja `attendee_avatars.sql:14` |
| 24 | Licznik galerii bez stronicowania, więc powyżej 1000 zdjęć budżet się psuje | `src/lib/gallery.ts:120` |
| 25 | Awatary i zdjęcia prelegentów oraz logo zapisywane z metadanymi EXIF/GPS w publicznych bucketach | `profile/actions.ts:172` |
| 26 | Podwójne wysłanie formularza onboardingu tworzy dwie organizacje i trwale blokuje dostęp do `/admin` | `onboarding/actions.ts:53` |
| 27 | Publiczne polityki RLS ignorują usunięcie i zawieszenie wydarzenia | `add_rls_policies.sql:15` |
| 28 | Follow-up po wydarzeniu wychodzi tylko, gdy organizator ręcznie zakończy wydarzenie w ciągu 18–42 h. Next Stop Łódź (18.11) nadal ma status „live” | `api/cron/post-event-followup/route.ts:36` |
| 29 | Darmowy bilet zawsze zatwierdza uczestnika, nawet gdy wydarzenie wymaga zatwierdzania | `checkout/actions.ts:117` |
| 30 | Adres zaproszony kiedyś jako partner nie może zostać organizatorem (pętla przekierowań `/onboarding` ↔ `/partner`) | `onboarding/page.tsx:25` |
| 31 | Pliki partnera 4,4–5 MB przekraczają limit Vercela i wywracają panel partnera | `partner/[partnerId]/actions.ts:142` |
| 32 | Ręczne nadpisanie planu zawsze wygrywa z opłaconą subskrypcją Stripe | `src/lib/entitlements-core.ts:177` |

## 4. Niskie (33)

Krótko, w kolejności z przeglądu:
- **Nagrody:** wydanie nagrody dla osoby spoza wydarzenia; zmniejszanie stanu nagród nieatomowo.
- **Limit 1000 wierszy:** losowanie i PDF identyfikatorów biorą tylko pierwszych 1000 uczestników.
- **Stoisko:** limit prób quizu da się obejść równoległymi wysłaniami.
- **Ciasteczko uczestnika** jest wspólne dla wszystkich wydarzeń, więc wejście na jedno wylogowuje z innego.
- **Wymiana kontaktów:** QR przestaje działać, gdy istnieją prośby w obie strony.
- **Wyścigi zapisu:** punkty za questy nieatomowo; limit próśb o link „Wejdź ponownie” omijalny równoległymi żądaniami.
- **RODO:** dane w migawce Mixera zostają po usunięciu konta.
- **Bilety:**
  - usunięcie uczestnika nie zwalnia miejsca na bilecie;
  - po usunięciu typu biletu kod rabatowy przypisany do niego działa na wszystkie typy;
  - usunięcie typu biletu z zamówieniami kończy się cichym błędem.
- **Losowanie:** wykluczenia poprzednich zwycięzców są tylko w przeglądarce.
- **Panel partnera i organizatora (nieaktualna strona):**
  - akceptacja wizytówki partnera publikuje wersję z chwili kliknięcia, nie tę, którą organizator oglądał;
  - organizator może ponownie zatwierdzić pytanie wycofane przez partnera;
  - akceptacja pozycji stoiska może zatwierdzić ilość zmienioną przez partnera w międzyczasie.
- **Rzutniki:**
  - token rzutnika Q&A czytelny publicznie;
  - rzutnik Mixera działa po usunięciu wydarzenia, a jego tokenu nie da się zmienić.
- **Storage i galeria:**
  - organizator może usunąć cudzy awatar przez podmieniony `avatar_url`;
  - HEIC: dekodowanie całego obrazu przed sprawdzeniem rozmiaru (ryzyko braku pamięci);
  - podpisany adres uploadu działa po zakończeniu, a ponowne wgranie tworzy nieśledzone pliki;
  - uszkodzony plik wywraca upload galerii sekcji;
  - publiczne buckety bez limitu typu i rozmiaru po stronie Storage;
  - fotograf: limit 120 plików na 10 minut, reszta wymaga ponawiania po jednym.
- **Plany i płatności:**
  - równoległe sesje Stripe mogą dać dwie subskrypcje;
  - limity planu omijalne przez bezpośredni zapis przez PostgREST;
  - płatny checkout może przekroczyć limit uczestników;
  - po zmianie planu na niższy płatnych biletów nie da się edytować, a strona dalej je sprzedaje.
- **Maile:** tematy z `&` lub `<` pokazują encje HTML.
- **Rejestracja:** ponowna rejestracja osoby oczekującej obiecuje link, który nie wychodzi.
- **Po płatności:** przeglądarka nie jest zalogowana, a strona powrotu prowadzi do strony marketingowej.
- **Recepcja:** po wyłączeniu linku w trakcie zmiany skaner milczy, a przyciski listy wywracają stronę.
- **Logowanie partnera:** nieudany magic link odsyła partnera na logowanie organizatora.

Pełne opisy z dowodami: plik `audit-result.json` w katalogu roboczym sesji (nie trafia do repozytorium).

**Odrzucone przez weryfikację (7):**
- dodawanie sesji z innego wydarzenia do „Mojej agendy”;
- punkty po usunięciu questa;
- przejmowanie zaproszeń partnera;
- zmiana sluga psująca linki;
- zawieszenie na trasach z tokenem;
- otwarte przekierowanie w `/auth/callback`;
- limit planu przy ponownym zatwierdzeniu.

Większość odpadła, bo w kodzie jest zabezpieczenie, którego zgłaszający nie zauważył.

---

## 5. Testy w przeglądarce (produkcja, bez zapisu)

| Co | Wynik |
|---|---|
| Strona wydarzenia, rejestracja, `/wejdz`, kasa (darmowy i płatny bilet), strona „link nieprawidłowy”, recepcja ze złym tokenem | działają, brak błędów w konsoli; axe: 1 naruszenie kontrastu (znane z audytu) |
| `/admin`, `/partner`, `/onboarding` bez logowania | przekierowanie do logowania ✔ |
| Crony bez sekretu | 401 ✔ |
| Webhooki P24 i Stripe metodą GET | 405 ✔ |
| Zły token `/mod`, `/qa`, `/p` | 404 ✔ |
| **Kasa i strona powrotu z płatności bez polskich znaków** („Imie”, „Wyrazam zgode”, „Przejdz do platnosci”, „BEZPLATNY”) | do poprawy: `checkout/checkout-form.tsx`, `checkout/page.tsx:69`, `checkout/return/page.tsx` |
| **Zgoda RODO w kasie bez linku do polityki prywatności** (w `/register` link jest) | do poprawy, obowiązek informacyjny |
| **Wydarzenie po terminie (18.11) dalej „live”**, z otwartą rejestracją i sprzedażą biletów | brak automatycznego zakończenia, a follow-up nie wyjdzie (pkt 28) |
| Odmiana „Ostatnie N miejsca” | dla 5+ daje „Ostatnie 5 miejsca” (`e/[slug]/page.tsx:635`) |
| Nieistniejące wydarzenie | zwraca HTTP 200 z tekstem „nie znaleziono” zamiast 404 |
| Nagłówki bezpieczeństwa | jest HSTS; brak `X-Frame-Options`/CSP `frame-ancestors` (panel da się osadzić w ramce) i `X-Content-Type-Options` |
| `robots.txt`, `sitemap.xml` | brak (404) |

## 6. Otwarte PR-y

| PR | Zawartość | Stan |
|---|---|---|
| #16 | galeria: widok uczestnika | czeka na test i „scalamy” |
| #17 | druk identyfikatora na Niimbot B1 | czeka na test z drukarką |
| #18 | posiłki po QR, poprawki skanera i linku recepcji (migracja uruchomiona) | czeka na test |
| #19 | import gości i wysyłka biletów (migracja uruchomiona) | czeka na test |
| #20 | poprawki bezpieczeństwa z audytu (status przy zapisie, logi, ciasteczko, przycisk testowy) | czeka na test |

Wszystkie scalają się czysto. PR #20 zamyka część znanych problemów, ale żadnego z punktów 2.1–2.7.

## 7. Rekomendowana kolejność

1. **Od razu:** wyłącz link recepcji Next Stop Łódź. Potem jeden PR z pkt 2.1 (migracja kolumn z tokenami i `quests.config`) i 2.2–2.7. Szacunek: 1–2 dni.
2. Scalenie #20, potem #18 i #19 po teście.
3. Pkt 3: najpierw płatności (12–15), Mixer (8), strefa czasowa biletów (9), onboarding (26), RLS po usunięciu (27), automatyczne zakończenie wydarzenia (28), EXIF (25). Szacunek: 3–4 dni.
4. Kasa: polskie znaki i link do polityki, nagłówki bezpieczeństwa, 404. Szacunek: 0,5 dnia.
5. Pkt 4 stopniowo, przy pracach w danym module.

## 8. Czego potrzebuję do testów end-to-end z zapisem

Proponuję jeden przebieg na **osobnym, testowym wydarzeniu** (nie Next Stop Łódź), z Twoimi adresami e-mail. Po teście wszystko usuwam skryptem z podglądem (jak `supabase/cleanup`).

Zakres:
- rejestracja z zatwierdzaniem i bez;
- darmowy bilet, link z maila, panel uczestnika;
- recepcja: skan, cofnięcie, link obsługi;
- Q&A i ankieta, Mixer z 4 testowymi osobami;
- partner: zaproszenie, panel, stoisko;
- usunięcie danych uczestnika.

Do tego potrzebuję:
1. Twojej zgody na zapis testowych danych we wspólnej bazie.
2. Zalogowania organizatora w przeglądarce aplikacji (sam klikasz magic link).
3. Zgody na kilka maili testowych na Twoje adresy.

Płatności P24 testowałbym tylko w trybie sandbox, jeśli jest skonfigurowany: do sprawdzenia.
