import { randomUUID } from "node:crypto";
import type { Pool, PoolConnection } from "mysql2/promise";
import type { RowDataPacket } from "mysql2";
import { getConnection } from "@/lib/database";
import { normalizeIndianPhone } from "@/lib/enquiryService";
import { jwtService } from "@/lib/jwtService";
import { getRazorpayInstance, verifyPaymentSignature } from "@/lib/razorpay";
import { TRIAL_PASS_EMAIL_PATTERN } from "@/config/trialPass";
import { isEventId, isEventSlug, type BookingStatus, type EventPageData } from "./shared";
import { EventError, eventColumns, eventTicketInventory, eventTransaction } from "./store";

type Booking = EventPageData & RowDataPacket & {
  reference: string;
  requestId: string;
  quantity: number;
  amountPaise: number;
  bookingState: "pending" | "confirmed" | "payment_review";
  held: number;
  released: number;
  orderId: string | null;
  paymentId: string | null;
  phone: string;
  email: string;
  name: string;
  userId: number | null;
};

type BookingQuery = Pick<Pool | PoolConnection, "execute">;

async function findBooking(connection: BookingQuery, where: string, values: string[], lock = false) {
  const [rows] = await connection.execute<Booking[]>(
    `SELECT ${eventColumns}, b.id AS reference, b.request_id AS requestId, b.quantity,
            b.state AS bookingState, b.amount_paise AS amountPaise,
            b.phone, b.email, b.name, b.user_id AS userId,
            b.razorpay_order_id AS orderId, b.razorpay_payment_id AS paymentId,
            COALESCE(b.reserved_until > UTC_TIMESTAMP(3), FALSE) AS held,
            b.reserved_until IS NULL AS released
     FROM event_bookings b JOIN events e ON e.id = b.event_id
     JOIN event_revisions r ON r.id = b.revision_id
     WHERE ${where}${lock ? " FOR UPDATE" : ""}`, values,
  );
  return rows[0] ?? null;
}

async function publishedEvent(connection: PoolConnection, eventId: string) {
  const [rows] = await connection.execute<(RowDataPacket & EventPageData & { ended: number })[]>(
    `SELECT ${eventColumns}, r.ends_at <= UTC_TIMESTAMP() AS ended
     FROM events e JOIN event_revisions r ON r.id = e.published_revision_id AND r.event_id = e.id
     WHERE e.id = ?`, [eventId],
  );
  return rows[0] ?? null;
}

async function duplicateBooking(
  connection: PoolConnection, eventId: string, phone: string, userId: number | null, exclude = "",
) {
  const [rows] = await connection.execute<(RowDataPacket & { state: Booking["bookingState"] })[]>(
    `SELECT state FROM event_bookings WHERE event_id = ? AND id <> ?
     AND (phone = ? OR user_id = ?)
     AND (state IN ('confirmed', 'payment_review') OR (state = 'pending' AND reserved_until > UTC_TIMESTAMP(3)))
     ORDER BY state = 'pending' LIMIT 1`, [eventId, exclude, phone, userId],
  );
  return rows[0]?.state;
}

export function eventCheckoutEnabled() {
  const key = process.env.RAZORPAY_KEY_ID ?? "";
  const liveEnvironment = process.env.NODE_ENV === "production" && process.env.VERCEL_ENV !== "preview";
  return Boolean(key && process.env.RAZORPAY_KEY_SECRET && (liveEnvironment || key.startsWith("rzp_test_")));
}

function asStatus(booking: Booking, checkout = false): BookingStatus {
  const state = booking.bookingState === "pending" && !booking.held ? "expired" : booking.bookingState;
  const event: EventPageData = {
    eventId: booking.eventId, revisionId: booking.revisionId, slug: booking.slug,
    status: booking.status, registrationClosed: booking.registrationClosed,
    title: booking.title, description: booking.description, startsAt: booking.startsAt,
    endsAt: booking.endsAt, venue: booking.venue, pricePaise: booking.pricePaise,
    capacity: booking.capacity, maxTickets: booking.maxTickets, creativeId: booking.creativeId,
  };
  return {
    reference: booking.reference, requestId: booking.requestId, state, event,
    quantity: booking.quantity, amountPaise: booking.amountPaise,
    checkout: checkout && state === "pending" && booking.orderId && booking.status !== "cancelled"
      ? { key: process.env.RAZORPAY_KEY_ID!, orderId: booking.orderId }
      : undefined,
  };
}

const field = (body: Record<string, unknown>, key: string) => typeof body[key] === "string" ? body[key].trim() : "";

