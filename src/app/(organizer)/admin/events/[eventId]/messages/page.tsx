import { redirect } from "next/navigation";
import { Megaphone } from "lucide-react";
import { PageShell } from "@/components/page-shell";
import { getOwnEvent } from "@/lib/events";
import {
  DEFAULT_TEMPLATES,
  buildStructuredHtml,
  type MessageTemplateType,
} from "@/lib/message-templates";
import { createClient } from "@/lib/supabase/server";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent } from "@/components/ui/card";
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
}[] = [
  { type: "registration_confirmed", label: "Potwierdzenie rejestracji", channel: "Email" },
  { type: "registration_pending",   label: "Zgłoszenie – oczekiwanie",  channel: "Email" },
  { type: "registration_approved",  label: "Zatwierdzenie rejestracji", channel: "Email" },
  { type: "registration_rejected",  label: "Odrzucenie rejestracji",    channel: "Email" },
  { type: "welcome_approved",       label: "Strona potwierdzenia",      channel: "UI"    },
  { type: "welcome_pending",        label: "Strona oczekiwania",        channel: "UI"    },
];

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

      <div className="flex flex-col gap-2">
        {TEMPLATE_META.map(({ type, label, channel }) => {
          const custom = customMap.get(type);
          const isCustom = !!custom;
          const def = DEFAULT_TEMPLATES[type];

          const currentSubject = custom?.subject ?? def.subject;
          const currentBodyMode =
            (custom?.body_mode as "structured" | "html") ?? "structured";
          const currentBodyHeading = custom?.body_heading ?? def.body_heading;
          const currentBodyMain = custom?.body_main ?? def.body_main;
          const currentBodyFooter = custom?.body_footer ?? def.body_footer;
          const currentBody =
            custom?.body ??
            buildStructuredHtml(type, def.body_heading, def.body_main, def.body_footer);

          return (
            <Card key={type} className="gap-0 py-0 shadow-none">
              <CardContent className="flex items-center justify-between gap-4 px-4 py-3 sm:px-5">
                <div className="flex min-w-0 flex-1 flex-col gap-1">
                  <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                    <span className="font-medium">{label}</span>
                    <Badge variant="outline">{channel}</Badge>
                    <Badge variant={isCustom ? "success" : "secondary"}>
                      {isCustom ? "Własny" : "Domyślny"}
                    </Badge>
                  </div>
                  {currentSubject && (
                    <span className="truncate text-sm text-muted-foreground">
                      Temat: {currentSubject}
                    </span>
                  )}
                </div>

                <div className="flex shrink-0 items-center gap-2">
                  {isCustom && (
                    <DeleteTemplateButton
                      eventId={eventId}
                      templateType={type}
                    />
                  )}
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
                        Edytuj
                      </Button>
                    }
                  />
                </div>
              </CardContent>
            </Card>
          );
        })}
      </div>
    </PageShell>
  );
}
