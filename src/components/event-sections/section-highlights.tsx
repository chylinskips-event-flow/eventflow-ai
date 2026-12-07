import { SectionTitle } from "./accent-text";
import {
  Star, Zap, Target, Globe, Clock, Users, Award, Check, Lightbulb,
  Shield, Heart, Trophy, Rocket, ThumbsUp,
} from "lucide-react";
import type { LucideIcon } from "lucide-react";
import type { HighlightsContent, HighlightIcon } from "@/lib/event-sections";

/** Ikony punktów (też lista z ikonami we „Własnym układzie”). */
export const ICON_MAP: Record<HighlightIcon, LucideIcon> = {
  star: Star, zap: Zap, target: Target, globe: Globe, clock: Clock,
  users: Users, award: Award, check: Check, lightbulb: Lightbulb,
  shield: Shield, heart: Heart, trophy: Trophy, rocket: Rocket, "thumbs-up": ThumbsUp,
};

export function SectionHighlights({ content, eyebrow }: { content: HighlightsContent; eyebrow?: string }) {
  if (!content.items?.length) return null;

  return (
    <section className="mx-auto w-full max-w-5xl px-4 py-10 md:py-14">
      <SectionTitle heading={content.heading} eyebrow={eyebrow} className="text-xl font-semibold" wrapperClassName="mb-6" />
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {content.items.map((item, i) => {
          const Icon = item.icon ? ICON_MAP[item.icon] : null;
          return (
            <div key={i} data-ev-card="" className="flex flex-col gap-3 rounded-xl border bg-card p-5">
              {Icon && (
                <div className="flex size-10 shrink-0 items-center justify-center rounded-full bg-primary/10 [[data-section-align=srodek]_&]:mx-auto">
                  <Icon className="size-5 text-primary" />
                </div>
              )}
              {item.badge && (
                <span className="w-fit rounded-full bg-primary/10 px-2.5 py-0.5 text-[11px] font-semibold uppercase tracking-[0.12em] text-primary [[data-section-align=srodek]_&]:mx-auto">
                  {item.badge}
                </span>
              )}
              <div>
                <p className="font-semibold leading-tight">{item.title}</p>
                {item.text && <p className="mt-1.5 text-sm text-muted-foreground">{item.text}</p>}
              </div>
            </div>
          );
        })}
      </div>
    </section>
  );
}