async function bookingUser(auth: string | null, phone: string) {
  if (!auth?.startsWith("Bearer ")) return null;
  const user = jwtService.verifyToken(auth.slice(7));
  if (!user || user.type !== "user" || !Number.isSafeInteger(user.user_id)) {
    throw new EventError("Your sign-in has expired. Sign in again or book as a guest.", 401);
  }
  if (normalizeIndianPhone(user.phone) !== phone) {
    throw new EventError("Use the mobile number on your signed-in account.", 400);
  }
  const pool = await getConnection();
  const [rows] = await pool.execute<RowDataPacket[]>(
    "SELECT id FROM users WHERE id = ? AND status = 1 AND phone = ?", [user.user_id, user.phone],
  );
  if (!rows[0]) throw new EventError("Your account is unavailable. Sign out to book as a guest.", 401);
  return user.user_id;
}

export async function startEventBooking(body: Record<string, unknown>, auth: string | null) {
  const slug = field(body, "slug");
  const requestId = field(body, "requestId");
  const previousRequestId = field(body, "previousRequestId");
  const phone = normalizeIndianPhone(field(body, "phone"));
  const email = field(body, "email").toLowerCase();
  const name = field(body, "name");
  const quantity = body.quantity;
  if (!isEventSlug(slug) || !isEventId(requestId) || !phone || !name || name.length > 120 ||
      email.length > 254 || !TRIAL_PASS_EMAIL_PATTERN.test(email) || body.acceptTerms !== true ||
      typeof quantity !== "number" || !Number.isSafeInteger(quantity) || quantity < 1) {
    throw new EventError("Check your contact details, ticket quantity and acceptance of the terms.", 400);
  }
  const userId = await bookingUser(auth, phone);
  const sameDetails = (booking: Booking) =>
    booking.phone === phone && booking.email === email && booking.name === name && booking.quantity === quantity;

  const result = await eventTransaction(async (connection) => {
    const [events] = await connection.execute<(RowDataPacket & { id: string })[]>(
      "SELECT id FROM events WHERE slug = ? FOR UPDATE", [slug],
    );
    const eventId = events[0]?.id;
    if (!eventId) throw new EventError("Event unavailable.", 404);
    const existing = await findBooking(connection, "b.request_id = ? AND e.slug = ?", [requestId, slug]);
    if (existing) {
      if (!sameDetails(existing)) {
        throw new EventError("Use the original booking details to resume this checkout.");
      }
      return { booking: existing };
    }
    const previous = isEventId(previousRequestId)
      ? await findBooking(connection, "b.request_id = ? AND e.slug = ? AND b.phone = ?", [previousRequestId, slug, phone], true)
      : null;
    if (previous) {
      if (previous.bookingState !== "pending" || (previous.held && previous.revisionId === body.revisionId && sameDetails(previous))) {
        return { booking: previous };
      }
      if (previous.orderId && !previous.released) {
        const { items } = await getRazorpayInstance().orders.fetchPayments(previous.orderId);
        const payment = items.find((item) => item.status === "captured");
        if (payment) return { payment };
        if (items.some((item) => item.status !== "failed")) {
          throw new EventError("Your earlier payment is still processing. Wait a moment and try again.");
        }
      }
    }
    const event = await publishedEvent(connection, eventId);
    if (!event || event.status !== "published" || event.ended || event.registrationClosed) {
      throw new EventError("Registration is closed for this event.");
    }
    if (event.revisionId !== body.revisionId) throw new EventError("The event details changed. Refresh before booking.");
    if (quantity > event.maxTickets) throw new EventError("Choose a ticket quantity within this event’s booking limit.", 400);
    if (event.pricePaise && !eventCheckoutEnabled()) throw new EventError("Payment is temporarily unavailable.", 503);
    const duplicate = await duplicateBooking(connection, eventId, phone, userId, previous?.reference);
    if (duplicate === "pending") {
      throw new EventError("There’s an unpaid checkout for this mobile number. Reopen it in the original tab or try again when the ticket hold expires.");
    }
    if (duplicate) {
      throw new EventError("A booking already exists for this mobile number. Check your email or contact the club for help.");
    }
    if (event.capacity !== null) {
      const { active, held } = await eventTicketInventory(connection, eventId, previous?.requestId);
      const available = Math.max(0, event.capacity - active + held);
      if (available < quantity) {
        throw new EventError(available === 0 ? "This event is currently at capacity."
          : `Only ${available} ${available === 1 ? "ticket is" : "tickets are"} available for this booking.`);
      }
    }

    if (previous && !previous.released) {
      // Keep the original order linked so a late payment can still be reconciled.
      await connection.execute("UPDATE event_bookings SET reserved_until = NULL WHERE id = ?", [previous.reference]);
    }
    const reference = randomUUID();
    await connection.execute(
      `INSERT INTO event_bookings
         (id, request_id, event_id, revision_id, user_id, name, email, phone, quantity, unit_price_paise,
          amount_paise, state, reserved_until, confirmed_at, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, IF(? = 0, 'confirmed', 'pending'),
         IF(? = 0, NULL, UTC_TIMESTAMP(3) + INTERVAL 15 MINUTE),
         IF(? = 0, UTC_TIMESTAMP(3), NULL), UTC_TIMESTAMP(3))`,
      [reference, requestId, eventId, event.revisionId, userId, name, email, phone, quantity, event.pricePaise,
        event.pricePaise * quantity, event.pricePaise, event.pricePaise, event.pricePaise],
    );
    return { booking: (await findBooking(connection, "b.id = ?", [reference]))! };
  });

  if (result.payment) {
    const paid = await recordEventPayment(result.payment);
    if (paid) return paid;
    throw new EventError("Your earlier payment is being checked. Try again in a moment.");
  }
  return prepareCheckout(result.booking);
}

