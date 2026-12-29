import type { Metadata } from "next";
import { LegalShell, type LegalTocItem } from "@/components/legal-shell";

export const metadata: Metadata = {
  title: "Polityka prywatności",
};

const TOC: LegalTocItem[] = [
  { id: "s1", label: "1. Administrator danych" },
  { id: "s2", label: "2. Czego dotyczy polityka" },
  { id: "s3", label: "3. Zakres przetwarzanych danych" },
  { id: "s4", label: "4. Cele i podstawy prawne przetwarzania" },
  { id: "s5", label: "5. Odbiorcy danych i podmioty przetwarzające" },
  { id: "s6", label: "6. Dopasowania (matchmaking) i profilowanie" },
  { id: "s7", label: "7. Okres przechowywania" },
  { id: "s8", label: "8. Pliki cookies" },
  { id: "s9", label: "9. Prawa osób, których dane dotyczą" },
  { id: "s10", label: "10. Rola organizatora i operatora (podział ról)" },
  { id: "s11", label: "11. Zmiany polityki" },
];

export default function PrivacyPage() {
  return (
    <LegalShell
      title="Polityka prywatności serwisu Eventro"
      version="Wersja 1.3 · obowiązuje od: 4 grudnia 2026 r."
      toc={TOC}
      other={{ href: "/terms", label: "Regulamin" }}
    >
      <h2 id="s1">1. Administrator danych</h2>
      <p>
        Administratorem danych osobowych w rozumieniu RODO (rozporządzenie
        Parlamentu Europejskiego i Rady (UE) 2016/679) jest:
      </p>
      <p>
        <strong>Employer Branding Solutions Sp. z o.o.</strong>
        <br />
        ul. Piotra Skargi 11, 95‑080 Tuszyn, woj. łódzkie, Polska
        <br />
        wpisana do rejestru przedsiębiorców Krajowego Rejestru Sądowego pod
        numerem <strong>KRS 0001078719</strong>, prowadzonego przez Sąd
        Rejonowy dla Łodzi‑Śródmieścia w Łodzi, XX Wydział Gospodarczy KRS
        <br />
        <strong>NIP:</strong> 7282880635 · <strong>REGON:</strong> 527369622
      </p>
      <p>
        Kontakt w sprawach ochrony danych:{" "}
        <strong>kontakt@eventro.pl</strong>
        <br />
        (dalej: „<strong>Administrator</strong>” lub „<strong>Operator</strong>”).
      </p>
      <p>Administrator nie wyznaczył Inspektora Ochrony Danych (IOD).</p>

      <h2 id="s2">2. Czego dotyczy polityka</h2>
      <p>
        Polityka opisuje, jak przetwarzamy dane osobowe w związku z
        korzystaniem z serwisu <strong>Eventro</strong>, czyli platformy do
        obsługi wydarzeń (rejestracja uczestników, agenda, networking,
        dopasowania (matchmaking) oparte na AI, grywalizacja, nagrody).
      </p>
      <p>Dotyczy trzech grup osób:</p>
      <ul>
        <li>
          <strong>Organizatorów</strong>, czyli osób zakładających i prowadzących
          wydarzenia w serwisie;
        </li>
        <li>
          <strong>Uczestników</strong>, czyli osób biorących udział w
          wydarzeniach (rejestracja odbywa się bez instalowania aplikacji);
        </li>
        <li>
          <strong>Osób kontaktujących się z nami</strong> przez formularz
          kontaktowy (strona „Kontakt”), np. w sprawie pakietu Enterprise.
        </li>
      </ul>

      <h2 id="s3">3. Zakres przetwarzanych danych</h2>
      <p>
        <strong>Dane organizatora:</strong> adres e‑mail (logowanie przez
        link magiczny), dane wydarzeń, treści wprowadzane w panelu.
      </p>
      <p>
        <strong>Dane uczestnika:</strong>
      </p>
      <ul>
        <li>
          dane rejestracyjne: adres e‑mail, imię i nazwisko;
        </li>
        <li>
          dane profilu: firma, stanowisko, branża, zainteresowania,
          zdjęcie/awatar (opcjonalnie);
        </li>
        <li>
          dane do faktury (nazwa lub imię i nazwisko, NIP, adres, e‑mail),
          jeśli organizator zbiera je przy rejestracji lub zakupie biletu:
          organizator używa ich do wystawienia faktury, a przy rejestracji
          z opłatą za nieobecność tylko wtedy, gdy opłata jest należna;
          zapisujemy też treść i datę akceptacji warunków tej opłaty;
        </li>
        <li>
          indywidualny kod kontaktowy (QR) służący wymianie kontaktów;
        </li>
        <li>
          dane o aktywności: nawiązane kontakty, dopasowania (matchmaking),
          punkty, poziomy, ukończone zadania (questy), wizyty przy stoiskach
          partnerów (check‑in), odebrane nagrody, opinie/feedback;
        </li>
        <li>
          dane techniczne: adres IP, informacje o urządzeniu i przeglądarce,
          pliki cookies (§8).
        </li>
      </ul>
      <p id="formularz-kontaktowy" className="scroll-mt-20">
        <strong>Dane z formularza kontaktowego:</strong>
      </p>
      <ul>
        <li>
          imię i nazwisko, adres e‑mail, nazwa firmy lub organizacji;
        </li>
        <li>
          opcjonalnie: numer telefonu, przewidywana liczba uczestników i
          wydarzeń w roku, zaznaczone potrzeby (np. własna marka, własna
          domena) oraz treść wiadomości;
        </li>
        <li>
          jeśli formularz wysyła zalogowany organizator: powiązanie
          zapytania z jego kontem i organizacją;
        </li>
        <li>
          skrót (hash) adresu IP, wykorzystywany wyłącznie do ograniczenia
          liczby zgłoszeń wysyłanych z jednego adresu (sam adres IP nie jest
          zapisywany razem z zapytaniem).
        </li>
      </ul>
      <p>
        Treść zapytania zapisujemy w serwisie i przesyłamy e‑mailem na adres{" "}
        <strong>kontakt@eventro.pl</strong>, aby na nie odpowiedzieć.
      </p>
      <p>
        Podanie danych jest dobrowolne, ale niektóre dane (e‑mail, dane
        profilu, a w formularzu kontaktowym: imię i nazwisko, e‑mail i nazwa
        firmy) są niezbędne do korzystania z funkcji serwisu lub do udzielenia
        odpowiedzi.
      </p>

      <h2 id="s4">4. Cele i podstawy prawne przetwarzania</h2>
      <div className="mt-3 overflow-x-auto rounded-lg border">
        <table className="min-w-full text-sm">
          <thead>
            <tr className="border-b bg-muted/50">
              <th className="px-4 py-2.5 text-left font-semibold">Cel</th>
              <th className="px-4 py-2.5 text-left font-semibold">
                Podstawa prawna (RODO)
              </th>
            </tr>
          </thead>
          <tbody className="divide-y">
            <tr>
              <td className="px-4 py-2.5">
                Świadczenie usług serwisu (konto, udział w wydarzeniu,
                agenda)
              </td>
              <td className="px-4 py-2.5 text-muted-foreground">
                art. 6 ust. 1 lit. b (umowa)
              </td>
            </tr>
            <tr>
              <td className="px-4 py-2.5">
                Networking i dopasowania uczestników (matchmaking)
              </td>
              <td className="px-4 py-2.5 text-muted-foreground">
                art. 6 ust. 1 lit. a (zgoda) lub lit. f (uzasadniony
                interes)
              </td>
            </tr>
            <tr>
              <td className="px-4 py-2.5">
                Grywalizacja, punkty, nagrody
              </td>
              <td className="px-4 py-2.5 text-muted-foreground">
                art. 6 ust. 1 lit. b (umowa) / lit. f
              </td>
            </tr>
            <tr>
              <td className="px-4 py-2.5">
                Kontakt i obsługa zgłoszeń
              </td>
              <td className="px-4 py-2.5 text-muted-foreground">
                art. 6 ust. 1 lit. f (uzasadniony interes)
              </td>
            </tr>
            <tr>
              <td className="px-4 py-2.5">
                Odpowiedź na zapytanie z formularza kontaktowego, w tym
                przygotowanie oferty
              </td>
              <td className="px-4 py-2.5 text-muted-foreground">
                art. 6 ust. 1 lit. b (działania na żądanie osoby przed
                zawarciem umowy) oraz lit. f (uzasadniony interes:
                odpowiedź na zapytanie)
              </td>
            </tr>
            <tr>
              <td className="px-4 py-2.5">
                Bezpieczeństwo, zapobieganie nadużyciom, logi
              </td>
              <td className="px-4 py-2.5 text-muted-foreground">
                art. 6 ust. 1 lit. f
              </td>
            </tr>
            <tr>
              <td className="px-4 py-2.5">
                Obowiązki prawne (np. rozliczenia, reklamacje)
              </td>
              <td className="px-4 py-2.5 text-muted-foreground">
                art. 6 ust. 1 lit. c
              </td>
            </tr>
            <tr>
              <td className="px-4 py-2.5">
                Statystyka i rozwój produktu
              </td>
              <td className="px-4 py-2.5 text-muted-foreground">
                art. 6 ust. 1 lit. f
              </td>
            </tr>
          </tbody>
        </table>
      </div>

      <h2 id="s5">5. Odbiorcy danych i podmioty przetwarzające</h2>
      <p>
        Dane mogą być powierzane zaufanym dostawcom działającym na nasze
        zlecenie (umowy powierzenia, art. 28 RODO):
      </p>
      <ul>
        <li>
          <strong>Supabase</strong>: hosting bazy danych, uwierzytelnianie,
          przechowywanie plików;
        </li>
        <li>
          <strong>Vercel</strong>: hosting aplikacji;
        </li>
        <li>
          <strong>Resend</strong>: wysyłka wiadomości e‑mail (m.in. linki
          logowania);
        </li>
        <li>
          <strong>Anthropic</strong>: przetwarzanie na potrzeby dopasowań
          (matchmaking) opartych na AI oraz asystenta AI w panelu
          organizatora (treść pytań organizatora i dane wydarzenia, np.
          agenda z imionami i nazwiskami prelegentów; bez danych osobowych
          uczestników).
        </li>
      </ul>
      <p>
        Część z tych dostawców może przetwarzać dane{" "}
        <strong>
          poza Europejskim Obszarem Gospodarczym (EOG)
        </strong>{" "}
        (np. w USA). W takim przypadku transfer odbywa się na podstawie
        odpowiednich zabezpieczeń, w szczególności standardowych klauzul
        umownych (SCC) Komisji Europejskiej.
      </p>
      <p>
        Dane mogą być udostępniane <strong>organizatorowi</strong>{" "}
        wydarzenia, w którym uczestniczy dana osoba (patrz §10), oraz, w
        zakresie zainicjowanym przez uczestnika (np. wymiana wizytówki QR),
        innym uczestnikom.
      </p>

      <h2 id="s6">6. Dopasowania (matchmaking) i profilowanie</h2>
      <p>
        W serwisie działa funkcja rekomendacji kontaktów oparta na AI: na
        podstawie danych profilu (branża, stanowisko, zainteresowania, cele)
        system proponuje osoby, z którymi warto się skontaktować, wraz z
        uzasadnieniem i propozycją pierwszego pytania.
      </p>
      <p>
        Jest to forma <strong>profilowania</strong>, które{" "}
        <strong>nie wywołuje skutków prawnych</strong> ani nie wpływa
        istotnie na sytuację osoby w rozumieniu art. 22 RODO. Służy
        wyłącznie ułatwieniu networkingu. Uczestnik może ukryć swój profil w
        rekomendacjach (ustawienie widoczności w networkingu).
      </p>

      <h2 id="s7">7. Okres przechowywania</h2>
      <p>Dane przechowujemy przez czas niezbędny do realizacji celów:</p>
      <ul>
        <li>
          dane konta i profilu: do czasu usunięcia konta/danych lub
          zakończenia korzystania z serwisu;
        </li>
        <li>
          dane związane z wydarzeniem: przez czas trwania wydarzenia i do
          12 miesięcy po jego zakończeniu;
        </li>
        <li>
          dane z formularza kontaktowego: przez czas obsługi zapytania, a po
          jego zamknięciu przez 12 miesięcy, po czym usuwamy je automatycznie;
          a wcześniej na Twoje żądanie. Jeśli dojdzie do zawarcia umowy, dane
          potrzebne do jej realizacji przechowujemy przez okres jej
          obowiązywania i przedawnienia roszczeń;
        </li>
        <li>
          dane do faktury podane przy rejestracji: usuwamy je, gdy uczestnik
          odwoła rezerwację bez opłaty; w pozostałych przypadkach tak jak dane
          związane z wydarzeniem, a po wystawieniu faktury jak dane
          rozliczeniowe;
        </li>
        <li>
          dane rozliczeniowe: przez okres wymagany przepisami prawa;
        </li>
        <li>
          logi techniczne: przez okres niezbędny dla bezpieczeństwa.
        </li>
      </ul>

      <h2 id="s8">8. Pliki cookies</h2>
      <p>
        Serwis wykorzystuje pliki cookies i podobne technologie:{" "}
        <strong>niezbędne</strong> (sesja, logowanie, bezpieczeństwo) oraz
        (jeśli dotyczy) <strong>statystyczne/analityczne</strong>. Cookies
        niezbędne są konieczne do działania serwisu; pozostałe wymagają
        zgody, którą można wycofać.
      </p>
      <p>
        <strong>Statystyki stron wydarzeń.</strong> Organizator widzi
        zbiorcze statystyki odwiedzin strony swojego wydarzenia (liczba
        odsłon, źródło wejścia, rodzaj urządzenia, rejestracje). Nie używamy
        do tego plików cookies ani zewnętrznych narzędzi analitycznych. Nie
        zapisujemy adresu IP ani danych przeglądarki: służą one wyłącznie do
        utworzenia skrótu, który zmienia się każdego dnia i nie pozwala
        rozpoznać osoby. Pomijamy przeglądarki z włączonym sygnałem „Do Not
        Track” lub Global Privacy Control.
      </p>

      <h2 id="s9">9. Prawa osób, których dane dotyczą</h2>
      <p>
        Przysługuje Ci prawo do: dostępu do danych, sprostowania, usunięcia
        („prawo do bycia zapomnianym”), ograniczenia przetwarzania,
        przenoszenia danych, wniesienia sprzeciwu, a także (w zakresie, w
        jakim przetwarzanie odbywa się na podstawie zgody) jej wycofania w
        dowolnym momencie (bez wpływu na zgodność z prawem przetwarzania
        sprzed wycofania).
      </p>
      <p>
        Masz również prawo wniesienia skargi do organu nadzorczego, czyli{" "}
        <strong>
          Prezesa Urzędu Ochrony Danych Osobowych (PUODO)
        </strong>
        , ul. Stawki 2, 00‑193 Warszawa.
      </p>
      <p>
        W celu realizacji praw skontaktuj się z Administratorem:{" "}
        <strong>kontakt@eventro.pl</strong>.
      </p>

      <h2 id="s10">10. Rola organizatora i operatora (podział ról)</h2>
      <p>
        W modelu, w którym Operator (Employer Branding Solutions Sp. z o.o.)
        udostępnia platformę, a niezależny <strong>organizator</strong>{" "}
        prowadzi własne wydarzenie:
      </p>
      <ul>
        <li>
          w odniesieniu do danych uczestników danego wydarzenia{" "}
          <strong>administratorem może być organizator</strong>, a Operator
          działać jako{" "}
          <strong>podmiot przetwarzający</strong> (na podstawie umowy
          powierzenia);
        </li>
        <li>
          w odniesieniu do danych kont, rozliczeń i rozwoju produktu{" "}
          <strong>administratorem jest Operator</strong>.
        </li>
      </ul>
      <p>
        W okresie pilotażu, w którym wydarzenie prowadzi bezpośrednio
        Operator, administratorem jest Operator.
      </p>

      <h2 id="s11">11. Zmiany polityki</h2>
      <p>
        Polityka może być aktualizowana. O istotnych zmianach poinformujemy
        w serwisie lub e‑mailem. Data ostatniej aktualizacji jest wskazana
        na początku dokumentu.
      </p>
    </LegalShell>
  );
}
