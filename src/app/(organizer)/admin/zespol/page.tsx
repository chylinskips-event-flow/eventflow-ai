import Link from "next/link";
import { redirect } from "next/navigation";
import { ChevronLeft, UsersRound } from "lucide-react";
import { getOwnOrganization } from "@/lib/organizations";
import { getCurrentAuthUser } from "@/lib/auth-user";
import { listOrgEventOptions, listTeam } from "@/lib/team";
import { OrganizerTopBar } from "../organizer-top-bar";
import { TeamPanel } from "./team-panel";

export const metadata = { title: "Zespół" };

/** Zespół organizacji: zaproszenia i role. Tylko właściciel. */
export default async function TeamPage() {
  const [organization, user] = await Promise.all([getOwnOrganization("owner"), getCurrentAuthUser()]);
  if (!organization || !user) redirect("/admin");
  const [{ members, invitations }, events] = await Promise.all([listTeam(organization.id), listOrgEventOptions(organization.id)]);

  return (
    <div className="flex min-h-screen flex-col bg-muted/30">
      <OrganizerTopBar email={user.email} />
      <main className="mx-auto flex w-full max-w-3xl flex-1 flex-col gap-6 px-4 py-6 sm:px-6 sm:py-8">
        <div className="flex flex-col gap-3">
          <Link
            href="/admin"
            className="inline-flex w-fit items-center gap-1 rounded-md text-sm text-muted-foreground transition-colors hover:text-foreground"
          >
            <ChevronLeft className="size-4" aria-hidden="true" />
            Twoje wydarzenia
          </Link>
          <div className="flex items-start gap-3">
            <span className="mt-0.5 flex size-10 shrink-0 items-center justify-center rounded-xl bg-primary/10 text-primary">
              <UsersRound className="size-5" aria-hidden="true" />
            </span>
            <div className="min-w-0">
              <h1 className="text-2xl font-bold tracking-tight">Zespół</h1>
              <p className="mt-1 text-sm text-muted-foreground">
                Zaproś współpracowników do organizacji {organization.name}. Każdy loguje się własnym adresem e-mail.
              </p>
            </div>
          </div>
        </div>

        <TeamPanel ownerEmail={user.email} members={members} invitations={invitations} events={events} />
      </main>
    </div>
  );
}
