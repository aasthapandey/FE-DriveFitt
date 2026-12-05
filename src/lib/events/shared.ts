export const sampleCreative = "/images/homec/full-gallery-1.webp";

export type EventStatus = "draft" | "published" | "unpublished" | "cancelled";
export type RevisionState = "draft" | "review" | "returned" | "approved";

export interface EventPageData {
  eventId: string;
  revisionId: number;
  slug: string;
  status: EventStatus;
  registrationClosed: number;
  title: string;
  description: string;
  startsAt: string;
  endsAt: string;
  venue: string;
  pricePaise: number;
  capacity: number | null;
  maxTickets: number;
  creativeId: string | null;
}

export interface BookingStatus {
  reference: string;
  requestId: string;
  state: "pending" | "expired" | "confirmed" | "payment_review";
  quantity: number;
  amountPaise: number;
  event: EventPageData;
  checkout?: { key: string; orderId: string };
}

export interface EventAvailability {
  remainingTickets: number | null;
  heldTickets: number;
}

export const isEventId = (value: unknown): value is string =>
  typeof value === "string" && /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/.test(value);

export const isEventSlug = (value: unknown): value is string =>
  typeof value === "string" && value.length <= 120 && /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(value);

export function eventPath(slug: string) {
  return `/events/${slug}`;
}

export function eventCreative(creativeId: string | null, blitzPreview = false) {
  if (blitzPreview) return "/images/events/blitz-feed-preview.jpg";
  return creativeId ? `/api/events/creative/${creativeId}` : sampleCreative;
}

const date = new Intl.DateTimeFormat("en-IN", {
  day: "numeric", month: "long", year: "numeric", timeZone: "Asia/Kolkata",
});
const time = new Intl.DateTimeFormat("en-IN", {
  hour: "numeric", minute: "2-digit", hour12: true, timeZone: "Asia/Kolkata",
});

export function formatEventSchedule(from: string, to: string) {
  const start = new Date(from);
  const end = new Date(to);
  const startDate = date.format(start);
  const endDate = date.format(end);
  const startTime = time.format(start).toUpperCase();
  const endTime = time.format(end).toUpperCase();
  return startDate === endDate
    ? `${startDate}, ${startTime}–${endTime} IST`
    : `${startDate}, ${startTime} to ${endDate}, ${endTime} IST`;
}

export function dateTimeInput(utc: string) {
  return new Date(Date.parse(utc) + 330 * 60_000).toISOString().slice(0, 16);
}

export const bookingSessionKey = (slug: string) => `drivefitt-event-booking:${slug}`;
