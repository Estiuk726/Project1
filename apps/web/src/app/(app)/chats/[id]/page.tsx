'use client';

import { useParams, useRouter } from 'next/navigation';
import { useCallback, useEffect, useRef, useState, type SyntheticEvent } from 'react';
import { Avatar, BackLink, ErrorText, Icon } from '../../../../components/ui';
import { api } from '../../../../lib/api';
import type { ConversationSummary, Message } from '../../../../lib/types';

interface Page {
  messages: Message[];
  nextCursor: string | null;
  open: boolean;
}

/** PRD 7.1 screen 7: text messages, a one-time safety tip, block in the menu. */
export default function ChatPage() {
  const { id } = useParams<{ id: string }>();
  const router = useRouter();
  const [summary, setSummary] = useState<ConversationSummary | null>(null);
  const [messages, setMessages] = useState<Message[]>([]);
  const [cursor, setCursor] = useState<string | null>(null);
  const [open, setOpen] = useState(true);
  const [draft, setDraft] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [tipSeen, setTipSeen] = useState(true);
  const bottom = useRef<HTMLDivElement>(null);

  const refresh = useCallback(async () => {
    const result = await api<Page>(`/conversations/${id}/messages`);
    if (!result.ok) {
      setError(result.message);
      return;
    }
    // Newest first from the API; keep any older pages already loaded.
    setMessages((current) => {
      const fresh = [...result.data.messages].reverse();
      const known = new Set(fresh.map((m) => m.id));
      return [...current.filter((m) => !known.has(m.id)), ...fresh].sort((a, b) =>
        a.createdAt.localeCompare(b.createdAt),
      );
    });
    setCursor((c) => c ?? result.data.nextCursor);
    setOpen(result.data.open);
  }, [id]);

  useEffect(() => {
    setTipSeen(localStorage.getItem('fm_safety_tip') === '1');
    void api<{ conversations: ConversationSummary[] }>('/conversations').then((r) => {
      if (r.ok) setSummary(r.data.conversations.find((c) => c.id === id) ?? null);
    });
    void refresh();
    const timer = setInterval(() => void refresh(), 4000);
    return () => {
      clearInterval(timer);
    };
  }, [id, refresh]);

  useEffect(() => {
    bottom.current?.scrollIntoView({ block: 'end' });
  }, [messages.length]);

  async function older() {
    if (!cursor) return;
    const result = await api<Page>(
      `/conversations/${id}/messages?before=${encodeURIComponent(cursor)}`,
    );
    if (!result.ok) return;
    setMessages((current) => [...[...result.data.messages].reverse(), ...current]);
    setCursor(result.data.nextCursor);
  }

  async function send(event: SyntheticEvent<HTMLFormElement>) {
    event.preventDefault();
    const body = draft.trim();
    if (!body) return;
    const clientMessageId = crypto.randomUUID();
    setDraft('');
    setError(null);
    // Retries reuse the same clientMessageId, so a flaky network never sends twice.
    for (let attempt = 0; attempt < 3; attempt++) {
      const result = await api<{ message: Message }>(`/conversations/${id}/messages`, {
        body: { clientMessageId, body },
      });
      if (result.ok) {
        setMessages((current) =>
          current.some((m) => m.id === result.data.message.id)
            ? current
            : [...current, result.data.message],
        );
        return;
      }
      if (result.status !== 0) {
        setError(result.message);
        setDraft(body);
        return;
      }
    }
    setError('Not sent. Check your connection.');
    setDraft(body);
  }

  async function block() {
    if (!summary) return;
    if (
      !window.confirm(`Block ${summary.other.displayName}? This chat will close for both of you.`)
    ) {
      return;
    }
    const result = await api('/blocks', { body: { userId: summary.other.userId } });
    if (result.ok) router.replace('/chats');
    else setError(result.message);
  }

  return (
    <main className="screen stack">
      <div className="spread">
        <BackLink href="/chats" label="Chats" />
        <button className="btn btn-danger" onClick={() => void block()} disabled={!summary}>
          Block
        </button>
      </div>
      {summary ? (
        <div className="row">
          <Avatar name={summary.other.displayName} id={summary.other.userId} />
          <div>
            <p className="title">{summary.other.displayName}</p>
            {summary.flightLabel ? (
              <p className="caption" style={{ margin: 0 }}>
                Met on {summary.flightLabel}
              </p>
            ) : null}
          </div>
        </div>
      ) : null}
      {!tipSeen ? (
        <div className="banner row" style={{ alignItems: 'flex-start' }}>
          <Icon name="shield" size={20} />
          <div style={{ flex: 1 }}>
            Meeting up? Stay in public airside or terminal areas, tell someone your plans, and
            remember cabin crew and airport staff can help.
          </div>
          <button
            className="btn btn-ghost btn-small"
            onClick={() => {
              localStorage.setItem('fm_safety_tip', '1');
              setTipSeen(true);
            }}
          >
            OK
          </button>
        </div>
      ) : null}
      {cursor ? (
        <button className="btn btn-ghost" onClick={() => void older()}>
          Load earlier messages
        </button>
      ) : null}
      <ErrorText message={error} />
      <div className="bubbles">
        {messages.map((m) => (
          <div key={m.id} className={`bubble ${m.fromMe ? 'bubble-me' : 'bubble-them'}`}>
            {m.body}
          </div>
        ))}
        <div ref={bottom} />
      </div>
      {open ? (
        <form className="composer" onSubmit={(e) => void send(e)}>
          <label
            htmlFor="composer"
            className="caption"
            style={{ position: 'absolute', left: -9999 }}
          >
            Message
          </label>
          <input
            id="composer"
            value={draft}
            maxLength={2000}
            placeholder="Message"
            autoComplete="off"
            onChange={(e) => {
              setDraft(e.target.value);
            }}
          />
          <button className="icon-btn" aria-label="Send" disabled={!draft.trim()}>
            <Icon name="send" />
          </button>
        </form>
      ) : (
        <p className="banner">This conversation is closed.</p>
      )}
    </main>
  );
}
