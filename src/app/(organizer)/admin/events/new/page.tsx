import { createClient } from "@/lib/supabase/server";
import { OrganizerTopBar } from "../../organizer-top-bar";
import { NewEventForm } from "./form";

export default async function NewEventPage() {
  const supabase = await createClient();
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
