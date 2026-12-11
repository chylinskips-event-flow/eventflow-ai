// Dane do testów obciążenia w LOKALNEJ bazie: organizacja, wydarzenie trwające teraz
// z sesją na żywo (Q&A + otwarta ankieta), 500+ zatwierdzonych uczestników, wydarzenie
// do rejestracji przez formularz i wydarzenie z biletami o małej puli.
// Użycie: node loadtest/seed.mjs [--attendees 600]
import { admin, must, parseArgs, saveState } from "./lib.mjs";

const args = parseArgs(process.argv.slice(2));
const N = Number(args.attendees ?? 600);
const db = admin();
const at = (minFromNow) => new Date(Date.now() + minFromNow * 60_000).toISOString();
const stamp = Date.now().toString(36);

const user = await must("organizator", db.auth.admin.createUser({ email: `lt-${stamp}@load.test`, email_confirm: true }));
const org = await must(
  "organizacja",
  db.from("organizations").insert({ name: "Load Test Org", slug: `lt-org-${stamp}`, owner_user_id: user.user.id, billing_email: `lt-${stamp}@load.test` }).select("id").single(),
);

const base = {
  organization_id: org.id,
  timezone: "Europe/Warsaw",
  location: "Łódź, Hala Testowa",
  room_names: ["Sala A", "Sala B"],
  gamification_enabled: true,
  requires_approval: false,
};
const ev = (slug, name, extra) =>
  must(`wydarzenie ${slug}`, db.from("events").insert({ ...base, slug, name, ...extra }).select("id, slug").single());

const live = await ev(`lt-konf-${stamp}`, "Konferencja testowa (obciążenie)", {
  status: "published",
  starts_at: at(-120),
  ends_at: at(24 * 60),
  reception_token: crypto.randomUUID(),
});
const reg = await ev(`lt-rej-${stamp}`, "Rejestracja testowa (obciążenie)", { status: "published", starts_at: at(7 * 24 * 60), ends_at: at(7 * 24 * 60 + 480) });
const tix = await ev(`lt-bil-${stamp}`, "Bilety testowe (wyścig)", { status: "published", starts_at: at(7 * 24 * 60), ends_at: at(7 * 24 * 60 + 480) });

const { data: liveFull } = await db.from("events").select("reception_token").eq("id", live.id).single();

const speakers = await must(
  "prelegenci",
  db.from("speakers").insert([
    { event_id: live.id, first_name: "Anna", last_name: "Testowa", company: "Firma A" },
    { event_id: live.id, first_name: "Piotr", last_name: "Próbny", company: "Firma B" },
  ]).select("id"),
);
const sessions = await must(
  "sesje",
  db.from("sessions").insert([
    { event_id: live.id, title: "Sesja główna na żywo", room: "Sala A", starts_at: at(-30), ends_at: at(90) },
    { event_id: live.id, title: "Warsztat popołudniowy", room: "Sala B", starts_at: at(120), ends_at: at(180) },
    { event_id: live.id, title: "Panel zamykający", room: "Sala A", starts_at: at(200), ends_at: at(260) },
  ]).select("id, qa_present_token"),
);
await must("prelegenci sesji", db.from("session_speakers").insert(sessions.map((s, i) => ({ session_id: s.id, speaker_id: speakers[i % 2].id }))).select("session_id"));

const rows = Array.from({ length: N }, (_, i) => ({
  event_id: live.id,
  first_name: `Uczestnik${i}`,
  last_name: "Obciążeniowy",
  email: `u${i}-${stamp}@load.test`,
  status: "approved",
  company: `Firma ${i % 40}`,
}));
const attendees = [];
for (let i = 0; i < rows.length; i += 200) {
  attendees.push(...(await must("uczestnicy", db.from("attendees").insert(rows.slice(i, i + 200)).select("id, qr_code_token, check_in_token"))));
}

// 40 pytań od różnych osób (zwykły stan sesji, którą odświeża sala)
const questions = await must(
  "pytania",
  db.from("questions").insert(
    Array.from({ length: 40 }, (_, i) => ({ session_id: sessions[0].id, attendee_id: attendees[i].id, content: `Pytanie testowe numer ${i} o przyszłość branży?`, status: "pending" })),
  ).select("id"),
);
const options = [
  { id: "a", label: "Tak" },
  { id: "b", label: "Nie" },
  { id: "c", label: "Nie wiem" },
  { id: "d", label: "Zależy" },
];
const poll = await must(
  "ankieta",
  db.from("polls").insert({ event_id: live.id, session_id: sessions[0].id, question: "Czy konferencja spełnia oczekiwania?", options, status: "open" }).select("id").single(),
);

const tickets = await must(
  "bilety",
  db.from("ticket_types").insert([{ event_id: tix.id, name: "Ostatnie miejsca", price: 0, quantity_total: 5 }]).select("id"),
);

saveState({
  stamp,
  orgId: org.id,
  live: { ...live, receptionToken: liveFull.reception_token, sessionId: sessions[0].id, qaToken: sessions[0].qa_present_token, pollId: poll.id, pollOptions: options.map((o) => o.id), questionIds: questions.map((q) => q.id) },
  register: reg,
  tickets: { ...tix, ticketTypeId: tickets[0].id, quantity: 5 },
  attendees: attendees.map((a) => ({ id: a.id, token: a.qr_code_token, checkIn: a.check_in_token })),
});
console.log(`[seed] OK: ${attendees.length} uczestników, wydarzenie /e/${live.slug}, sesja ${sessions[0].id}`);
