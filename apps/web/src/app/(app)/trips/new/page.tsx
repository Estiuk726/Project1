'use client';

import { useRouter } from 'next/navigation';
import { useState, type SyntheticEvent } from 'react';
import { BackLink, ErrorText, FlightTicket } from '../../../../components/ui';
import { api, formText } from '../../../../lib/api';
import { PURPOSES, type FlightDto, type TripDto } from '../../../../lib/types';

interface Airport {
  iata: string;
  name: string;
  city: string;
}

/** PRD 7.1 screen 3: flight number + date → flight card, optional connections, one switch. */
export default function NewTripPage() {
  const router = useRouter();
  const [segments, setSegments] = useState<FlightDto[]>([]);
  const [results, setResults] = useState<FlightDto[] | null>(null);
  const [providerDown, setProviderDown] = useState(false);
  const [manual, setManual] = useState(false);
  const [lastQuery, setLastQuery] = useState({ number: '', date: '' });
  const [purpose, setPurpose] = useState<TripDto['purpose']>('study');
  const [visible, setVisible] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function lookup(event: SyntheticEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const number = formText(form, 'number');
    const date = formText(form, 'date');
    setLastQuery({ number, date });
    setBusy(true);
    setError(null);
    setManual(false);
    const result = await api<{ flights: FlightDto[]; providerUnavailable: boolean }>(
      `/flights/lookup?number=${encodeURIComponent(number)}&date=${encodeURIComponent(date)}`,
    );
    setBusy(false);
    if (!result.ok) {
      setError(result.message);
      setResults(null);
      return;
    }
    setResults(result.data.flights);
    setProviderDown(result.data.providerUnavailable);
  }

  function choose(flight: FlightDto) {
    setSegments((current) =>
      current.some((f) => f.id === flight.id) ? current : [...current, flight],
    );
    setResults(null);
    setManual(false);
  }

  async function save() {
    setBusy(true);
    setError(null);
    const result = await api<{ trip: TripDto; warnings?: string[] }>('/journeys', {
      body: { flightInstanceIds: segments.map((s) => s.id), purpose, visible },
    });
    setBusy(false);
    if (!result.ok) {
      setError(result.message);
      return;
    }
    router.replace(`/trips/${result.data.trip.id}`);
  }

  return (
    <main className="screen stack">
      <BackLink href="/trips" label="Trips" />
      <h1 className="h1">Add your trip</h1>

      {segments.map((flight, index) => (
        <FlightTicket
          key={flight.id}
          flight={flight}
          footer={
            <div className="spread">
              <span className="caption">Flight {String(index + 1)}</span>
              <button
                type="button"
                className="btn btn-danger"
                onClick={() => {
                  setSegments((s) => s.filter((f) => f.id !== flight.id));
                }}
              >
                Remove
              </button>
            </div>
          }
        />
      ))}

      {segments.length < 6 ? (
        <form className="card stack" onSubmit={(e) => void lookup(e)}>
          <p className="title">
            {segments.length === 0 ? 'Your flight' : 'Add a connecting flight'}
          </p>
          <div className="row">
            <div className="field" style={{ flex: 1 }}>
              <label htmlFor="number">Flight number</label>
              <input id="number" name="number" placeholder="QR 79" required maxLength={10} />
            </div>
            <div className="field" style={{ flex: 1 }}>
              <label htmlFor="date">Departure date (local)</label>
              <input id="date" name="date" type="date" required />
            </div>
          </div>
          <button className="btn btn-secondary" disabled={busy}>
            {busy ? 'Looking up…' : 'Find flight'}
          </button>
        </form>
      ) : null}

      {results !== null ? (
        <div className="stack">
          {results.length === 0 ? (
            <div className="banner">
              {providerDown
                ? "We couldn't reach our flight data right now."
                : "We couldn't find that flight on that date."}{' '}
              You can add it yourself.
            </div>
          ) : (
            <p className="caption">Is this your flight?</p>
          )}
          {results.map((flight) => (
            <FlightTicket
              key={flight.id}
              flight={flight}
              footer={
                <button
                  type="button"
                  className="btn btn-primary"
                  onClick={() => {
                    choose(flight);
                  }}
                >
                  This is my flight
                </button>
              }
            />
          ))}
          <button
            type="button"
            className="btn btn-ghost"
            onClick={() => {
              setManual(true);
            }}
          >
            Enter flight details by hand
          </button>
        </div>
      ) : null}

      {manual ? <ManualFlightForm initial={lastQuery} onAdded={choose} /> : null}

      {segments.length > 0 ? (
        <div className="card stack">
          <div className="field">
            <label htmlFor="purpose">Why are you travelling?</label>
            <select
              id="purpose"
              value={purpose}
              onChange={(e) => {
                setPurpose(e.target.value as TripDto['purpose']);
              }}
            >
              {PURPOSES.map((p) => (
                <option key={p.value} value={p.value}>
                  {p.label}
                </option>
              ))}
            </select>
          </div>
          <label className="switch">
            Show me to other travellers
            <input
              type="checkbox"
              checked={visible}
              onChange={(e) => {
                setVisible(e.target.checked);
              }}
            />
          </label>
          <ErrorText message={error} />
          <button className="btn btn-primary" disabled={busy} onClick={() => void save()}>
            {busy ? 'Saving…' : "See who's travelling"}
          </button>
        </div>
      ) : (
        <ErrorText message={error} />
      )}
    </main>
  );
}

