import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import EventBookingForm from "@/components/Events/EventBookingForm";
import EventDetails from "@/components/Events/EventDetails";
import EventDraftForm from "@/components/Events/EventDraftForm";
import { adminButton, adminCard, adminInput, adminLabel, adminSecondary } from "@/components/Events/adminStyles";
import { getAdminEvent, getEventAdmin, listEventAudit } from "@/lib/events/admin";
import { eventPath, formatEventSchedule, isEventId } from "@/lib/events/shared";
import { blitzPreview } from "@/lib/events/store";
import { updateEvent } from "../actions";

const auditDate = new Intl.DateTimeFormat("en-IN", {
  dateStyle: "medium", timeStyle: "short", timeZone: "Asia/Kolkata",
});

const labels: Record<string, string> = {
  saved: "Saved draft", submitted: "Submitted for review", returned: "Returned for changes",
  published: "Approved and published", unpublished: "Unpublished", cancelled: "Cancelled",
  closed: "Closed registration", reopened: "Reopened registration",
};

interface Props {
  params: { id: string };
  searchParams: { view?: string; sample?: string; message?: string };
}

export default async function EventEditorPage({ params, searchParams }: Props) {
  const admin = await getEventAdmin();
  if (!admin) redirect("/admin/enquiries");

  const id = params.id;
  const back = <Link href="/admin/events" className="text-sm text-[#00DBDC] hover:underline">All events</Link>;
  if (id === "new") {
    if (!admin.canMake) notFound();
    const sample = process.env.NODE_ENV === "development" && searchParams.sample === "blitz";
    return (
      <section className="max-w-3xl">
        {back}
        <h1 className="my-5 text-3xl font-semibold tracking-tight">Create event</h1>
        <EventDraftForm initial={sample ? blitzPreview : undefined} />
      </section>
    );
  }
  if (!isEventId(id)) notFound();
  const event = await getAdminEvent(id, admin.id);
  if (!event) notFound();
  const path = `/admin/events/${id}`;
  if (searchParams.view === "preview") {
    return (
      <>
        <div className="mb-6 flex flex-wrap items-center gap-5">
          <Link href={path} className="text-sm text-[#00DBDC] hover:underline">Back to event</Link>
          <p className="text-sm text-white/70">Private preview</p>
        </div>
        <EventDetails
          event={event}
          bookingAction={<EventBookingForm event={event} unavailable="Checkout is disabled in preview." />}
        />
      </>
    );
  }

  const audit = await listEventAudit(id);
  const canEdit = admin.canMake && event.status !== "cancelled" && event.state !== "review";
  const canReview = admin.canCheck && event.state === "review" && event.status !== "cancelled" && !event.selfReview;
  const canManageLive = admin.canCheck && event.publishedRevisionId && event.status !== "cancelled";
  const stateAction = updateEvent.bind(null, id);
  const version = <>
    <input type="hidden" name="revisionId" value={event.revisionId} />
    <input type="hidden" name="version" value={event.version} />
  </>;

  return (
    <>
      {back}
      <header className="my-5 flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="text-3xl font-semibold tracking-tight">{event.title}</h1>
          <p className="mt-2 text-sm text-white/70">{formatEventSchedule(event.startsAt, event.endsAt)}</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Link href={`${path}/attendees`} className={adminSecondary}>Attendees</Link>
          <Link href={`${path}?view=preview`} className={adminSecondary}>Preview</Link>
          {(event.status === "published" || event.status === "cancelled") && (
            <Link href={eventPath(event.slug)} className={adminSecondary}>Public page</Link>
          )}
        </div>
      </header>
      {typeof searchParams.message === "string" && <p role="alert" className="mb-4 text-sm text-red-300">{searchParams.message.slice(0, 240)}</p>}
      <div className="grid gap-6 lg:grid-cols-[minmax(0,3fr)_minmax(280px,2fr)]">
        <div className="space-y-5">
          <section className={adminCard}>
            <h2 className="text-lg font-semibold">Publication</h2>
            <dl className="mt-4 grid gap-4 text-sm sm:grid-cols-2">
              <div><dt className="text-white/60">Public page</dt><dd className="mt-1 capitalize">{event.status === "draft" ? "Awaiting publication" : event.status}</dd></div>
              <div><dt className="text-white/60">Latest version</dt><dd className="mt-1 capitalize">{event.state === "review" ? "In review" : event.state}</dd></div>
              <div><dt className="text-white/60">Tickets confirmed or held</dt><dd className="mt-1">{event.activeTickets}</dd></div>
              <div><dt className="text-white/60">Capacity</dt><dd className="mt-1">{event.capacity ?? "Open"}</dd></div>
            </dl>
            {event.reviewNote && <p className="mt-4 border-l-2 border-amber-300 pl-3 text-sm text-amber-100">{event.reviewNote}</p>}
            {event.state === "review" && Boolean(event.selfReview) && (
              <p className="mt-4 text-sm text-white/70">Another checker must review this version.</p>
            )}
            {canEdit && (event.state === "draft" || event.state === "returned") && (
              <form action={stateAction} className="mt-5">
                {version}
                <button name="action" value="submitted" className={adminButton}>Submit saved draft for review</button>
              </form>
            )}
            {canReview && (
              <form action={stateAction} className="mt-5 flex flex-col gap-3">
                {version}
                <label className={adminLabel}>Review note
                  <textarea className={adminInput} name="note" maxLength={500} rows={2} placeholder="Required when returning changes" />
                </label>
                <div className="flex flex-wrap gap-2">
                  <button name="action" value="published" className={adminButton}>Approve &amp; publish</button>
                  <button name="action" value="returned" className={adminSecondary}>Return for changes</button>
                </div>
              </form>
            )}
          </section>
          {canEdit && (
            <section>
              <h2 className="mb-3 text-lg font-semibold">{event.state === "approved" ? "Create a revision" : "Edit draft"}</h2>
              <EventDraftForm key={event.version} revision={event} />
            </section>
          )}
        </div>
        <aside className="space-y-5">
          {canManageLive ? (
            <section className={adminCard}>
              <h2 className="text-lg font-semibold">Manage registration</h2>
              {event.status === "published" && (
                <form action={stateAction} className="mt-4">
                  {version}
                  <button name="action" value={event.registrationClosed ? "reopened" : "closed"} className={adminSecondary}>
                    {event.registrationClosed ? "Reopen registration" : "Close registration"}
                  </button>
                </form>
              )}
              <form action={stateAction} className="mt-5 grid gap-3">
                {version}
                <label className="flex items-center gap-2 text-sm text-white/80">
                  <input type="checkbox" name="confirm" value="yes" required />
                  Confirm publication status change
                </label>
                <div className="flex flex-wrap gap-2">
                  {event.status === "published" && <button name="action" value="unpublished" className={adminSecondary}>Unpublish</button>}
                  <button name="action" value="cancelled" className={`${adminSecondary} text-red-300`}>Cancel event</button>
                </div>
              </form>
            </section>
          ) : null}
          <section className={adminCard}>
            <h2 className="text-lg font-semibold">Activity</h2>
            <ul className="mt-3 divide-y divide-white/10">
              {audit.map((entry) => (
                <li key={entry.id} className="py-3 text-sm">
                  <p className="font-medium">{labels[entry.action]}</p>
                  <p className="mt-1 text-xs text-white/65">{entry.admin} · {auditDate.format(new Date(entry.occurredAt))} IST</p>
                  {entry.note && <p className="mt-1 break-words text-white/80">{entry.note}</p>}
                </li>
              ))}
            </ul>
          </section>
        </aside>
      </div>
    </>
  );
}