async function prepareCheckout(booking: Booking) {
  if (booking.bookingState !== "pending" || !booking.held) return asStatus(booking);
  if (booking.status === "cancelled") throw new EventError("This event has been cancelled.");
  if (booking.orderId) return asStatus(booking, true);

  return eventTransaction(async (connection) => {
    const [rows] = await connection.execute<(RowDataPacket & { id: string | null; held: number })[]>(
      `SELECT razorpay_order_id AS id, reserved_until > UTC_TIMESTAMP(3) AS held
       FROM event_bookings WHERE id = ? FOR UPDATE`, [booking.reference],
    );
    if (!rows[0].held) return { ...asStatus(booking), state: "expired" as const };
    if (rows[0].id) return asStatus({ ...booking, orderId: rows[0].id }, true);
    if (!eventCheckoutEnabled()) throw new EventError("Payment is temporarily unavailable.", 503);
    const order = await getRazorpayInstance().orders.create({
      amount: booking.amountPaise, currency: "INR", receipt: `ev_${booking.reference}`, partial_payment: false,
    });
    if (!order.id || order.currency !== "INR" || Number(order.amount) !== booking.amountPaise) {
      throw new Error("Unexpected Razorpay event order response");
    }
    await connection.execute("UPDATE event_bookings SET razorpay_order_id = ? WHERE id = ?", [order.id, booking.reference]);
    return asStatus({ ...booking, orderId: order.id }, true);
  });
}

export interface CapturedEventPayment {
  id: string;
  order_id: string | null;
  amount: number | string;
  status: string;
  currency: string;
}

export async function recordEventPayment(payment: CapturedEventPayment) {
  if (payment.status !== "captured" || !payment.order_id) return null;
  const pool = await getConnection();
  const known = await findBooking(pool, "b.razorpay_order_id = ?", [payment.order_id]);
  if (!known) return null;
  const orderId = payment.order_id;

  return eventTransaction(async (connection) => {
    await connection.execute("SELECT id FROM events WHERE id = ? FOR UPDATE", [known.eventId]);
    const booking = await findBooking(connection, "b.razorpay_order_id = ?", [orderId], true);
    if (!booking) return null;
    if (booking.paymentId) {
      if (booking.paymentId !== payment.id) throw new Error("Conflicting captured event payment");
      return asStatus(booking);
    }
    const event = await publishedEvent(connection, booking.eventId);
    const correctAmount = payment.currency === "INR" && Number(payment.amount) === booking.amountPaise;
    const slotAvailable = !booking.released && event && event.status !== "cancelled" && (booking.held ||
      (event.status === "published" && !event.ended && !event.registrationClosed &&
       !(await duplicateBooking(connection, booking.eventId, booking.phone, booking.userId, booking.reference)) &&
       (event.capacity === null || (await eventTicketInventory(connection, booking.eventId)).active + booking.quantity <= event.capacity)));
    const state = slotAvailable && correctAmount ? "confirmed" : "payment_review";
    await connection.execute(
      `UPDATE event_bookings SET state = ?, razorpay_payment_id = ?, paid_at = UTC_TIMESTAMP(3),
        confirmed_at = IF(? = 'confirmed', UTC_TIMESTAMP(3), NULL) WHERE id = ?`,
      [state, payment.id, state, booking.reference],
    );
    return asStatus({ ...booking, bookingState: state, paymentId: payment.id });
  });
}

export async function eventBookingStatus(slug: string, requestId: string, body: Record<string, unknown>) {
  const pool = await getConnection();
  const booking = await findBooking(pool, "b.request_id = ? AND e.slug = ?", [requestId, slug]);
  if (!booking) throw new EventError("Booking unavailable in this browser.", 404);

  if (body.action === "resume") return prepareCheckout(booking);

  if (body.action === "verify") {
    const paymentId = field(body, "paymentId");
    const signature = field(body, "signature");
    if (!booking.orderId || !/^pay_[a-zA-Z0-9]+$/.test(paymentId) || !/^[a-f0-9]{64}$/.test(signature) ||
        !verifyPaymentSignature(booking.orderId, paymentId, signature)) {
      throw new EventError("Payment could not be verified. Check the booking status before trying again.", 400);
    }
    if (booking.paymentId === paymentId) return asStatus(booking);
    const payment = await getRazorpayInstance().payments.fetch(paymentId);
    if (payment.order_id !== booking.orderId) throw new EventError("Payment belongs to a different order.", 400);
    return await recordEventPayment(payment) ?? asStatus(booking);
  }
  return asStatus(booking);
}
