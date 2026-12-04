"use client";

import { useState, useTransition } from "react";
import { BADGE_AVATAR_LABELS, type BadgeAvatar } from "@/lib/attendee-fields";
import { cn } from "@/lib/utils";
import { setEventBadgeAvatar } from "../actions";

/** Zdjęcie / inicjały na identyfikatorze — zapis od razu po wyborze. */
export function BadgeAvatarSetting({
  eventId,
  value,
  onChange,
}: {
  eventId: string;
  value: BadgeAvatar;
  onChange: (v: BadgeAvatar) => void;
}) {
  const [pending, startTransition] = useTransition();
  const [status, setStatus] = useState<{ ok: boolean; text: string } | null>(null);

  function choose(next: BadgeAvatar) {
    const previous = value;
    onChange(next);
    setStatus(null);
    startTransition(async () => {
      const res = await setEventBadgeAvatar(eventId, next);
      if (res.status === "error") {
        onChange(previous);
        setStatus({ ok: false, text: res.message ?? "Nie udało się zapisać." });
      } else setStatus({ ok: true, text: "Zapisano." });
    });
  }

  return (
    <fieldset className="flex flex-col gap-2" disabled={pending}>
      <legend className="sr-only">Zdjęcie na identyfikatorze</legend>
      {(Object.keys(BADGE_AVATAR_LABELS) as BadgeAvatar[]).map((key) => (
        <label
          key={key}
          className={cn(
            "flex cursor-pointer items-center gap-2.5 rounded-lg border px-3 py-2 text-sm",
            value === key ? "border-primary bg-primary/5 font-medium" : "hover:bg-muted/50",
          )}
        >
          <input
            type="radio"
            name="badge_avatar"
            className="size-4"
            checked={value === key}
            onChange={() => choose(key)}
          />
          {BADGE_AVATAR_LABELS[key]}
        </label>
      ))}
      {status && (
        <p role="status" className={cn("text-xs", status.ok ? "text-muted-foreground" : "text-destructive")}>
          {status.text}
        </p>
      )}
    </fieldset>
  );
}
