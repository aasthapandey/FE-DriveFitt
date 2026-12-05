import { waitUntil } from "@vercel/functions";
import { NextResponse } from "next/server";
import { isEventId, isEventSlug } from "@/lib/events/shared";
import { eventBookingStatus, startEventBooking } from "@/lib/events/bookings";
import { deliverEventConfirmation } from "@/lib/events/email";
import { EventError } from "@/lib/events/store";

export const runtime = "nodejs";
export const maxDuration = 30;

export async function POST(request: Request) {
  const body = await request.json().catch(() => null);
  if (!body || !isEventSlug(body.slug) || !isEventId(body.requestId) ||
      !["start", "resume", "verify", "status"].includes(body.action)) {
    return NextResponse.json({ message: "Invalid booking request." }, { status: 400 });
  }
  try {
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
