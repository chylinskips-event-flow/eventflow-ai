"use client";

import { useState, useTransition } from "react";
import { Button } from "@/components/ui/button";
import { acceptTeamInvitation, sendTeamInviteLoginLink, type TeamInviteState } from "./actions";

export function InviteLoginButton({ token }: { token: string }) {
  const [state, setState] = useState<TeamInviteState>({ status: "idle" });
  const [isPending, startTransition] = useTransition();
  if (state.status === "sent") {
    return (
      <p role="status" className="mt-2 rounded-xl bg-emerald-50 px-3 py-2 font-medium text-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-300">
        Link wysłany. Sprawdź skrzynkę (także spam).
      </p>
    );
  }
  return (
    <div className="mt-2 flex flex-col gap-2">
      <Button size="lg" disabled={isPending} onClick={() => startTransition(async () => setState(await sendTeamInviteLoginLink(token)))}>
        {isPending ? "Wysyłanie..." : "Wyślij link logowania"}
      </Button>
      {state.status === "error" && (
        <p role="alert" className="text-destructive">
          {state.message}
        </p>
      )}
    </div>
  );
}

export function AcceptInviteButton({ token }: { token: string }) {
  const [state, setState] = useState<TeamInviteState>({ status: "idle" });
  const [isPending, startTransition] = useTransition();
  return (
    <div className="mt-2 flex flex-col gap-2">
      <Button
        size="lg"
        disabled={isPending}
        onClick={() => startTransition(async () => setState((await acceptTeamInvitation(token)) ?? { status: "idle" }))}
      >
        {isPending ? "Dołączanie..." : "Dołącz do zespołu"}
      </Button>
      {state.status === "error" && (
        <p role="alert" className="text-destructive">
          {state.message}
        </p>
      )}
    </div>
  );
}