function AirportField({
  id,
  label,
  value,
  onChange,
}: {
  id: string;
  label: string;
  value: string;
  onChange: (iata: string) => void;
}) {
  const [options, setOptions] = useState<Airport[]>([]);
  async function search(q: string) {
    onChange(q.toUpperCase());
    if (q.trim().length < 2) {
      setOptions([]);
      return;
    }
    const result = await api<{ airports: Airport[] }>(
      `/airports/search?q=${encodeURIComponent(q)}`,
    );
    if (result.ok) setOptions(result.data.airports);
  }
  return (
    <div className="field" style={{ flex: 1 }}>
      <label htmlFor={id}>{label}</label>
      <input
        id={id}
        list={`${id}-list`}
        value={value}
        placeholder="DAC or Dhaka"
        required
        onChange={(e) => void search(e.target.value)}
      />
      <datalist id={`${id}-list`}>
        {options.map((a) => (
          <option key={a.iata} value={a.iata}>
            {a.city} · {a.name}
          </option>
        ))}
      </datalist>
    </div>
  );
}

/** PRD 9.3 manual fallback: airline + number, airports, local departure time. */
function ManualFlightForm({
  initial,
  onAdded,
}: {
  initial: { number: string; date: string };
  onAdded: (flight: FlightDto) => void;
}) {
  const [origin, setOrigin] = useState('');
  const [destination, setDestination] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit(event: SyntheticEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const arrivalDate = formText(form, 'arrivalDate');
    const arrivalTime = formText(form, 'arrivalTime');
    setBusy(true);
    setError(null);
    const result = await api<{ flight: FlightDto }>('/flights/manual', {
      body: {
        flightNumber: formText(form, 'number'),
        originIata: origin,
        destinationIata: destination,
        departureLocalDate: formText(form, 'date'),
        departureLocalTime: formText(form, 'time'),
        ...(arrivalDate && arrivalTime
          ? { arrivalLocalDate: arrivalDate, arrivalLocalTime: arrivalTime }
          : {}),
      },
    });
    setBusy(false);
    if (!result.ok) {
      setError(result.code === 'INVALID_INPUT' ? 'Check the flight details.' : result.message);
      return;
    }
    onAdded(result.data.flight);
  }

  return (
    <form className="card stack" onSubmit={(e) => void submit(e)}>
      <p className="title">Flight details</p>
      <p className="caption">
        Use the times printed on your ticket. Others who add the same flight will find you.
      </p>
      <div className="row">
        <div className="field" style={{ flex: 1 }}>
          <label htmlFor="m-number">Flight number</label>
          <input id="m-number" name="number" defaultValue={initial.number} required />
        </div>
        <div className="field" style={{ flex: 1 }}>
          <label htmlFor="m-date">Departure date</label>
          <input id="m-date" name="date" type="date" defaultValue={initial.date} required />
        </div>
      </div>
      <div className="row">
        <AirportField id="m-origin" label="From" value={origin} onChange={setOrigin} />
        <AirportField id="m-destination" label="To" value={destination} onChange={setDestination} />
      </div>
      <div className="field">
        <label htmlFor="m-time">Departure time (local)</label>
        <input id="m-time" name="time" type="time" required />
      </div>
      <div className="row">
        <div className="field" style={{ flex: 1 }}>
          <label htmlFor="m-arrival-date">Arrival date (optional)</label>
          <input id="m-arrival-date" name="arrivalDate" type="date" />
        </div>
        <div className="field" style={{ flex: 1 }}>
          <label htmlFor="m-arrival-time">Arrival time</label>
          <input id="m-arrival-time" name="arrivalTime" type="time" />
        </div>
      </div>
      <ErrorText message={error} />
      <button className="btn btn-secondary" disabled={busy}>
        {busy ? 'Adding…' : 'Add this flight'}
      </button>
    </form>
  );
}
