import { ShieldOff } from "lucide-react";
import { Button } from "@/components/ui/button";
import { StatusScreen } from "@/components/status-screen";
import { signOutPartner } from "./actions";

/** Konto partnera, którego każdy dostęp unieważnił organizator (revoked_at). */
export function PartnerAccessRevoked({ email }: { email: string }) {
  return (
    <StatusScreen
      icon={ShieldOff}
      tone="danger"
      title="Dostęp do panelu partnera został cofnięty"
      actions={
        <form action={signOutPartner} className="flex flex-col">
          <Button type="submit" variant="outline" size="lg">Wyloguj</Button>
        </form>
      }
      note={email ? <>Zalogowano jako {email}.</> : undefined}
    >
      <p>Skontaktuj się z organizatorem wydarzenia.</p>
    </StatusScreen>
  );
}
