import type { Speaker } from "@/lib/speakers";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { SpeakerBio } from "./speaker-bio";

/**
 * Siatka prelegentów: 2 kolumny na telefonie, 3 na komputerze. Bez zdjęcia — inicjały
 * na tle w kolorze organizatora, żeby karta nie wyglądała na pustą.
 */
export function SpeakerList({ speakers }: { speakers: Speaker[] }) {
  return (
    <ul className="grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-3">
      {speakers.map((speaker) => {
        const fullName = [speaker.first_name, speaker.last_name].filter(Boolean).join(" ");
        const initials = [speaker.first_name?.[0], speaker.last_name?.[0]].filter(Boolean).join("");

        return (
          <li
            key={speaker.id}
            data-ev-card="" className="flex flex-col items-center gap-3 rounded-2xl border bg-card p-4 text-center shadow-sm sm:p-6"
          >
            <Avatar className="size-20 ring-4 ring-primary/10 sm:size-24">
              {speaker.photo_url && (
                <AvatarImage src={speaker.photo_url} alt={fullName} className="object-cover" />
              )}
              <AvatarFallback className="bg-gradient-to-br from-primary/20 to-primary/5 text-xl font-semibold text-primary sm:text-2xl">
                {initials || "?"}
              </AvatarFallback>
            </Avatar>
            <div className="flex min-w-0 flex-col gap-0.5">
              <span className="font-semibold leading-snug">{fullName}</span>
              {speaker.company && (
                <span className="text-sm text-muted-foreground">{speaker.company}</span>
              )}
            </div>
            {speaker.bio && <SpeakerBio bio={speaker.bio} />}
          </li>
        );
      })}
    </ul>
  );
}
