import { NextResponse } from "next/server";
import { verifyWebhookSignature } from "@/lib/razorpay";
import { recordEventPayment } from "@/lib/events/bookings";
import { deliverEventConfirmation } from "@/lib/events/email";

export const runtime = "nodejs";
export const maxDuration = 30;

export async function POST(request: Request) {
  const body = await request.text();
  const signature = request.headers.get("x-razorpay-signature");
  if (!signature || !verifyWebhookSignature(body, signature)) {
    return NextResponse.json({ message: "Invalid webhook signature." }, { status: 400 });
  }
  try {
    const event = JSON.parse(body);
    if (event.event !== "payment.captured") return NextResponse.json({ received: true });
    const payment = event.payload?.payment?.entity;
    if (!payment?.id || !payment.order_id) return NextResponse.json({ message: "Invalid payment event." }, { status: 400 });
    const booking = await recordEventPayment(payment);
    if (booking?.state === "confirmed" && !await deliverEventConfirmation(booking.reference, "/api/events/webhook")) {
      return NextResponse.json({ message: "Event email is still pending." }, { status: 503 });
    }
    return NextResponse.json({ received: true });
  } catch {
    console.error("Event payment webhook processing failed");
    return NextResponse.json({ message: "Webhook processing failed." }, { status: 500 });
  }
}
