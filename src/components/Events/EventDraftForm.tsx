"use client";

import { useState, type FormEvent } from "react";
import type { AdminRevision } from "@/lib/events/admin";
import { dateTimeInput, type EventPageData } from "@/lib/events/shared";
import { saveDraft } from "@/app/admin/events/actions";
import { adminButton, adminCard, adminInput, adminLabel } from "./adminStyles";

export default function EventDraftForm({ revision, initial }: { revision?: AdminRevision; initial?: EventPageData }) {
  const event = revision ?? initial;
  const [priced, setPriced] = useState(Boolean(event?.pricePaise));
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");

  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (busy) return;
    const form = new FormData(e.currentTarget);
    const file = form.get("creative");
    if (file instanceof File && file.size > 900 * 1024) {
      setMessage("Choose an image up to 900 KB.");
      return;
    }
    setBusy(true);
    setMessage("");
    try {
      const error = await saveDraft(revision?.eventId ?? null, form);
      if (error) setMessage(error);
    } catch {
      setMessage("The draft could not be saved. Please try again.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={submit} className={adminCard}>
      <input type="hidden" name="revisionId" value={revision?.revisionId ?? ""} />
      <input type="hidden" name="version" value={revision?.version ?? ""} />
      <fieldset disabled={busy} className="grid min-w-0 gap-5 md:grid-cols-2">
        <label className={`${adminLabel} md:col-span-2`}>
          Event title
          <input name="title" defaultValue={event?.title} maxLength={100} required className={adminInput} />
        </label>
        <label className={`${adminLabel} md:col-span-2`}>
          Description
          <textarea name="description" defaultValue={event?.description} rows={4} maxLength={4000} required className={adminInput} />
        </label>
        <label className={adminLabel}>
          Starts (IST)
          <input name="startsAt" type="datetime-local" defaultValue={event && dateTimeInput(event.startsAt)} required className={adminInput} />
        </label>
        <label className={adminLabel}>
          Ends (IST)
          <input name="endsAt" type="datetime-local" defaultValue={event && dateTimeInput(event.endsAt)} required className={adminInput} />
        </label>
        <label className={`${adminLabel} md:col-span-2`}>
          Venue
          <input name="venue" defaultValue={event?.venue} maxLength={300} required className={adminInput} />
        </label>
        <label className={adminLabel}>
          Registration type
          <select name="pricing" value={priced ? "paid" : "free"} onChange={(e) => setPriced(e.target.value === "paid")} className={adminInput}>
            <option value="free">Free</option>
            <option value="paid">Paid</option>
          </select>
        </label>
        {priced && (
          <label className={adminLabel}>
            Price per ticket (₹)
            <input name="price" type="number" min="1" max="99999.99" step="0.01"
              defaultValue={event?.pricePaise ? event.pricePaise / 100 : undefined} required className={adminInput} />
          </label>
        )}
        <label className={`${adminLabel} md:col-start-1`}>
          Capacity
          <input name="capacity" type="number" min="1" max="100000" defaultValue={event?.capacity ?? ""}
            placeholder="Open capacity" className={adminInput} />
        </label>
        <label className={adminLabel}>
          Maximum tickets per booking
          <input name="maxTickets" type="number" min="1" max="100" defaultValue={event?.maxTickets ?? 1} required className={adminInput} />
        </label>
        <label className={`${adminLabel} md:col-span-2`}>
          Event creative
          <input name="creative" type="file" accept="image/jpeg,image/png,image/webp" className={adminInput} />
          <span className="text-xs text-white/60">JPEG, PNG or WebP up to 900 KB. {revision?.creativeId ? "Leave blank to keep the current image." : "Required before review."}</span>
        </label>
      </fieldset>
      {message && <p className="mt-4 text-sm text-red-300" role="alert">{message}</p>}
      <button type="submit" disabled={busy} className={`mt-5 ${adminButton}`}>{busy ? "Saving…" : "Save draft"}</button>
    </form>
  );
}
