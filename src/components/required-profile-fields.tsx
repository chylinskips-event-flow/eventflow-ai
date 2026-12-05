"use client";

import { useState } from "react";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { GOAL_OPTIONS } from "@/lib/attendee-options";
import { ATTENDEE_FIELD_LABELS, type AttendeeField } from "@/lib/attendee-fields";
import { cn } from "@/lib/utils";

/**
 * Pola profilu, które organizator ustawił jako obowiązkowe (formularz zakupu biletu). Pokazuje
 * tylko wymagane pola, żeby nie wydłużać kasy. Stan w komponencie — nie znika po błędzie.
 */
export function RequiredProfileFields({
  required,
  interestOptions,
}: {
  required: AttendeeField[];
  interestOptions: string[];
}) {
  const [values, setValues] = useState({ company: "", job_title: "", industry: "", goal: "" });
  const [interests, setInterests] = useState<string[]>([]);
  if (required.length === 0) return null;

  const text = (field: "company" | "job_title" | "industry", autoComplete?: string) =>
    required.includes(field) && (
      <div className="space-y-1.5">
        <Label htmlFor={`co-${field}`}>{ATTENDEE_FIELD_LABELS[field]} *</Label>
        <Input
          id={`co-${field}`}
          name={field}
          required
          autoComplete={autoComplete}
          value={values[field]}
          onChange={(e) => setValues((v) => ({ ...v, [field]: e.target.value }))}
        />
      </div>
    );

  return (
    <div className="space-y-4 rounded-xl border p-4">
      <p className="text-sm text-muted-foreground">Organizator prosi też o te dane:</p>
      {text("company", "organization")}
      {text("job_title", "organization-title")}
      {text("industry")}
      {required.includes("interests") && (
        <fieldset className="space-y-2">
          <legend className="text-sm font-medium">{ATTENDEE_FIELD_LABELS.interests} *</legend>
          <div className="flex flex-wrap gap-2">
            {interestOptions.map((option) => {
              const selected = interests.includes(option);
              return (
                <button
                  key={option}
                  type="button"
                  aria-pressed={selected}
                  onClick={() =>
                    setInterests((prev) => (selected ? prev.filter((i) => i !== option) : [...prev, option]))
                  }
                  className={cn(
                    "rounded-full border px-3 py-1.5 text-sm transition-colors",
                    selected
                      ? "border-primary bg-primary text-primary-foreground"
                      : "border-input bg-background hover:border-primary/50",
                  )}
                >
                  {option}
                </button>
              );
            })}
          </div>
          {interests.map((i) => (
            <input key={i} type="hidden" name="interests" value={i} />
          ))}
        </fieldset>
      )}
      {required.includes("goal") && (
        <div className="space-y-1.5">
          <Label htmlFor="co-goal">{ATTENDEE_FIELD_LABELS.goal} *</Label>
          <select
            id="co-goal"
            name="goal"
            required
            value={values.goal}
            onChange={(e) => setValues((v) => ({ ...v, goal: e.target.value }))}
            className="flex h-9 w-full rounded-md border border-input bg-transparent px-3 py-1 text-sm shadow-sm"
          >
            <option value="">Wybierz…</option>
            {GOAL_OPTIONS.map((o) => (
              <option key={o.value} value={o.value}>
                {o.label}
              </option>
            ))}
          </select>
        </div>
      )}
    </div>
  );
}
