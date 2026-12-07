"use server";

import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";

export async function signOut() {
  const supabase = await createClient();
  // Tylko ta przeglądarka — wylogowanie na telefonie nie kończy sesji na komputerze.
  await supabase.auth.signOut({ scope: "local" });
  redirect("/login");
}
