'use client';

import Link from 'next/link';
import { useParams, useRouter } from 'next/navigation';
import { useCallback, useEffect, useState } from 'react';
import { Avatar, BackLink, ErrorText, FlightRoute, TabBar } from '../../../../components/ui';
import { api } from '../../../../lib/api';
import {
  purposeLabel,
  shortDate,
  type Discovery,
  type TravellerCard,
  type TripDto,
} from '../../../../lib/types';

/** PRD 7.1 screens 4 and 5: who's travelling, and Say hi. */
export default function TripPage() {
  const { id } = useParams<{ id: string }>();
  const router = useRouter();
  const [trip, setTrip] = useState<TripDto | null>(null);
  const [discovery, setDiscovery] = useState<Discovery | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [selected, setSelected] = useState<TravellerCard | null>(null);
  const [sent, setSent] = useState<string[]>([]);

  const load = useCallback(async () => {
    const tripResult = await api<{ trip: TripDto }>(`/journeys/${id}`);
    if (!tripResult.ok) {
      setError(tripResult.message);
      return;
    }
    setTrip(tripResult.data.trip);
    const result = await api<Discovery>(`/discovery?journeyId=${id}&section=same_flight`);
    if (result.ok) setDiscovery(result.data);
    else setError(result.message);
  }, [id]);

  useEffect(() => {
    void load();
  }, [load]);

  async function setVisible(visible: boolean) {
    const result = await api<{ trip: TripDto }>(`/journeys/${id}/visibility`, {
      method: 'PATCH',
      body: { visible },
    });
    if (result.ok) setTrip(result.data.trip);
  }

  async function remove() {
    if (!window.confirm('Delete this trip? Other travellers will stop seeing you on it.')) return;
    const result = await api(`/journeys/${id}`, { method: 'DELETE' });
    if (result.ok) router.replace('/trips');
    else setError(result.message);
  }

  if (!trip) {
    return (
      <main className="screen stack">
        <BackLink href="/trips" label="Trips" />
        <ErrorText message={error} />
        {!error ? <p className="caption">Loading…</p> : null}
      </main>
    );
  }

  const first = trip.segments[0]?.flight;
  const flightLabels = new Map(trip.segments.map((s) => [s.flight.id, s.flight.label]));
  const travellers = discovery?.travellers ?? [];

  return (
    <main className="screen stack">
      <BackLink href="/trips" label="Trips" />
      <section className="ticket">
        <div className="ticket-top stack">
          <span className="caption">
            {purposeLabel(trip.purpose)} · to {trip.finalDestinationCity}
          </span>
          {trip.segments.map((s) => (
            <div key={s.id} className="stack" style={{ gap: 2 }}>
              <div className="spread">
                <span className="title">{s.flight.label}</span>
                <span className="caption">
                  {shortDate(s.flight.departureLocalDate)} · {s.flight.departureLocalTime}
                </span>
              </div>
              <FlightRoute flight={s.flight} />
            </div>
          ))}
        </div>
        <div className="ticket-divider" />
        <div className="ticket-bottom">
          <label className="switch">
            Show me to other travellers
            <input
              type="checkbox"
              checked={trip.visible}
              onChange={(e) => void setVisible(e.target.checked)}
            />
          </label>
        </div>
      </section>

      <div className="spread">
        <h2 className="title">On your flights</h2>
        <span className="pill" aria-pressed="true">
          {String(travellers.length)}
        </span>
      </div>
      <ErrorText message={error} />

      {discovery && travellers.length === 0 && first ? (
        <div className="card stack">
          <p className="title">
            You&apos;re the first FlightMate on {first.label} on{' '}
            {shortDate(first.departureLocalDate)}.
          </p>
          <p className="body muted">
            When someone else adds this flight, they will show up here. Share FlightMates with
            friends on your flight.
          </p>
        </div>
      ) : null}

      {travellers.map((card) => (
        <TravellerTicket
          key={card.userId}
          card={card}
          flightLabels={flightLabels}
          sent={sent.includes(card.userId)}
          onOpen={() => {
            setSelected(card);
          }}
        />
      ))}

      {discovery && discovery.connections.length > 0 ? (
        <>
          <h2 className="title">Your connections on this trip</h2>
          {discovery.connections.map((card) => (
            <Link key={card.userId} href="/chats" className="list-button card row">
              <Avatar name={card.displayName} id={card.userId} />
              <span className="title">{card.displayName}</span>
            </Link>
          ))}
        </>
      ) : null}

      <button className="btn btn-danger" onClick={() => void remove()}>
        Delete trip
      </button>

      {selected ? (
        <SayHiSheet
          card={selected}
          flightId={selected.sharedFlightInstanceIds[0] ?? ''}
          flightLabel={flightLabels.get(selected.sharedFlightInstanceIds[0] ?? '') ?? ''}
          onClose={(outcome) => {
            if (outcome === 'sent') setSent((s) => [...s, selected.userId]);
            setSelected(null);
            if (outcome === 'blocked') void load();
          }}
        />
      ) : null}
      <TabBar />
    </main>
  );
}

