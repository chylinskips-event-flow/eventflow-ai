"use client";

import { useActionState } from "react";
import { Button } from "@/components/ui/button";
import { OAUTH_PROVIDERS, type OAuthProvider } from "@/lib/oauth-providers";
import { signInWithOAuthProvider, type OAuthState } from "./actions";

const initial: OAuthState = { status: "idle" };

function GoogleMark() {
  return (
    <svg viewBox="0 0 24 24" className="size-5" aria-hidden="true">
      <path fill="#4285F4" d="M23.5 12.27c0-.85-.08-1.67-.22-2.45H12v4.64h6.45a5.52 5.52 0 0 1-2.39 3.62v3h3.87c2.26-2.09 3.57-5.17 3.57-8.81Z" />
      <path fill="#34A853" d="M12 24c3.24 0 5.96-1.07 7.94-2.91l-3.87-3c-1.07.72-2.45 1.15-4.07 1.15-3.13 0-5.78-2.11-6.73-4.95H1.27v3.1A11.99 11.99 0 0 0 12 24Z" />
      <path fill="#FBBC05" d="M5.27 14.29A7.2 7.2 0 0 1 4.9 12c0-.8.14-1.57.38-2.29v-3.1H1.27A11.99 11.99 0 0 0 0 12c0 1.94.46 3.77 1.27 5.39l4-3.1Z" />
      <path fill="#EA4335" d="M12 4.77c1.76 0 3.34.61 4.59 1.8l3.43-3.43C17.95 1.19 15.24 0 12 0 7.31 0 3.26 2.69 1.27 6.61l4 3.1C6.22 6.88 8.87 4.77 12 4.77Z" />
    </svg>
  );
}

function MicrosoftMark() {
  return (
    <svg viewBox="0 0 24 24" className="size-5" aria-hidden="true">
      <path fill="#F25022" d="M1 1h10.5v10.5H1z" />
      <path fill="#7FBA00" d="M12.5 1H23v10.5H12.5z" />
      <path fill="#00A4EF" d="M1 12.5h10.5V23H1z" />
      <path fill="#FFB900" d="M12.5 12.5H23V23H12.5z" />
    </svg>
  );
}

const MARKS: Record<OAuthProvider, () => React.ReactElement> = { google: GoogleMark, azure: MicrosoftMark };

/** Przyciski „Kontynuuj z Google / Microsoft” (tylko włączeni dostawcy). */
export function OAuthButtons({ providers, plan }: { providers: OAuthProvider[]; plan: string | null }) {
  const [state, formAction, pending] = useActionState(signInWithOAuthProvider, initial);
  if (!providers.length) return null;
  return (
    <form action={formAction} className="flex flex-col gap-2.5">
      {plan && <input type="hidden" name="plan" value={plan} />}
      {providers.map((provider) => {
        const Mark = MARKS[provider];
        return (
          <Button
            key={provider}
            type="submit"
            name="provider"
            value={provider}
            variant="outline"
            size="lg"
            disabled={pending}
            className="h-11 justify-center gap-2.5"
          >
            <Mark />
            Kontynuuj z {OAUTH_PROVIDERS[provider].label}
          </Button>
        );
      })}
      {state.status === "error" && (
        <p role="alert" className="text-sm text-destructive">
          {state.message}
        </p>
      )}
    </form>
  );
}
