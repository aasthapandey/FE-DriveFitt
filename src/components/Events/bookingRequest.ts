import type { BookingStatus } from "@/lib/events/shared";

export async function bookingRequest(data: Record<string, unknown>, token?: string | null): Promise<BookingStatus> {
  const response = await fetch("/api/events", {
    method: "POST",
    headers: { "Content-Type": "application/json", ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body: JSON.stringify(data),
    cache: "no-store",
  });
  const result = await response.json().catch(() => null);
  if (!response.ok || !result?.reference) throw new Error(result?.message || "The booking service is temporarily unavailable. Please try again.");
  return result;
}
