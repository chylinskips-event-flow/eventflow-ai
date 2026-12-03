import { redirect } from "next/navigation";
import { Mail, Megaphone, MonitorSmartphone, Pencil } from "lucide-react";
import { PageShell } from "@/components/page-shell";
import { getOwnEvent } from "@/lib/events";
import {
  DEFAULT_TEMPLATES,
  buildStructuredHtml,
  type MessageTemplateType,
} from "@/lib/message-templates";
import { createClient } from "@/lib/supabase/server";
import { LOGO_BOX, emailTheme } from "@/lib/email/layout";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { TemplateFormDialog } from "./template-form-dialog";
import { DeleteTemplateButton } from "./delete-template-button";

type TemplateRow = {
  subject: string | null;
  body: string;
  body_mode: string;
  body_heading: string | null;
  body_main: string | null;
  body_footer: string | null;
};

const TEMPLATE_META: {
  type: MessageTemplateType;
  label: string;
  channel: "Email" | "UI";
  /** Kiedy uczestnik to dostaje / widzi. */
  when: string;
}[] = [
  { type: "registration_confirmed", label: "Potwierdzenie rejestracji", channel: "Email", when: "Po rejestracji lub opłaceniu biletu — z kodem QR" },
  { type: "registration_pending",   label: "Zgłoszenie – oczekiwanie",  channel: "Email", when: "Po zgłoszeniu, gdy rejestracja wymaga akceptacji" },
  { type: "registration_approved",  label: "Zatwierdzenie rejestracji", channel: "Email", when: "Po zatwierdzeniu zgłoszenia — z kodem QR" },
  { type: "registration_rejected",  label: "Odrzucenie rejestracji",    channel: "Email", when: "Po odrzuceniu zgłoszenia" },
  { type: "welcome_approved",       label: "Strona potwierdzenia",      channel: "UI",    when: "Ekran po udanej rejestracji" },
  { type: "welcome_pending",        label: "Strona oczekiwania",        channel: "UI",    when: "Ekran po zgłoszeniu czekającym na akceptację" },
];

const GROUPS = [
  { channel: "Email", title: "E-maile do uczestników", icon: Mail },
  { channel: "UI", title: "Ekrany po rejestracji", icon: MonitorSmartphone },
] as const;

export default async function MessagesPage({
  params,
}: {
  params: Promise<{ eventId: string }>;
}) {
  const { eventId } = await params;
  const event = await getOwnEvent(eventId);
  if (!event) redirect("/admin");

  const supabase = await createClient();
  const { data: rows } = await supabase
    .from("event_message_templates")
    .select("template_type, subject, body, body_mode, body_heading, body_main, body_footer")
    .eq("event_id", eventId);

  const theme = emailTheme(event.primary_color);
  // Podgląd w panelu: logo z publicznego adresu (w mailu idzie jako załącznik inline).
  const logo = event.logo_url ? { src: event.logo_url, height: LOGO_BOX.height, alt: event.name } : null;

  const customMap = new Map<string, TemplateRow>(
    (rows ?? []).map((r) => [
      r.template_type,
      {
        subject: r.subject,
        body: r.body,
        body_mode: r.body_mode,
        body_heading: r.body_heading,
        body_main: r.body_main,
        body_footer: r.body_footer,
      },
    ]),
  );

  return (
    <PageShell
      wide
      icon={Megaphone}
      title="Szablony komunikatów"
      description="Edytuj treść maili i komunikatów wysyłanych do uczestników. Szablony bez własnej konfiguracji używają treści domyślnych."
    >

      <div className="flex flex-col gap-6">
        {GROUPS.map((group) => (
          <section key={group.channel} className="flex flex-col gap-2" aria-labelledby={`tpl-${group.channel}`}>
            <h2 id={`tpl-${group.channel}`} className="px-1 text-sm font-semibold">
              {group.title}
            </h2>
            <ul className="flex flex-col divide-y overflow-hidden rounded-2xl border bg-card shadow-xs">
              {TEMPLATE_META.filter((m) => m.channel === group.channel).map(({ type, label, channel, when }) => {
                const custom = customMap.get(type);
                const isCustom = !!custom;
                const def = DEFAULT_TEMPLATES[type];

                const currentSubject = custom?.subject ?? def.subject;
                const currentBodyMode = (custom?.body_mode as "structured" | "html") ?? "structured";
                const currentBodyHeading = custom?.body_heading ?? def.body_heading;
                const currentBodyMain = custom?.body_main ?? def.body_main;
                const currentBodyFooter = custom?.body_footer ?? def.body_footer;
                const currentBody =
                  custom?.body ?? buildStructuredHtml(type, def.body_heading, def.body_main, def.body_footer, theme, logo);

                return (
                  <li
                    key={type}
                    data-slot="card"
                    className="flex flex-col gap-3 px-4 py-3 transition-colors hover:bg-muted/20 sm:flex-row sm:items-center sm:px-5"
                  >
                    <div className="flex min-w-0 flex-1 items-start gap-3">
                      <span
                        className={`mt-0.5 flex size-9 shrink-0 items-center justify-center rounded-xl ${
                          isCustom ? "bg-primary/10 text-primary" : "bg-muted text-muted-foreground"
                        }`}
                        aria-hidden="true"
                      >
                        <group.icon className="size-4" />
                      </span>
                      <div className="flex min-w-0 flex-1 flex-col gap-0.5">
                        <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                          <span className="font-medium">{label}</span>
                          <Badge variant={isCustom ? "success" : "secondary"}>{isCustom ? "Własny" : "Domyślny"}</Badge>
                        </div>
                        <span className="text-xs text-muted-foreground">{when}</span>
                        {currentSubject && (
                          <span className="truncate text-sm text-foreground/80">Temat: {currentSubject}</span>
                        )}
                      </div>
                    </div>

                    <div className="flex shrink-0 items-center gap-1.5 max-sm:pl-12">
                      {isCustom && <DeleteTemplateButton eventId={eventId} templateType={type} />}
                      <TemplateFormDialog
                        eventId={eventId}
                        templateType={type}
                        label={label}
                        hasSubject={channel === "Email"}
                        currentSubject={currentSubject}
                        currentBody={currentBody}
                        currentBodyMode={currentBodyMode}
                        currentBodyHeading={currentBodyHeading}
                        currentBodyMain={currentBodyMain}
                        currentBodyFooter={currentBodyFooter}
                        trigger={
                          <Button variant="outline" size="sm">
                            <Pencil className="size-4" aria-hidden="true" />
                            Edytuj
                          </Button>
                        }
                      />
                    </div>
                  </li>
                );
              })}
            </ul>
          </section>
        ))}
      </div>
    </PageShell>
  );
}
