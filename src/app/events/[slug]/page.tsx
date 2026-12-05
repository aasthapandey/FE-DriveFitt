import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import EventBookingForm from "@/components/Events/EventBookingForm";
import EventDetails, { eventHeading, eventPanel, eventShell } from "@/components/Events/EventDetails";
import { isEventSlug } from "@/lib/events/shared";
import { getEventAvailability, getPublicEvent } from "@/lib/events/store";
import { eventCheckoutEnabled } from "@/lib/events/bookings";

type Props = { params: { slug: string } };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const event = isEventSlug(params.slug) ? await getPublicEvent(params.slug).catch(() => null) : null;
  return event ? {
    title: `${event.title} | Drive FITT`, description: event.description.slice(0, 160),
    robots: event.revisionId === 0 ? { index: false, follow: false } : undefined,
  } : { title: "Events | Drive FITT", robots: { index: false, follow: false } };
}

export default async function EventPage({ params }: Props) {
  if (!isEventSlug(params.slug)) notFound();
  const event = await getPublicEvent(params.slug);
  if (!event) notFound();
  const preview = event.revisionId === 0;
  const closed = !preview && (Boolean(event.registrationClosed) || Date.parse(event.endsAt) <= Date.now());
  const cancelled = event.status === "cancelled";
  const unavailable = preview || (process.env.NODE_ENV === "development" && event.pricePaise && !eventCheckoutEnabled())
    ? "Development preview. Checkout is disabled."
    : event.pricePaise && !eventCheckoutEnabled() ? "Online payment is temporarily unavailable." : undefined;
  const availability = await getEventAvailability(event);

  return (
    <main className={`${eventShell} pb-16 pt-5 sm:pb-24 sm:pt-8`}>
      <Link href="/events" className="mb-5 inline-flex items-center gap-2 text-sm font-medium text-white/75 hover:text-[#65f3ef]">
        <span aria-hidden="true">←</span> All events
      </Link>
      <EventDetails
        event={event}
        bookingAction={!cancelled && !closed && (
          <EventBookingForm event={event} availability={availability} unavailable={unavailable} />
        )}
      >
        {cancelled || closed ? (
          <section className={eventPanel}>
            <h2 className={eventHeading}>{cancelled ? "Event cancelled" : "Registration closed"}</h2>
            <Link href="/contact-us" className="mt-5 inline-block text-[#65f3ef] underline">Contact the club</Link>
          </section>
        ) : null}
      </EventDetails>
    </main>
  );
}
