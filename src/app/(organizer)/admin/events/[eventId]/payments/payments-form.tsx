"use client";

import { useActionState, useTransition, useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { FormCard } from "@/components/admin-section";
import {
  savePaymentConfig,
  testP24Connection,
  type PaymentConfigState,
  type TestConnectionState,
} from "./actions";
import { CheckCircle2, AlertCircle, Loader2, KeyRound, PlugZap } from "lucide-react";

type MaskedConfig = {
  posId: string;
  merchantId: string;
  hasApiKey: boolean;
  hasCrc: boolean;
  sandbox: boolean;
  enabled: boolean;
} | null;

const initSave: PaymentConfigState = { status: "idle" };

function Result({ state }: { state: { status: string; message?: string } }) {
  if (!state.message) return null;
  const error = state.status === "error";
  return (
    <div
      role={error ? "alert" : "status"}
      className={`flex items-center gap-2 rounded-xl p-3 text-sm ${
        error
          ? "bg-destructive/10 text-destructive"
          : "bg-emerald-50 text-emerald-800 dark:bg-emerald-950/30 dark:text-emerald-300"
      }`}
    >
      {error ? <AlertCircle className="size-4 shrink-0" /> : <CheckCircle2 className="size-4 shrink-0" />}
      {state.message}
    </div>
  );
}

function SecretLabel({ htmlFor, children, isSet }: { htmlFor: string; children: React.ReactNode; isSet?: boolean }) {
  return (
    <div className="flex items-center justify-between gap-2">
      <Label htmlFor={htmlFor}>{children}</Label>
      {isSet && (
        <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2 py-0.5 text-[11px] font-medium text-emerald-700 dark:bg-emerald-950/30 dark:text-emerald-300">
          <CheckCircle2 className="size-3" aria-hidden="true" />
          Zapisany
        </span>
      )}
    </div>
  );
}

function SwitchRow({
  id,
  name,
  title,
  text,
  defaultChecked,
}: {
  id: string;
  name: string;
  title: string;
  text: string;
  defaultChecked: boolean;
}) {
  return (
    <label htmlFor={id} className="flex cursor-pointer items-center justify-between gap-4 rounded-xl bg-muted/40 p-3 sm:p-4">
      <span className="flex flex-col gap-0.5">
        <span className="text-sm font-medium">{title}</span>
        <span className="text-xs text-muted-foreground">{text}</span>
      </span>
      <Switch id={id} name={name} defaultChecked={defaultChecked} />
    </label>
  );
}

export function PaymentsForm({
  eventId,
  existing,
}: {
  eventId: string;
  existing: MaskedConfig;
}) {
  const boundSave = savePaymentConfig.bind(null, eventId);
  const [saveState, saveAction, isSaving] = useActionState(boundSave, initSave);

  const [testState, setTestState] = useState<TestConnectionState>({ status: "idle" });
  const [isTesting, startTest] = useTransition();

  function handleTest() {
    startTest(async () => {
      const result = await testP24Connection(eventId);
      setTestState(result);
    });
  }

  const keptPlaceholder = "Zostaw puste, aby nie zmieniać";

  return (
    <div className="flex flex-col gap-4">
      <form action={saveAction} className="flex flex-col gap-4">
        <FormCard title="Konto Przelewy24">
          <p className="-mt-1 text-xs text-muted-foreground">
            Identyfikatory i klucze znajdziesz w panelu Przelewy24, w danych do integracji API.
          </p>
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="p24-pos">Pos ID *</Label>
              <Input
                id="p24-pos"
                name="pos_id"
                required
                inputMode="numeric"
                defaultValue={existing?.posId ?? ""}
                placeholder="np. 123456"
              />
            </div>
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="p24-merchant">Merchant ID *</Label>
              <Input
                id="p24-merchant"
                name="merchant_id"
                required
                inputMode="numeric"
                defaultValue={existing?.merchantId ?? ""}
                placeholder="np. 123456"
              />
            </div>
          </div>
        </FormCard>

        <FormCard title="Klucze">
          <div className="flex items-start gap-2 text-xs text-muted-foreground">
            <KeyRound className="mt-0.5 size-3.5 shrink-0" aria-hidden="true" />
            Klucze są szyfrowane i nigdy nie wracają w odpowiedzi serwera. Po zapisie zobaczysz tylko, że są ustawione.
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="flex flex-col gap-1.5">
              <SecretLabel htmlFor="p24-apikey" isSet={existing?.hasApiKey}>Klucz API</SecretLabel>
              <Input
                id="p24-apikey"
                name="api_key"
                type="password"
                autoComplete="new-password"
                placeholder={existing?.hasApiKey ? keptPlaceholder : "Klucz API z panelu P24"}
              />
            </div>
            <div className="flex flex-col gap-1.5">
              <SecretLabel htmlFor="p24-crc" isSet={existing?.hasCrc}>Klucz CRC</SecretLabel>
              <Input
                id="p24-crc"
                name="crc"
                type="password"
                autoComplete="new-password"
                placeholder={existing?.hasCrc ? keptPlaceholder : "Klucz CRC z panelu P24"}
              />
            </div>
          </div>
        </FormCard>

        <FormCard title="Tryb działania">
          <SwitchRow
            id="p24-sandbox"
            name="sandbox"
            title="Tryb Sandbox"
            text="Transakcje testowe w sandbox.przelewy24.pl, bez prawdziwych pieniędzy."
            defaultChecked={existing?.sandbox ?? true}
          />
          <SwitchRow
            id="p24-enabled"
            name="enabled"
            title="Włącz płatności"
            text="Kupujący mogą płacić online za płatne bilety."
            defaultChecked={existing?.enabled ?? false}
          />
        </FormCard>

        <Result state={saveState} />

        <Button type="submit" disabled={isSaving} className="self-start">
          {isSaving && <Loader2 className="size-4 animate-spin" />}
          Zapisz konfigurację
        </Button>
      </form>

      {/* Test połączenia — tylko gdy konfiguracja istnieje */}
      {existing && (
        <section className="flex flex-col gap-3 rounded-2xl border bg-card p-4 shadow-xs sm:p-5">
          <div className="flex flex-wrap items-center gap-3">
            <span className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-primary/10 text-primary" aria-hidden="true">
              <PlugZap className="size-5" />
            </span>
            <div className="min-w-0 flex-1 basis-48">
              <h2 className="text-sm font-semibold">Test połączenia</h2>
              <p className="text-xs text-muted-foreground">Sprawdza, czy zapisane dane są poprawne (zapytanie testAccess do P24).</p>
            </div>
            <Button type="button" variant="outline" disabled={isTesting} onClick={handleTest} className="max-sm:w-full">
              {isTesting && <Loader2 className="size-4 animate-spin" />}
              Testuj połączenie P24
            </Button>
          </div>
          <Result state={testState} />
        </section>
      )}
    </div>
  );
}
