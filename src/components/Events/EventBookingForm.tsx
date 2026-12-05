"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useId, useRef, useState, type FormEvent } from "react";
import { useAuth } from "@/hooks/useAuth";
import { formatTrialPrice } from "@/config/trialPass";
import { RazorpayHostedCheckout } from "@/lib/razorpayHostedCheckout";
import { bookingSessionKey, eventPath, type BookingStatus, type EventAvailability, type EventPageData } from "@/lib/events/shared";
import { eventButton, EventRegistrationNotice } from "./EventDetails";
import { bookingAvailability, bookingRequest } from "./bookingRequest";

const inputClass = "min-h-10 w-full min-w-0 rounded-lg border border-[#333333] bg-white px-4 py-1.5 text-base text-[#0D0D0D] outline-none transition-colors focus:border-[#00DBDC] focus:ring-1 focus:ring-[#00DBDC] md:py-2";
const labelClass = "flex min-w-0 flex-col gap-1.5 text-xs text-[#8A8A8A] md:text-sm";
const stepButton = "flex size-11 items-center justify-center text-lg font-medium text-[#00DBDC] hover:bg-white/10 disabled:cursor-not-allowed disabled:text-white/30";

export default function EventBookingForm({ event, availability = { remainingTickets: null, heldTickets: 0 }, unavailable }: {
  event: EventPageData; availability?: EventAvailability; unavailable?: string;
}) {
  const router = useRouter();
  const { user, token, isCheckingSession } = useAuth();
  const [contact, setContact] = useState({ name: "", email: "", phone: "" });
  const [quantity, setQuantity] = useState(1);
  const [acceptTerms, setAcceptTerms] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ text: string; error?: boolean }>();
  const [savedAttempt, setSavedAttempt] = useState<string | null>(null);
  const [inventory, setInventory] = useState(availability);
  const [footerVisible, setFooterVisible] = useState(false);
  const attempt = useRef<{ requestId: string; details: string }>();
  const inFlight = useRef(false);
  const dialogRef = useRef<HTMLDialogElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const titleId = useId();
  const dialogId = useId();
  const accountPhone = user?.phone?.replace(/\D/g, "").slice(-10) ?? "";

  useEffect(() => {
    if (!user) return;
    setContact((current) => ({
      name: current.name || user.name || "",
      email: current.email || user.email || "",
      phone: accountPhone || current.phone,
    }));
  }, [user, accountPhone]);

  const sessionKey = bookingSessionKey(event.slug);
  const refreshAvailability = useCallback(async () => {
    if (event.capacity === null || unavailable) return;
    try {
      setInventory(await bookingAvailability(event.slug, sessionStorage.getItem(sessionKey)));
    } catch {
      // The server checks capacity again when the buyer submits the form.
    }
  }, [event.capacity, event.slug, sessionKey, unavailable]);
  useEffect(() => {
    const saved = sessionStorage.getItem(sessionKey);
    setSavedAttempt(saved);
    if (saved) void refreshAvailability();
  }, [sessionKey, refreshAvailability]);
  useEffect(() => {
    const footer = document.getElementById("events-site-footer");
    if (!footer) return;
    const observer = new IntersectionObserver(
      ([entry]) => setFooterVisible(entry.isIntersecting),
      { rootMargin: "0px 0px -144px 0px" },
    );
    observer.observe(footer);
    return () => observer.disconnect();
  }, []);

  const { remainingTickets, heldTickets } = inventory;
  const availableTickets = remainingTickets === null ? null : remainingTickets + heldTickets;
  const ticketLimit = Math.min(event.maxTickets, availableTickets ?? event.maxTickets);
  const ticketCount = `${ticketLimit} ${ticketLimit === 1 ? "ticket" : "tickets"}`;
  let ticketNotice = "";
  if (ticketLimit === 0) {
    ticketNotice = "This event is currently at capacity.";
  } else if (quantity > ticketLimit) {
    ticketNotice = `Only ${ticketCount} available. Reduce your selection to continue.`;
  } else if (quantity === ticketLimit) {
    ticketNotice = availableTickets === ticketLimit
      ? `Ticket limit reached. Only ${ticketCount} available.`
      : `Ticket limit reached. Up to ${ticketCount} per booking.`;
  } else if (ticketLimit < event.maxTickets) {
    ticketNotice = `Only ${ticketCount} available for this booking.`;
  }
  const ready = Boolean(contact.name.trim() && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(contact.email.trim()) &&
    /^[6-9]\d{9}$/.test(contact.phone) && quantity > 0 && quantity <= ticketLimit && acceptTerms);
  const paid = event.pricePaise > 0;
  const unitPrice = paid ? formatTrialPrice(event.pricePaise) : "Free registration";
  const total = paid ? formatTrialPrice(event.pricePaise * quantity) : "Free";

  function showDialog() {
    const dialog = dialogRef.current;
    if (dialog?.isConnected && !dialog.open) {
      dialog.showModal();
      void refreshAvailability();
    }
  }

  function unlock() {
    inFlight.current = false;
    setBusy(false);
  }

  async function openBooking(booking: BookingStatus, requestId: string, prefill: { name: string; email: string; contact: string }) {
    const success = `${eventPath(event.slug)}/success`;
    if (booking.state === "confirmed" || booking.state === "payment_review") {
      router.replace(success);
      return;
    }
    if (booking.state === "expired") {
      attempt.current = undefined;
      sessionStorage.removeItem(sessionKey);
      sessionStorage.removeItem(`${sessionKey}:payment`);
      setSavedAttempt(null);
      throw new Error("This checkout expired. Submit the form again to check ticket availability.");
    }
    if (!booking.checkout) throw new Error("Checkout is temporarily unavailable. Please try again.");
    const Razorpay = await RazorpayHostedCheckout.loadScript();
    let completed = false;
    const checkout = new Razorpay({
      key: booking.checkout.key,
      order_id: booking.checkout.orderId,
      amount: booking.amountPaise,
      currency: "INR",
      name: "Drive FITT",
      description: booking.event.title,
      prefill,
      theme: { color: "#00DBDC" },
      handler: ({ razorpay_payment_id, razorpay_signature }) => {
        completed = true;
        sessionStorage.setItem(sessionKey, requestId);
        sessionStorage.setItem(`${sessionKey}:payment`, JSON.stringify({ paymentId: razorpay_payment_id, signature: razorpay_signature }));
        router.replace(success);
      },
      modal: {
        ondismiss: () => {
          if (completed) return;
          setMessage({ text: "Checkout closed. You can change your tickets or try payment again." });
          unlock();
          showDialog();
        },
      },
    });
    // Let Razorpay take focus above the page once our native dialog leaves the top layer.
    dialogRef.current?.close();
    try {
      checkout.open();
    } catch (error) {
      showDialog();
      throw error;
    }
  }

  async function book(resume: boolean) {
    if (inFlight.current || isCheckingSession || unavailable || (resume ? !savedAttempt : !ready)) return;
    inFlight.current = true;
    setBusy(true);
    setMessage(undefined);
    try {
      const previousRequestId = sessionStorage.getItem(sessionKey);
      const details = JSON.stringify([contact, quantity, event.revisionId]);
      const requestId = resume ? savedAttempt! : attempt.current?.details === details
        ? attempt.current.requestId : crypto.randomUUID();
      if (!resume) attempt.current = { requestId, details };
      const booking = await bookingRequest(resume ? { action: "resume", slug: event.slug, requestId } : {
        action: "start", slug: event.slug, requestId, previousRequestId, revisionId: event.revisionId,
        ...contact, quantity, acceptTerms,
      }, token);
      const activeRequestId = booking.requestId;
      if (previousRequestId !== activeRequestId) sessionStorage.removeItem(`${sessionKey}:payment`);
      sessionStorage.setItem(sessionKey, activeRequestId);
      setSavedAttempt(activeRequestId);
      attempt.current = undefined;
      await openBooking(booking, activeRequestId, resume ? { name: "", email: "", contact: "" } : {
        name: contact.name, email: contact.email, contact: `+91${contact.phone}`,
      });
    } catch (error) {
      setMessage({
        error: true,
        text: error instanceof Error && !/Razorpay|fetch|\.open/.test(error.message)
          ? error.message : "Could not open checkout. Please try again.",
      });
      void refreshAvailability();
      unlock();
    }
  }

  function submit(formEvent: FormEvent<HTMLFormElement>) {
    formEvent.preventDefault();
    void book(false);
  }

  return (
    <>
      {remainingTickets === 0 && (
        <div className={savedAttempt ? "mb-4" : undefined}>
          <EventRegistrationNotice title="Currently at capacity" message="All tickets are booked or on hold." />
        </div>
      )}
      {remainingTickets !== null && remainingTickets > 0 && remainingTickets < 10 && (
        <p className="mb-4 rounded-xl border border-amber-300/25 bg-amber-300/10 px-4 py-3 text-sm text-amber-100" role="status">
          <strong>Selling out soon.</strong> {remainingTickets === 1 ? "1 ticket left." : `${remainingTickets} tickets left.`}
        </p>
      )}
      {(ticketLimit > 0 || savedAttempt) && (
        <div className={`fixed inset-x-0 bottom-0 z-40 flex items-center justify-between gap-4 border-t border-white/15 bg-[#171717] px-5 pt-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] md:static md:rounded-xl md:border md:p-4 ${footerVisible ? "invisible md:visible" : ""}`}>
          <div className="min-w-0">
            <p className="text-lg font-semibold leading-6 md:text-xl">{unitPrice}</p>
            {paid && <p className="text-xs text-[#A8A8A8] md:text-sm">Per ticket</p>}
          </div>
          <button type="button" ref={triggerRef} aria-haspopup="dialog" aria-controls={dialogId}
            onClick={showDialog} disabled={busy} className={eventButton + " shrink-0 disabled:opacity-50"}>
            {ticketLimit === 0 ? "Open booking" : "Book your slot"}
          </button>
        </div>
      )}
      <dialog ref={dialogRef} id={dialogId} aria-labelledby={titleId}
        onCancel={(e) => { if (busy) e.preventDefault(); }}
        onClose={() => {
          if (!inFlight.current && !dialogRef.current?.open) triggerRef.current?.focus({ preventScroll: true });
        }}
        onClick={(e) => { if (!busy && e.target === e.currentTarget) e.currentTarget.close(); }}
        className="m-auto max-h-[calc(100dvh_-_2rem)] w-[calc(100%_-_2rem)] max-w-[540px] overflow-y-auto overscroll-contain rounded-2xl border border-white/15 bg-[#151515] p-0 text-white shadow-2xl backdrop:bg-black/75">
        <header className="sticky top-0 z-10 flex items-center justify-between gap-3 border-b border-white/10 bg-[#151515] px-5 pb-4 pt-5 sm:px-7">
          <div className="min-w-0">
            <h2 id={titleId} className="text-2xl font-semibold leading-7 tracking-[-1px] md:text-[32px] md:leading-9">Your tickets</h2>
            <p className="mt-1 break-words text-sm text-white/70">{event.title}</p>
          </div>
          <button type="button" aria-label="Close booking" disabled={busy} onClick={() => dialogRef.current?.close()}
            className="flex size-11 shrink-0 items-center justify-center rounded-lg border border-white/15 text-2xl text-white/75 hover:bg-white/10 hover:text-white focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#00DBDC] disabled:opacity-40">
            <span aria-hidden="true">×</span>
          </button>
        </header>
        <form onSubmit={submit}>
          <div className="grid gap-5 px-5 py-5 sm:px-7">
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-white/10 bg-[#202020] px-3.5 py-3">
              <div>
                <p className="font-medium">Tickets</p>
                <p className="mt-1 text-sm text-[#A8A8A8]">{paid ? unitPrice + " per ticket" : unitPrice}</p>
              </div>
              {event.maxTickets > 1 ? (
                <div role="group" aria-label="Number of tickets" className="flex items-center overflow-hidden rounded-lg border border-white/15 bg-[#151515]">
                  <button type="button" aria-label="Remove one ticket" className={stepButton}
                    disabled={busy || quantity === 1} onClick={() => setQuantity((count) => Math.max(1, count - 1))}>
                    <span aria-hidden="true">−</span>
                  </button>
                  <output aria-label="Ticket quantity" className="min-w-9 text-center font-semibold tabular-nums">{quantity}</output>
                  <button type="button" aria-label="Add one ticket" className={stepButton}
                    disabled={busy || quantity >= ticketLimit} onClick={() => setQuantity((count) => Math.min(ticketLimit, count + 1))}>
                    <span aria-hidden="true">+</span>
                  </button>
                </div>
              ) : <span className="pr-1 font-semibold">1</span>}
              <p className={ticketNotice ? "basis-full text-sm text-amber-100" : "sr-only"} role="status">
                {ticketNotice}
              </p>
            </div>
            <fieldset disabled={busy} className="grid min-w-0 gap-4 sm:grid-cols-2">
              <label className={labelClass + " sm:col-span-2"}>
                Full name
                <input className={inputClass} autoComplete="name" maxLength={120} required value={contact.name}
                  onChange={(e) => setContact({ ...contact, name: e.target.value })} />
              </label>
              <label className={labelClass}>
                Mobile number
                <span className="flex min-w-0 items-center gap-3 rounded-lg border border-[#333333] bg-white px-3.5 text-[#0D0D0D] focus-within:border-[#00DBDC] focus-within:ring-1 focus-within:ring-[#00DBDC]">
                  <span className="shrink-0">+91</span>
                  <input className="min-h-10 w-full min-w-0 rounded-lg bg-white py-1.5 text-base outline-none md:py-2" type="tel"
                    inputMode="numeric" autoComplete="tel-national" pattern="[6-9][0-9]{9}" required maxLength={10}
                    value={contact.phone} onChange={(e) => setContact({ ...contact, phone: e.target.value })}
                    readOnly={Boolean(accountPhone)} />
                </span>
              </label>
              <label className={labelClass}>
                Email address
                <input className={inputClass} type="email" autoComplete="email" required maxLength={254}
                  value={contact.email} onChange={(e) => setContact({ ...contact, email: e.target.value })} />
              </label>
            </fieldset>
            <label className="flex items-start gap-3 text-sm leading-snug text-white/65">
              <input className="mt-0.5 h-4 w-4 shrink-0 accent-[#00DBDC]" type="checkbox" required disabled={busy}
                checked={acceptTerms} onChange={(e) => setAcceptTerms(e.target.checked)} />
              <span>
                I agree to the <Link href="/terms" target="_blank" rel="noopener noreferrer" className="text-white underline">Terms &amp; Conditions</Link>
                {" "}and <Link href="/privacy" target="_blank" rel="noopener noreferrer" className="text-white underline">Privacy Policy</Link>.
              </span>
            </label>
            {unavailable && <p role="status" className="text-sm text-white/65">{unavailable}</p>}
            {message && <p role={message.error ? "alert" : "status"}
              className={message.error ? "text-sm text-red-300" : "text-sm text-white/70"}>{message.text}</p>}
            {savedAttempt && !unavailable && (
              <button type="button" onClick={() => void book(true)} disabled={busy || isCheckingSession} className="justify-self-start text-sm font-medium text-[#00DBDC] underline disabled:opacity-50">
                Open existing booking
              </button>
            )}
          </div>
          <footer className="sticky bottom-0 flex items-center justify-between gap-4 border-t border-white/10 bg-[#151515] px-5 py-4 sm:px-7">
            <div>
              <p className="text-xs text-white/65">Total</p>
              <p aria-live="polite" className="mt-0.5 whitespace-nowrap text-lg font-semibold tabular-nums">{total}</p>
            </div>
            <button type="submit" disabled={busy || isCheckingSession || !ready || Boolean(unavailable)}
              className={eventButton + " flex-1 disabled:cursor-not-allowed disabled:bg-[#303333] disabled:text-white/65"}>
              {busy ? (event.pricePaise ? "Preparing checkout…" : "Registering…") : event.pricePaise ? "Confirm & Pay" : "Confirm registration"}
            </button>
          </footer>
        </form>
      </dialog>
    </>
  );
}
