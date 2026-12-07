import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { getOwnOrganization } from "@/lib/organizations";
import { OrganizerTopBar } from "../../organizer-top-bar";
import { NewEventForm } from "./form";

export default async function NewEventPage() {
  const [supabase, organization] = await Promise.all([createClient(), getOwnOrganization()]);
  // Nowe wydarzenia: właściciel albo organizator z dostępem do wszystkich wydarzeń.
  if (!organization) redirect("/admin");
  const {
    data: { user },
  } = await supabase.auth.getUser();
  return (
    <div className="flex min-h-screen flex-col bg-muted/30">
      <OrganizerTopBar email={user?.email} />
      <NewEventForm />
    </div>
  );
}
