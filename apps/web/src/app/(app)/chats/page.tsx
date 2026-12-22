'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useCallback, useEffect, useState } from 'react';
import { Avatar, ErrorText, TabBar } from '../../../components/ui';
import { api } from '../../../lib/api';
import type { ConversationSummary, RequestItem } from '../../../lib/types';

/** PRD 7.1 screen 6: incoming requests on top, conversations below. */
export default function ChatsPage() {
  const router = useRouter();
  const [incoming, setIncoming] = useState<RequestItem[]>([]);
  const [outgoing, setOutgoing] = useState<RequestItem[]>([]);
  const [conversations, setConversations] = useState<ConversationSummary[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    const [inc, out, conv] = await Promise.all([
      api<{ requests: RequestItem[] }>('/connection-requests?direction=incoming'),
      api<{ requests: RequestItem[] }>('/connection-requests?direction=outgoing'),
      api<{ conversations: ConversationSummary[] }>('/conversations'),
    ]);
    if (inc.ok) setIncoming(inc.data.requests);
    if (out.ok) setOutgoing(out.data.requests.filter((r) => r.status === 'pending'));
    if (conv.ok) setConversations(conv.data.conversations);
    else setError(conv.message);
  }, []);

  useEffect(() => {
    void load();
    const timer = setInterval(() => void load(), 10000);
    return () => {
      clearInterval(timer);
    };
  }, [load]);

  async function respond(id: string, action: 'accept' | 'decline' | 'withdraw') {
    const result = await api<{ conversationId?: string }>(`/connection-requests/${id}/${action}`, {
      body: {},
    });
    if (!result.ok) {
      setError(result.message);
      return;
    }
    if (action === 'accept' && result.data.conversationId) {
      router.push(`/chats/${result.data.conversationId}`);
      return;
    }
    await load();
  }

  return (
    <main className="screen stack">
      <h1 className="h1">Chats</h1>
      <ErrorText message={error} />

      {incoming.length > 0 ? <h2 className="title">Requests</h2> : null}
      {incoming.map((r) => (
        <article key={r.id} className="card stack">
          <div className="row">
            <Avatar name={r.other.displayName} id={r.other.userId} />
            <div style={{ flex: 1 }}>
              <p className="title">{r.other.displayName}</p>
              <p className="caption" style={{ margin: 0 }}>
                {[r.other.homeCountry, r.flightLabel ? `On ${r.flightLabel}` : null]
                  .filter(Boolean)
                  .join(' · ')}
              </p>
            </div>
          </div>
          {r.note ? <p className="body">“{r.note}”</p> : null}
          <div className="row">
            <button
              className="btn btn-primary"
              style={{ flex: 1 }}
              onClick={() => void respond(r.id, 'accept')}
            >
              Accept
            </button>
            <button className="btn btn-tertiary" onClick={() => void respond(r.id, 'decline')}>
              Not now
            </button>
          </div>
        </article>
      ))}

      <h2 className="title">Conversations</h2>
      {conversations?.length === 0 ? (
        <p className="body muted">
          No chats yet. Say hi to someone on your flight from the Trips tab.
        </p>
      ) : null}
      {conversations?.map((c) => (
        <Link key={c.id} href={`/chats/${c.id}`} className="list-button card row">
          <Avatar name={c.other.displayName} id={c.other.userId} />
          <div style={{ flex: 1, minWidth: 0 }}>
            <div className="spread">
              <span className="title">{c.other.displayName}</span>
              {c.flightLabel ? <span className="tag">{c.flightLabel}</span> : null}
            </div>
            <p
              className="caption"
              style={{
                margin: 0,
                whiteSpace: 'nowrap',
                overflow: 'hidden',
                textOverflow: 'ellipsis',
              }}
            >
              {c.lastMessage
                ? `${c.lastMessage.fromMe ? 'You: ' : ''}${c.lastMessage.body}`
                : c.open
                  ? 'Say hello'
                  : 'Conversation closed'}
            </p>
          </div>
          {c.unread ? <span className="dot" aria-label="Unread" /> : null}
        </Link>
      ))}

      {outgoing.length > 0 ? (
        <>
          <h2 className="title">Waiting for an answer</h2>
          {outgoing.map((r) => (
            <div key={r.id} className="card spread">
              <div className="row">
                <Avatar name={r.other.displayName} id={r.other.userId} />
                <span className="title">{r.other.displayName}</span>
              </div>
              <button className="btn btn-ghost" onClick={() => void respond(r.id, 'withdraw')}>
                Withdraw
              </button>
            </div>
          ))}
        </>
      ) : null}
      <TabBar />
    </main>
  );
}
