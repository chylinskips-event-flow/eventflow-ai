"use client";

import { useEffect, useRef, useState } from "react";
import { ArrowUp, Check, Copy, RotateCcw, Sparkles, Square } from "lucide-react";
import {
  ASSISTANT_LIMITS,
  ASSISTANT_SUGGESTIONS,
  parseStreamChunk,
  type AssistantMessage,
} from "@/lib/ai-assistant-core";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

type ChatMessage = AssistantMessage & { notice?: string };

const storageKey = (eventId: string) => `eventro:assistant:${eventId}`;

function readStored(eventId: string): ChatMessage[] {
  try {
    const raw = window.sessionStorage.getItem(storageKey(eventId));
    const parsed = raw ? (JSON.parse(raw) as ChatMessage[]) : [];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function writeStored(eventId: string, messages: ChatMessage[]) {
  try {
    if (messages.length) window.sessionStorage.setItem(storageKey(eventId), JSON.stringify(messages));
    else window.sessionStorage.removeItem(storageKey(eventId));
  } catch {
    // brak sessionStorage — rozmowa zostaje tylko do odświeżenia strony
  }
}

/** Historia do wysłania: tylko pełne pary pytanie–odpowiedź plus nowe pytanie. */
function historyFor(messages: ChatMessage[]): AssistantMessage[] {
  const out: AssistantMessage[] = [];
  for (const m of messages) {
    if (!m.content.trim()) continue;
    const expected = out.length % 2 === 0 ? "user" : "assistant";
    if (m.role !== expected) {
      // odpowiedź, której nie było (błąd) — wycofujemy pytanie bez odpowiedzi
      if (m.role === "user" && out.length) out.pop();
      else continue;
    }
    out.push({ role: m.role, content: m.content });
  }
  return out.slice(-(ASSISTANT_LIMITS.maxMessages - 1));
}

function CopyButton({ text }: { text: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <Button
      type="button"
      variant="ghost"
      size="sm"
      className="h-8 gap-1.5 px-2 text-xs text-muted-foreground"
      onClick={async () => {
        try {
          await navigator.clipboard.writeText(text);
          setCopied(true);
          window.setTimeout(() => setCopied(false), 2000);
        } catch {
          // schowek niedostępny — tekst można zaznaczyć ręcznie
        }
      }}
    >
      {copied ? <Check className="size-3.5" aria-hidden="true" /> : <Copy className="size-3.5" aria-hidden="true" />}
      {copied ? "Skopiowano" : "Kopiuj"}
    </Button>
  );
}

export function AssistantChat({ eventId }: { eventId: string }) {
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [input, setInput] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // Zapis do sessionStorage dopiero po odczycie — inaczej pusta lista z pierwszego renderu go skasuje.
  const [loaded, setLoaded] = useState(false);
  const abortRef = useRef<AbortController | null>(null);
  const endRef = useRef<HTMLDivElement | null>(null);
  const inputRef = useRef<HTMLTextAreaElement | null>(null);

  useEffect(() => {
    const frame = window.requestAnimationFrame(() => {
      setMessages(readStored(eventId));
      setLoaded(true);
    });
    return () => window.cancelAnimationFrame(frame);
  }, [eventId]);

  useEffect(() => {
    if (loaded && !busy) writeStored(eventId, messages);
  }, [eventId, messages, busy, loaded]);

  useEffect(() => {
    endRef.current?.scrollIntoView({ block: "end" });
  }, [messages]);

  useEffect(() => () => abortRef.current?.abort(), []);

  async function send(text: string) {
    const question = text.trim();
    if (!question || busy) return;
    if (question.length > ASSISTANT_LIMITS.maxUserChars) {
      setError(`Wiadomość jest za długa (maks. ${ASSISTANT_LIMITS.maxUserChars} znaków).`);
      return;
    }
    setError(null);
    setInput("");
    const base: ChatMessage[] = [...messages, { role: "user", content: question }];
    setMessages([...base, { role: "assistant", content: "" }]);
    setBusy(true);

    const controller = new AbortController();
    abortRef.current = controller;
    let answer = "";
    const update = (patch: Partial<ChatMessage>) =>
      setMessages([...base, { role: "assistant", content: answer, ...patch }]);

    try {
      const res = await fetch(`/admin/events/${eventId}/asystent/chat`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ messages: historyFor(base) }),
        signal: controller.signal,
      });
      if (!res.ok || !res.body) {
        const data = (await res.json().catch(() => null)) as { error?: string } | null;
        throw new Error(data?.error ?? `Nie udało się uzyskać odpowiedzi (błąd serwera ${res.status}). Spróbuj ponownie.`);
      }

      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      let buffer = "";
      for (;;) {
        const { value, done } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        const { events, rest } = parseStreamChunk(buffer);
        buffer = rest;
        for (const ev of events) {
          if (ev.type === "text") {
            answer += ev.text;
            update({});
          } else if (ev.type === "done") {
            update(ev.truncated ? { notice: "Odpowiedź została ucięta — poproś o dokończenie." } : {});
          } else if (ev.type === "refusal") {
            answer = "";
            setMessages(base);
            setError(ev.message);
          } else if (ev.type === "error") {
            throw new Error(ev.message);
          }
        }
      }
      if (!answer) setMessages(base);
    } catch (e) {
      if (controller.signal.aborted) {
        if (answer) update({ notice: "Zatrzymano." });
        else setMessages(base);
      } else {
        if (answer) update({ notice: "Odpowiedź przerwana." });
        else setMessages(base);
        setError(e instanceof Error ? e.message : "Nie udało się uzyskać odpowiedzi. Spróbuj ponownie.");
      }
    } finally {
      abortRef.current = null;
      setBusy(false);
      inputRef.current?.focus();
    }
  }

  function reset() {
    abortRef.current?.abort();
    setMessages([]);
    setError(null);
    setInput("");
    inputRef.current?.focus();
  }

  const empty = messages.length === 0;

  return (
    <section aria-label="Rozmowa z asystentem" className="flex flex-col gap-4">
      <p className="text-sm text-muted-foreground">
        Asystent zna dane tego wydarzenia (bez danych osobowych uczestników — tylko liczby) i niczego sam nie
        zmienia. Sprawdź tekst, zanim go użyjesz.
      </p>

      {empty ? (
        <div className="flex flex-col gap-3 rounded-2xl border bg-card p-5 shadow-xs">
          <p className="flex items-center gap-2 font-medium">
            <Sparkles className="size-4 text-primary" aria-hidden="true" />
            Od czego zacząć?
          </p>
          <div className="flex flex-wrap gap-2">
            {ASSISTANT_SUGGESTIONS.map((s) => (
              <Button
                key={s}
                type="button"
                variant="outline"
                size="sm"
                className="h-auto whitespace-normal py-2 text-left"
                onClick={() => send(s)}
              >
                {s}
              </Button>
            ))}
          </div>
        </div>
      ) : (
        <ol className="flex flex-col gap-4" aria-live="polite">
          {messages.map((m, i) => {
            const last = i === messages.length - 1;
            return (
              <li key={i} className={cn("flex", m.role === "user" ? "justify-end" : "justify-start")}>
                {m.role === "user" ? (
                  <div className="max-w-[85%] whitespace-pre-wrap rounded-2xl rounded-br-md bg-primary px-4 py-2.5 text-sm text-primary-foreground">
                    {m.content}
                  </div>
                ) : (
                  <div className="flex w-full max-w-[95%] flex-col gap-1 rounded-2xl rounded-bl-md border bg-card px-4 py-3 shadow-xs">
                    {m.content ? (
                      <div className="whitespace-pre-wrap break-words text-sm leading-relaxed">{m.content}</div>
                    ) : (
                      <p className="flex items-center gap-2 text-sm text-muted-foreground" role="status">
                        <span className="size-2 animate-pulse rounded-full bg-primary" aria-hidden="true" />
                        Asystent pisze…
                      </p>
                    )}
                    {m.notice && <p className="text-xs text-muted-foreground">{m.notice}</p>}
                    {m.content && !(busy && last) && (
                      <div className="-ml-2 flex">
                        <CopyButton text={m.content} />
                      </div>
                    )}
                  </div>
                )}
              </li>
            );
          })}
        </ol>
      )}
      <div ref={endRef} />

      {error && (
        <p role="alert" className="rounded-xl border border-destructive/40 bg-destructive/5 p-3 text-sm text-destructive">
          {error}
        </p>
      )}

      <form
        className="sticky bottom-0 flex flex-col gap-2 rounded-2xl border bg-background p-2 shadow-sm"
        onSubmit={(e) => {
          e.preventDefault();
          send(input);
        }}
      >
        <label htmlFor="assistant-input" className="sr-only">
          Wiadomość do asystenta
        </label>
        <textarea
          id="assistant-input"
          ref={inputRef}
          value={input}
          onChange={(e) => setInput(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
              e.preventDefault();
              send(input);
            }
          }}
          rows={2}
          maxLength={ASSISTANT_LIMITS.maxUserChars}
          placeholder="Np. napisz mail z przypomnieniem o wydarzeniu"
          className="min-h-[3.5rem] w-full resize-none bg-transparent px-2 py-1.5 text-base outline-none placeholder:text-muted-foreground sm:text-sm"
        />
        <div className="flex items-center justify-between gap-2">
          {empty ? (
            <span className="px-2 text-xs text-muted-foreground">Enter — wyślij, Shift+Enter — nowa linia</span>
          ) : (
            <Button type="button" variant="ghost" size="sm" className="gap-1.5 text-muted-foreground" onClick={reset}>
              <RotateCcw className="size-3.5" aria-hidden="true" />
              Nowa rozmowa
            </Button>
          )}
          {busy ? (
            <Button type="button" size="sm" variant="outline" className="gap-1.5" onClick={() => abortRef.current?.abort()}>
              <Square className="size-3.5" aria-hidden="true" />
              Zatrzymaj
            </Button>
          ) : (
            <Button type="submit" size="sm" className="gap-1.5" disabled={!input.trim()}>
              <ArrowUp className="size-3.5" aria-hidden="true" />
              Wyślij
            </Button>
          )}
        </div>
      </form>
    </section>
  );
}
