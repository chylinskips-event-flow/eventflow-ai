"use client";

import { useState, useTransition } from "react";
import { Button } from "@/components/ui/button";
import { sendInviteLoginLink, type InviteLoginState } from "./actions";

export function InviteLoginButton({ token }: { token: string }) {
  const [state, setState] = useState<InviteLoginState>({ status: "idle" });
  const [isPending, startTransition] = useTransition();
  if (state.status === "sent") {
    return <p role="status" className="mt-2 rounded-xl bg-emerald-50 px-3 py-2 font-medium text-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-300">Link wysłany — sprawdź skrzynkę (także spam).</p>;
  }
  return (
    <div className="mt-2 flex flex-col gap-2">
      <Button
        size="lg"
        disabled={isPending}
        onClick={() => startTransition(async () => setState(await sendInviteLoginLink(token)))}
      >
        {isPending ? "Wysyłanie…" : "Wyślij link logowania"}
      </Button>
      {state.status === "error" && <p className="text-destructive">{state.message}</p>}
    </div>
  );
}
