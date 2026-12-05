import type { Metadata } from "next";
import Link from "next/link";
import { EventArtwork, eventHeading, eventShell } from "@/components/Events/EventDetails";
import { eventPath, formatEventSchedule } from "@/lib/events/shared";
import { listPublicEvents } from "@/lib/events/store";

export const metadata: Metadata = { title: "Events | Drive FITT" };

export default async function EventsPage() {
  const events = await listPublicEvents().catch((error: unknown) => {
    console.error("Unable to load events", { code: (error as { code?: string }).code });
    return null;
  });

  return (
    <main className={`${eventShell} pb-16 pt-5 sm:pb-24 sm:pt-8`}>
      <h1 className={`mb-6 md:mb-8 ${eventHeading}`}>
        Upcoming events
      </h1>
      {events?.length ? (
        <div className="grid items-start gap-5 sm:grid-cols-2 lg:grid-cols-3">
          {events.map((event) => (
            <Link key={event.eventId} href={eventPath(event.slug)}
              className="rounded-2xl border border-white/10 bg-[#171717] p-3 transition-colors hover:border-[#00DBDC]/70 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[#00DBDC]">
              <EventArtwork event={event} square />
              <div className="px-2 pb-2 pt-4">
                <h2 className="break-words text-xl font-semibold leading-6">{event.title}</h2>
                <p className="mt-2 text-sm text-white/80">{formatEventSchedule(event.startsAt, event.endsAt)}</p>
                <p className="mt-1 break-words text-sm text-white/65">{event.venue}</p>
                <p className="mt-4 text-right text-sm font-semibold text-[#00DBDC]">
                  View event <span aria-hidden="true">→</span>
                </p>
              </div>
            </Link>
          ))}
        </div>
      ) : (
        <p className="rounded-2xl border border-white/10 bg-[#171717] p-6 text-white/75">
          {events ? "There are no upcoming events." : "Events are temporarily unavailable. Please try again."}
        </p>
      )}
    </main>
  );
}
