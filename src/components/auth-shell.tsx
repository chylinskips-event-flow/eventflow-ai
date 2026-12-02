import { CalendarCheck, FolderOpen, QrCode, ScanLine, Sparkles, Store, Users } from "lucide-react";
import { Logo } from "@/components/logo";

const BRAND = {
  organizer: {
    badge: "Panel organizatora",
    headline: "Wydarzenia, które uczestnicy zapamiętają.",
    features: [
      { icon: CalendarCheck, text: "Strona wydarzenia, agenda i bilety w jednym miejscu" },
      { icon: QrCode, text: "Rejestracja i wejście na kod QR, bez kolejek" },
      { icon: Users, text: "Networking, partnerzy i grywalizacja dla uczestników" },
    ],
  },
  partner: {
    badge: "Panel partnera",
    headline: "Twoje stoisko, Twoje nowe kontakty.",
    features: [
      { icon: Store, text: "Profil firmy i oferta na stronie wydarzenia" },
      { icon: ScanLine, text: "Skan QR na stoisku i leady od uczestników" },
      { icon: FolderOpen, text: "Materiały i logistyka stoiska w jednym miejscu" },
    ],
  },
};

/**
 * Rama ekranów wejścia do panelu (logowanie, zakładanie organizacji): po lewej panel marki
 * (od lg), po prawej formularz. Na telefonie samo logo nad formularzem.
 */
export function AuthShell({
  eyebrow,
  title,
  description,
  children,
  footer,
  variant = "organizer",
}: {
  eyebrow?: string;
  title: string;
  description?: React.ReactNode;
  children: React.ReactNode;
  /** Linki pod formularzem (np. „Jesteś partnerem?”). */
  footer?: React.ReactNode;
  /** Treść panelu marki: organizator albo partner wydarzenia. */
  variant?: keyof typeof BRAND;
}) {
  const brand = BRAND[variant];
  return (
    <div className="grid min-h-screen bg-background lg:grid-cols-[minmax(0,5fr)_minmax(0,6fr)]">
      <aside
        aria-hidden="true"
        className="relative isolate hidden overflow-hidden bg-ev-sidebar p-10 text-ev-sidebar-fg lg:flex lg:flex-col lg:justify-between xl:p-14"
      >
        <div
          className="pointer-events-none absolute inset-0 -z-10"
          style={{
            background:
              "radial-gradient(60% 50% at 100% 0%, rgb(81 70 229 / 0.45), transparent 70%), radial-gradient(50% 45% at 0% 100%, rgb(24 184 165 / 0.25), transparent 70%)",
          }}
        />
        <div className="pointer-events-none absolute -right-32 -bottom-32 -z-10 size-[30rem] rounded-full border-[56px] border-white/[0.04]" />
        <Logo variant="onDark" />
        <div className="flex max-w-md flex-col gap-8">
          <div className="flex flex-col gap-3">
            <span className="inline-flex w-fit items-center gap-1.5 rounded-full bg-white/10 px-3 py-1 text-xs font-medium">
              <Sparkles className="size-3.5" /> {brand.badge}
            </span>
            <p className="text-3xl leading-tight font-bold tracking-tight xl:text-4xl">
              {brand.headline}
            </p>
          </div>
          <ul className="flex flex-col gap-4">
            {brand.features.map(({ icon: Icon, text }) => (
              <li key={text} className="flex items-center gap-3 text-sm text-ev-sidebar-fg/85">
                <span className="flex size-9 shrink-0 items-center justify-center rounded-xl bg-white/10">
                  <Icon className="size-4" />
                </span>
                {text}
              </li>
            ))}
          </ul>
        </div>
        <p className="text-xs text-ev-sidebar-muted">eventro.pl</p>
      </aside>

      <main className="flex flex-col items-center justify-center px-4 py-10 sm:px-8">
        <div className="flex w-full max-w-sm flex-col gap-8">
          <div className="lg:hidden">
            <Logo variant="adaptive" />
          </div>
          <div className="flex flex-col gap-2">
            {eyebrow && <p className="text-sm font-medium text-primary">{eyebrow}</p>}
            <h1 className="text-2xl font-bold tracking-tight sm:text-3xl">{title}</h1>
            {description && <div className="text-sm text-muted-foreground">{description}</div>}
          </div>
          {children}
          {footer && <div className="border-t pt-6 text-sm text-muted-foreground">{footer}</div>}
        </div>
      </main>
    </div>
  );
}
