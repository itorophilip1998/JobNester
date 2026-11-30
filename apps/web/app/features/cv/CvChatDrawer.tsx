"use client";
import { useState } from "react";
import { MessageSquare, Send, Sparkles, X } from "lucide-react";
import type { Portfolio } from "@jobnester/core";
import { Button } from "../../ui/primitives";
import { apiFetch } from "../../api-client";

const API = process.env.NEXT_PUBLIC_API_URL?.replace(/\/$/, "") || "";
const DEMO = !API;

type Msg = { role: "user" | "assistant"; text: string };

export function CvChatDrawer({
  open,
  onClose,
  onPatched,
}: {
  open: boolean;
  onClose: () => void;
  onPatched: (draft: Portfolio) => void;
}) {
  const [messages, setMessages] = useState<Msg[]>([
    {
      role: "assistant",
      text: "Tell me what’s missing — email, headline, education, a project URL — and I’ll patch your Master CV. I won’t invent career facts.",
    },
  ]);
  const [input, setInput] = useState("");
  const [busy, setBusy] = useState(false);

  if (!open) return null;

  async function send() {
    const message = input.trim();
    if (!message || busy) return;
    setInput("");
    setMessages((m) => [...m, { role: "user", text: message }]);
    setBusy(true);
    try {
      if (DEMO) {
        setMessages((m) => [
          ...m,
          {
            role: "assistant",
            text: "Chat updates require the live API. In demo, edit fields directly in the studio.",
          },
        ]);
        return;
      }
      const r = await apiFetch(`${API}/api/cv/chat`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ message, apply: true }),
      });
      const body = await r.json();
      if (!r.ok) throw Error(body.message || "Chat failed");
      setMessages((m) => [
        ...m,
        { role: "assistant", text: body.reply || "Updated." },
      ]);
      if (body.draft) onPatched(body.draft as Portfolio);
    } catch (e) {
      setMessages((m) => [
        ...m,
        { role: "assistant", text: (e as Error).message },
      ]);
    } finally {
      setBusy(false);
    }
  }

  return (
    <aside className="cv-chat-drawer" aria-label="CV assistant">
      <div className="cv-chat-head">
        <div>
          <strong>
            <Sparkles size={14} /> CV assistant
          </strong>
          <p>Fill gaps without overtyping every field.</p>
        </div>
        <button type="button" className="icon-btn" aria-label="Close chat" onClick={onClose}>
          <X size={16} />
        </button>
      </div>
      <div className="cv-chat-messages">
        {messages.map((m, i) => (
          <div key={i} className={`cv-chat-bubble ${m.role}`}>
            {m.role === "assistant" && <MessageSquare size={12} />}
            <p>{m.text}</p>
          </div>
        ))}
      </div>
      <div className="cv-chat-compose">
        <textarea
          rows={2}
          value={input}
          placeholder="e.g. My email is you@example.com"
          onChange={(e) => setInput(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.shiftKey) {
              e.preventDefault();
              void send();
            }
          }}
        />
        <Button small disabled={busy || !input.trim()} onClick={() => void send()}>
          <Send size={13} />
          Send
        </Button>
      </div>
    </aside>
  );
}
