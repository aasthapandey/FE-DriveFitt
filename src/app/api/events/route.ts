import { waitUntil } from "@vercel/functions";
import { NextResponse } from "next/server";
import { isEventId, isEventSlug } from "@/lib/events/shared";
import { eventBookingStatus, startEventBooking } from "@/lib/events/bookings";
import { deliverEventConfirmation } from "@/lib/events/email";
import { EventError, getEventAvailability, getPublicEvent } from "@/lib/events/store";

export const runtime = "nodejs";
export const maxDuration = 30;

export async function POST(request: Request) {
  const body = await request.json().catch(() => null);
  if (!body || !isEventSlug(body.slug) || !["start", "resume", "verify", "status", "availability"].includes(body.action) ||
      (body.action !== "availability" && !isEventId(body.requestId))) {
    return NextResponse.json({ message: "Invalid booking request." }, { status: 400 });
  }
  try {
    if (body.action === "availability") {
      const event = await getPublicEvent(body.slug);
      if (!event) throw new EventError("Event unavailable.", 404);
      const requestId = isEventId(body.requestId) ? body.requestId : null;
      return NextResponse.json(await getEventAvailability(event, requestId), { headers: { "Cache-Control": "no-store" } });
    }
    const booking = body.action === "start"
      ? await startEventBooking(body, request.headers.get("authorization"))
      : await eventBookingStatus(body.slug, body.requestId, body);
    if (booking.state === "confirmed") {
      waitUntil(deliverEventConfirmation(booking.reference, `/api/events:${body.action}`).catch(() => {
        console.error("Event confirmation delivery failed", { booking: booking.reference });
      }));
    }
    return NextResponse.json(booking, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    if (error instanceof EventError) return NextResponse.json({ message: error.message }, { status: error.status });
    console.error("Event booking request failed", { code: (error as { code?: string }).code });
    return NextResponse.json({ message: "The booking service is temporarily unavailable. Please try again." }, { status: 503 });
  }
}
