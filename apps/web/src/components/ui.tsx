'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import type { ReactNode } from 'react';
import type { FlightDto } from '../lib/types';
import { shortDate } from '../lib/types';

const stroke = {
  fill: 'none',
  stroke: 'currentColor',
  strokeWidth: 2,
  strokeLinecap: 'round' as const,
  strokeLinejoin: 'round' as const,
};

export function Icon({ name, size = 24 }: { name: IconName; size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" aria-hidden="true" {...stroke}>
      {ICONS[name]}
    </svg>
  );
}

type IconName = 'plane' | 'chat' | 'user' | 'send' | 'back' | 'plus' | 'shield';
const ICONS: Record<IconName, ReactNode> = {
  plane: <path d="M10 13 3 11l1-2 7 1 4-6h2l-2 7 5 1 1 2-6 1-2 6h-2l1-6-2-1z" />,
  chat: <path d="M21 12a8 8 0 0 1-11.5 7.2L4 21l1.8-5A8 8 0 1 1 21 12z" />,
  user: (
    <>
      <circle cx="12" cy="8" r="4" />
      <path d="M4 21c1.5-4 4.5-6 8-6s6.5 2 8 6" />
    </>
  ),
  send: <path d="M4 12 20 4l-6 16-3-7z" />,
  back: <path d="M15 5 8 12l7 7" />,
  plus: <path d="M12 5v14M5 12h14" />,
  shield: <path d="M12 3 5 6v6c0 4.5 3 7.5 7 9 4-1.5 7-4.5 7-9V6z" />,
};

export function Avatar({ name, id }: { name: string; id: string }) {
  const variant = (id.charCodeAt(id.length - 1) || 0) % 3;
  return (
    <span className={`avatar avatar-${String(variant)}`} aria-hidden="true">
      {name.slice(0, 1).toUpperCase()}
    </span>
  );
}

export function FlightRoute({ flight }: { flight: FlightDto }) {
  return (
    <div className="stack" style={{ gap: 4 }}>
      <div className="route">
        <span className="code">{flight.origin.iata}</span>
        <span className="line">
          <span className="plane">
            <Icon name="plane" size={20} />
          </span>
        </span>
        <span className="code">{flight.destination.iata}</span>
      </div>
      <div className="spread caption">
        <span>{flight.origin.city}</span>
        <span>{flight.destination.city}</span>
      </div>
    </div>
  );
}

export function FlightTicket({ flight, footer }: { flight: FlightDto; footer?: ReactNode }) {
  return (
    <div className="ticket">
      <div className="ticket-top stack">
        <div className="spread">
          <span className="title">{flight.label}</span>
          <span className="caption">
            {shortDate(flight.departureLocalDate)} · {flight.departureLocalTime}
          </span>
        </div>
        <FlightRoute flight={flight} />
      </div>
      <div className="ticket-divider" />
      <div className="ticket-bottom spread caption">
        <span>{flight.airlineName ?? flight.carrierIata}</span>
        <span>
          {flight.source === 'user_reported' ? 'Added by a traveller' : 'Schedule from provider'}
        </span>
      </div>
      {footer ? <div className="ticket-bottom">{footer}</div> : null}
    </div>
  );
}

const TABS = [
  { href: '/trips', label: 'Trips', icon: 'plane' as const },
  { href: '/chats', label: 'Chats', icon: 'chat' as const },
  { href: '/me', label: 'Me', icon: 'user' as const },
];

/** PRD 7.1: three tabs only. */
export function TabBar({ unread = false }: { unread?: boolean }) {
  const path = usePathname();
  return (
    <nav className="tabbar" aria-label="Main">
      {TABS.map((tab) => (
        <Link
          key={tab.href}
          href={tab.href}
          aria-current={path.startsWith(tab.href) ? 'page' : undefined}
        >
          <span className="row" style={{ gap: 4 }}>
            <Icon name={tab.icon} />
            {tab.href === '/chats' && unread ? <span className="dot" aria-label="New" /> : null}
          </span>
          {tab.label}
        </Link>
      ))}
    </nav>
  );
}

export function ErrorText({ message }: { message: string | null }) {
  return message ? (
    <p className="error" role="alert">
      {message}
    </p>
  ) : null;
}

export function BackLink({ href, label }: { href: string; label: string }) {
  return (
    <Link href={href} className="btn btn-ghost" style={{ alignSelf: 'flex-start', paddingLeft: 0 }}>
      <Icon name="back" size={20} /> {label}
    </Link>
  );
}