function TravellerTicket({
  card,
  flightLabels,
  sent,
  onOpen,
}: {
  card: TravellerCard;
  flightLabels: Map<string, string>;
  sent: boolean;
  onOpen: () => void;
}) {
  const onFlight = card.sharedFlightInstanceIds
    .map((id) => flightLabels.get(id))
    .filter(Boolean)
    .join(', ');
  return (
    <article className="ticket">
      <div className="ticket-top row">
        <Avatar name={card.displayName} id={card.userId} />
        <div style={{ flex: 1 }}>
          <p className="title">{card.displayName}</p>
          <p className="caption" style={{ margin: 0 }}>
            {[card.homeCountry, purposeLabel(card.purpose)].filter(Boolean).join(' · ')}
          </p>
        </div>
        <span className="tag tag-success">On {onFlight}</span>
      </div>
      <div className="ticket-divider" />
      <div className="ticket-bottom spread">
        <span className="caption">
          {card.reasons.join(' · ') || `Going to ${card.finalDestinationCity}`}
        </span>
        <button className="btn btn-secondary btn-small" disabled={sent} onClick={onOpen}>
          {sent ? 'Sent' : 'Say hi'}
        </button>
      </div>
    </article>
  );
}

function SayHiSheet({
  card,
  flightId,
  flightLabel,
  onClose,
}: {
  card: TravellerCard;
  flightId: string;
  flightLabel: string;
  onClose: (outcome: 'sent' | 'blocked' | 'cancelled') => void;
}) {
  const [note, setNote] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function send() {
    setBusy(true);
    setError(null);
    const result = await api('/connection-requests', {
      body: { toUserId: card.userId, flightInstanceId: flightId, note: note.trim() || null },
    });
    setBusy(false);
    if (result.ok) onClose('sent');
    else setError(result.message);
  }

  async function block() {
    if (!window.confirm(`Block ${card.displayName}? Neither of you will see the other.`)) return;
    const result = await api('/blocks', { body: { userId: card.userId } });
    if (result.ok) onClose('blocked');
    else setError(result.message);
  }

  return (
    <div
      className="sheet-backdrop"
      role="presentation"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose('cancelled');
      }}
    >
      <div className="sheet stack" role="dialog" aria-modal="true" aria-labelledby="sayhi-title">
        <div className="row">
          <Avatar name={card.displayName} id={card.userId} />
          <div>
            <h2 id="sayhi-title" className="title">
              {card.displayName}
            </h2>
            <p className="caption" style={{ margin: 0 }}>
              {[card.homeCountry, purposeLabel(card.purpose), `to ${card.finalDestinationCity}`]
                .filter(Boolean)
                .join(' · ')}
            </p>
          </div>
        </div>
        {card.bio ? <p className="body">{card.bio}</p> : null}
        <div className="banner">
          You see {card.displayName} because you are both on {flightLabel}.
          {card.reasons.length > 0 ? ` ${card.reasons.join('. ')}.` : ''}
        </div>
        {card.canSayHi ? (
          <>
            <div className="field">
              <label htmlFor="note">Add a note (optional)</label>
              <textarea
                id="note"
                maxLength={150}
                rows={3}
                value={note}
                placeholder="Hi! I'm on the same flight to Berlin for uni."
                onChange={(e) => {
                  setNote(e.target.value);
                }}
              />
              <span className="caption">{String(150 - note.length)} left · no links</span>
            </div>
            <ErrorText message={error} />
            <button className="btn btn-primary" disabled={busy} onClick={() => void send()}>
              {busy ? 'Sending…' : 'Say hi'}
            </button>
          </>
        ) : (
          <p className="banner">{card.displayName} is not accepting requests right now.</p>
        )}
        <div className="spread">
          <button
            className="btn btn-ghost"
            onClick={() => {
              onClose('cancelled');
            }}
          >
            Close
          </button>
          <button className="btn btn-danger" onClick={() => void block()}>
            Block
          </button>
        </div>
        <p className="caption">Report arrives with the safety tools (A-01).</p>
      </div>
    </div>
  );
}
