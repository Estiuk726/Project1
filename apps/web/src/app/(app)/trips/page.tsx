'use client';

import Link from 'next/link';
import { useEffect, useState } from 'react';
import { useSession } from '../../../components/session';
import { ErrorText, FlightTicket, Icon, TabBar } from '../../../components/ui';
import { api } from '../../../lib/api';
import { purposeLabel, type TripDto } from '../../../lib/types';

/** Trips tab (PRD 7.2 returning user). */
export default function TripsPage() {
  const { me } = useSession();
  const [trips, setTrips] = useState<TripDto[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    void api<{ trips: TripDto[] }>('/journeys').then((r) => {
      if (r.ok) setTrips(r.data.trips);
      else setError(r.message);
    });
  }, []);

  return (
    <main className="screen stack">
      <div className="spread">
        <div>
          <p className="caption" style={{ margin: 0 }}>
            Hi {me.profile.displayName}
          </p>
          <h1 className="h1" style={{ marginTop: 0 }}>
            Your trips
          </h1>
        </div>
        <Link href="/trips/new" className="btn btn-secondary btn-small">
          <Icon name="plus" size={18} /> Add trip
        </Link>
      </div>
      {!me.emailVerified ? (
        <p className="banner">Confirm your email to appear to other travellers.</p>
      ) : null}
      <ErrorText message={error} />
      {trips === null ? <p className="caption">Loading…</p> : null}
      {trips?.length === 0 ? (
        <div className="card stack">
          <p className="title">Add your first flight</p>
          <p className="body muted">
            Enter your flight number and date to see who else is on board.
          </p>
          <Link href="/trips/new" className="btn btn-primary">
            Add trip
          </Link>
        </div>
      ) : null}
      {trips?.map((trip) => {
        const first = trip.segments[0]?.flight;
        if (!first) return null;
        return (
          <Link key={trip.id} href={`/trips/${trip.id}`} className="list-button">
            <FlightTicket
              flight={first}
              footer={
                <div className="spread caption">
                  <span>
                    {trip.segments.length > 1
                      ? `${String(trip.segments.length)} flights · to ${trip.finalDestinationCity}`
                      : purposeLabel(trip.purpose)}
                  </span>
                  <span>{trip.visible ? 'Visible to travellers' : 'Hidden'}</span>
                </div>
              }
            />
          </Link>
        );
      })}
      <TabBar />
    </main>
  );
}
