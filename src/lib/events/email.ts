import { randomUUID } from "node:crypto";
import type { ResultSetHeader, RowDataPacket } from "mysql2";
import { getConnection } from "@/lib/database";
import { sendWithEmailLog } from "@/lib/emailDeliveryLog";
import { generateReceiptVoucher } from "@/utils/invoiceGenerator";
import { receiptAmountInWords } from "@/utils/receiptAmountInWords";
import { formatEventSchedule } from "./shared";

type Confirmation = RowDataPacket & {
  id: string; email: string; name: string; phone: string; title: string; venue: string;
  startsAt: string; endsAt: string; quantity: number; amountPaise: number;
  paidDate: string | null; orderId: string | null; paymentId: string | null; sentAt: Date | null;
};

async function sendConfirmation(booking: Confirmation, trigger: string) {
  const subject = `Your Drive FITT booking for ${booking.title}`;
  const schedule = formatEventSchedule(booking.startsAt, booking.endsAt);
  const receiptNumber = `EV-${booking.id}`;
  const textContent = [
    `Hi ${booking.name},`,
    `Your booking for ${booking.title} is confirmed.`,
    schedule,
    `Venue: ${booking.venue}`,
    `Tickets: ${booking.quantity}`,
    `Booking reference: ${booking.id}`,
    booking.amountPaise ? "Your payment receipt is attached." : "",
    "See you at Drive FITT!",
  ].filter(Boolean).join("\n\n");

  await sendWithEmailLog({
    type: "event_confirmation", trigger, reference: booking.id, recipient: booking.email, subject,
  }, async () => {
    const key = process.env.BREVO_API_KEY;
    if (!key) throw Object.assign(new Error("Event confirmation email is unavailable"), { code: "BREVO_NOT_CONFIGURED" });
    const attachment = booking.paidDate && booking.paymentId ? [{
      name: `${receiptNumber}.pdf`,
      content: Buffer.from(generateReceiptVoucher({
        invoiceNumber: receiptNumber,
        invoiceDate: booking.paidDate,
        customerName: booking.name,
        customerEmail: booking.email,
        customerPhone: booking.phone,
        subject: booking.title,
        description: `${booking.title}\n${schedule.replace("–", " to ")}`,
        quantity: booking.quantity,
        totalAmount: booking.amountPaise / 100,
        amountInWords: receiptAmountInWords(booking.amountPaise),
        paymentReference: `Razorpay payment: ${booking.paymentId} | Order: ${booking.orderId}`,
      }).output("arraybuffer")).toString("base64"),
    }] : undefined;
    const response = await fetch("https://api.brevo.com/v3/smtp/email", {
      method: "POST",
      headers: { "api-key": key, "Content-Type": "application/json" },
      signal: AbortSignal.timeout(8000),
      redirect: "error",
      body: JSON.stringify({
        sender: { name: "Drive FITT", email: process.env.SENDER_EMAIL || "info@drivefitt.club" },
        to: [{ email: booking.email, name: booking.name }],
        subject,
        textContent,
        attachment,
        headers: { idempotencyKey: booking.id },
      }),
    });
    const body = await response.json().catch(() => null);
    if (response.ok) return { value: undefined, messageId: body?.messageId, httpStatus: response.status };
    if (body?.code === "duplicate_parameter" && /idempotenc/i.test(String(body.message))) {
      return { value: undefined, duplicate: true, httpStatus: response.status };
    }
    throw Object.assign(new Error("Brevo rejected event confirmation"), { code: body?.code, statusCode: response.status });
  });
}

export async function deliverEventConfirmation(bookingId: string, trigger: string) {
  const pool = await getConnection();
  const [bookings] = await pool.execute<Confirmation[]>(
    `SELECT b.id, b.name, b.email, b.phone, b.quantity, b.amount_paise AS amountPaise, b.email_sent_at AS sentAt,
            b.razorpay_order_id AS orderId, b.razorpay_payment_id AS paymentId,
            DATE_FORMAT(b.paid_at + INTERVAL 330 MINUTE, '%d/%m/%Y') AS paidDate,
            r.title, r.venue, DATE_FORMAT(r.starts_at, '%Y-%m-%dT%H:%i:%sZ') AS startsAt,
            DATE_FORMAT(r.ends_at, '%Y-%m-%dT%H:%i:%sZ') AS endsAt
     FROM event_bookings b JOIN event_revisions r ON r.id = b.revision_id JOIN events e ON e.id = b.event_id
     WHERE b.id = ? AND b.state = 'confirmed' AND e.status <> 'cancelled'`, [bookingId],
  );
  const booking = bookings[0];
  if (!booking || booking.sentAt) return true;

  const claim = randomUUID();
  const [claimed] = await pool.execute<ResultSetHeader>(
    `UPDATE event_bookings SET email_claim = ?, email_claim_until = UTC_TIMESTAMP(3) + INTERVAL 45 SECOND
     WHERE id = ? AND email_sent_at IS NULL AND (email_claim_until IS NULL OR email_claim_until <= UTC_TIMESTAMP(3))`,
    [claim, booking.id],
  );
  if (!claimed.affectedRows) return false;

  try {
    await sendConfirmation(booking, trigger);
    await pool.execute(
      `UPDATE event_bookings SET email_sent_at = UTC_TIMESTAMP(3), email_claim = NULL, email_claim_until = NULL
       WHERE id = ? AND email_claim = ?`, [booking.id, claim],
    );
    return true;
  } catch (error) {
    await pool.execute("UPDATE event_bookings SET email_claim = NULL WHERE id = ? AND email_claim = ?", [booking.id, claim]);
    throw error;
  }
}
