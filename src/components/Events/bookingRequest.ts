import type { BookingStatus, EventAvailability } from "@/lib/events/shared";

async function eventRequest(data: Record<string, unknown>, token?: string | null) {
  const response = await fetch("/api/events", {
    method: "POST",
    headers: { "Content-Type": "application/json", ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body: JSON.stringify(data),
    cache: "no-store",
  });
  const result = await response.json().catch(() => null);
  if (!response.ok || !result) throw new Error(result?.message || "The booking service is temporarily unavailable. Please try again.");
  return result;
}

export async function bookingRequest(data: Record<string, unknown>, token?: string | null): Promise<BookingStatus> {
  const result = await eventRequest(data, token);
  if (!result.reference) throw new Error("The booking service is temporarily unavailable. Please try again.");
  return result;
}

export async function bookingAvailability(slug: string, requestId: string | null): Promise<EventAvailability> {
  return eventRequest({ action: "availability", slug, requestId });
}
