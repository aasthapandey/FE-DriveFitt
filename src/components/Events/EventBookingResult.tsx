"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { formatTrialPrice } from "@/config/trialPass";
import { bookingSessionKey, eventPath, formatEventSchedule, type BookingStatus } from "@/lib/events/shared";
import { eventHeading, eventPanel } from "./EventDetails";
import { bookingRequest } from "./bookingRequest";

export default function EventBookingResult({ slug }: { slug: string }) {
  const [booking, setBooking] = useState<BookingStatus>();
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(true);

  const check = useCallback(async () => {
    setBusy(true);
    setMessage("");
    try {
      const key = bookingSessionKey(slug);
      const requestId = sessionStorage.getItem(key);
      if (!requestId) throw new Error("Open this page in the browser you used to place the booking.");
      const rawPayment = sessionStorage.getItem(`${key}:payment`);
      const payment = rawPayment ? JSON.parse(rawPayment) : null;
      const result = await bookingRequest({ ...payment, slug, requestId, action: payment ? "verify" : "status" });
      setBooking(result);
      if (result.state === "confirmed" || result.state === "payment_review") {
        sessionStorage.removeItem(`${key}:payment`);
      }
      return result;
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Could not check the booking. Please try again.");
    } finally {
      setBusy(false);
    }
  }, [slug]);

  useEffect(() => {
    let active = true;
    let nextCheck: number;
    let remaining = 4;
    const poll = async () => {
      const result = await check();
      if (active && result?.state === "pending" && remaining-- > 0) {
        nextCheck = window.setTimeout(poll, 3500);
      }
    };
    void poll();
    return () => {
      active = false;
      window.clearTimeout(nextCheck);
    };
  }, [check]);

  const confirmed = booking?.state === "confirmed";
  const cancelled = booking?.event.status === "cancelled";
  return (
    <section aria-busy={busy} className={eventPanel}>
      {confirmed && !cancelled && <p className="mb-2 text-sm font-semibold text-[#00DBDC]">Booking confirmed</p>}
      <h1 className={eventHeading}>
        {cancelled ? "Event cancelled" : confirmed ? "See you at Drive FITT!" : booking?.state === "payment_review"
          ? "Payment under review" : booking?.state === "expired" ? "Ticket hold expired" : "Booking status"}
      </h1>
      {booking && (
        <dl className="mt-6 grid gap-4 rounded-xl border border-white/10 p-5 text-sm sm:grid-cols-2">
          <div><dt className="text-white/65">Event</dt><dd className="mt-1 font-medium">{booking.event.title}</dd></div>
          <div><dt className="text-white/65">Date and time</dt><dd className="mt-1">{formatEventSchedule(booking.event.startsAt, booking.event.endsAt)}</dd></div>
          <div><dt className="text-white/65">Venue</dt><dd className="mt-1">{booking.event.venue}</dd></div>
          <div><dt className="text-white/65">Tickets</dt><dd className="mt-1">{booking.quantity}</dd></div>
          {confirmed && booking.amountPaise > 0 && (
            <div><dt className="text-white/65">Amount paid</dt><dd className="mt-1 font-medium">{formatTrialPrice(booking.amountPaise)}</dd></div>
          )}
          <div className="sm:col-span-2"><dt className="text-white/65">Booking reference</dt><dd className="mt-1 break-all font-medium">{booking.reference}</dd></div>
        </dl>
      )}
      {cancelled && <p className="mt-5 text-sm text-white/75">Contact the club with your booking reference for details.</p>}
      {confirmed && !cancelled && <p className="mt-5 text-sm text-white/75">Keep your booking reference handy for check-in. Check your email for the event details{booking.amountPaise ? " and receipt" : ""}.</p>}
      {booking?.state === "payment_review" && (
        <p className="mt-5 text-sm text-white/75">We received a payment for this booking. Contact the club with your booking reference before paying again.</p>
      )}
      {booking?.state === "pending" && <p role="status" className="mt-5 text-sm text-white/75">We’re checking your payment. This can take a moment.</p>}
      {booking?.state === "expired" && <p className="mt-5 text-sm text-white/75">If you completed payment, check the status again or contact the club with your reference.</p>}
      {message && <p role="alert" className="mt-5 text-sm text-red-300">{message}</p>}
      {busy && !booking && <p role="status" className="mt-5 text-sm text-white/75">Checking your booking…</p>}
      <div className="mt-6 flex flex-wrap items-center gap-5 text-sm">
        {cancelled ? (
          <Link href="/contact-us" className="text-[#00DBDC] underline">Contact the club</Link>
        ) : confirmed ? (
          <Link className="text-[#00DBDC] underline" href="/events">All events</Link>
        ) : (
          <>
            <button type="button" onClick={() => void check()} disabled={busy} className="text-[#00DBDC] underline disabled:opacity-50">
              Check booking status
            </button>
            <Link href={eventPath(slug)} className="text-white/80 underline">Event details</Link>
            <Link href="/contact-us" className="text-white/80 underline">Contact the club</Link>
          </>
        )}
      </div>
    </section>
  );
}
