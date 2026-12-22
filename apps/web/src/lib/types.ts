import type {
  conversationSummarySchema,
  discoveryResponseSchema,
  FlightDto,
  meResponseSchema,
  messageSchema,
  connectionRequestListItemSchema,
  travellerCardSchema,
  TripDto,
} from '@flightmates/contracts';
import type { z } from 'zod';

export type { FlightDto, TripDto };
export type Me = z.infer<typeof meResponseSchema>;
export type TravellerCard = z.infer<typeof travellerCardSchema>;
export type Discovery = z.infer<typeof discoveryResponseSchema>;
export type RequestItem = z.infer<typeof connectionRequestListItemSchema>;
export type ConversationSummary = z.infer<typeof conversationSummarySchema>;
export type Message = z.infer<typeof messageSchema>;

export const PURPOSES: { value: TripDto['purpose']; label: string }[] = [
  { value: 'study', label: 'Study' },
  { value: 'work', label: 'Work' },
  { value: 'holiday', label: 'Holiday' },
  { value: 'visiting_family', label: 'Visiting family' },
  { value: 'returning_home', label: 'Returning home' },
  { value: 'other', label: 'Other' },
];

export function purposeLabel(value: string): string {
  return PURPOSES.find((p) => p.value === value)?.label ?? value;
}

/** "14 Oct" from a YYYY-MM-DD local date, without converting time zones. */
export function shortDate(localDate: string): string {
  const [y, m, d] = localDate.split('-').map(Number);
  return new Date(Date.UTC(y ?? 0, (m ?? 1) - 1, d ?? 1)).toLocaleDateString('en-GB', {
    day: 'numeric',
    month: 'short',
    timeZone: 'UTC',
  });
}
