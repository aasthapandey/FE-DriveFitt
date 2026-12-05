import Image from "next/image";
import Link from "next/link";
import { formatTrialPrice } from "@/config/trialPass";
import { eventCreative, formatEventSchedule, type EventPageData } from "@/lib/events/shared";

export const eventShell = "mx-auto w-full max-w-[1320px] px-5 sm:px-8 lg:px-12";
export const eventPanel = "rounded-3xl border border-white/15 bg-gradient-to-b from-[#181818] to-[#0D0D0D] p-6 sm:p-8";
export const eventHeading = "text-2xl font-semibold leading-7 tracking-[-1px] md:text-[40px] md:leading-[48px] md:tracking-[-2px]";
export const eventButton = "inline-flex min-h-11 items-center justify-center rounded-lg border border-transparent bg-[#00DBDC] px-5 text-sm font-medium text-[#0D0D0D] transition-colors enabled:hover:border-[#00DBDC] enabled:hover:bg-transparent enabled:hover:text-[#00DBDC] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[#00DBDC] md:min-h-[50px] md:text-base";

export function EventRegistrationNotice({ title, message }: { title: string; message?: string }) {
  return (
    <section className="rounded-xl border border-white/15 bg-[#171717] p-4 md:p-5">
      <h2 className="text-base font-semibold leading-6 tracking-tight md:text-lg">{title}</h2>
      {message && <p className="mt-1 text-sm text-white/70">{message}</p>}
      <Link href="/contact-us" className="mt-2 inline-block text-sm font-medium text-[#00DBDC] underline underline-offset-4 hover:text-[#65f3ef]">
        Contact the club
      </Link>
    </section>
  );
}

export function EventArtwork({ event, square = false }: { event: EventPageData; square?: boolean }) {
  const image = eventCreative(event.creativeId, event.revisionId === 0 && event.slug === "blitz-2-0");

  return (
    <div className={square ? "relative aspect-square rounded-xl bg-[#0D0D0D]" : "rounded-2xl border border-white/10 bg-[#141414] p-2"}>
      <Image
        src={image}
        alt={`Poster for ${event.title}`}
        width={1080}
        height={1350}
        priority={!square}
        unoptimized={Boolean(event.creativeId)}
        sizes={square ? "(min-width: 1024px) 32vw, (min-width: 640px) 50vw, 100vw" : "(min-width: 1320px) 490px, (min-width: 768px) 40vw, 100vw"}
        className={`block w-full object-contain ${square ? "absolute inset-0 h-full p-1" : "h-auto max-h-[720px]"}`}
      />
    </div>
  );
}

export default function EventDetails({
  event, bookingAction, children,
}: {
  event: EventPageData;
  bookingAction?: React.ReactNode;
  children?: React.ReactNode;
}) {
  return (
    <div className="grid items-start gap-y-5 md:grid-cols-[minmax(0,2fr)_minmax(0,3fr)] md:grid-rows-[auto_1fr] md:gap-x-8 lg:gap-x-12 xl:gap-x-16">
      <div className="flex min-w-0 flex-wrap items-center justify-between gap-3 md:col-start-2 md:row-start-1">
        <h1 id="event-title" className={`min-w-0 break-words ${eventHeading}`}>
          {event.title}
        </h1>
      </div>
      <div className="md:col-start-1 md:row-span-2 md:row-start-1">
        <EventArtwork event={event} />
      </div>
      <div className="min-w-0 md:col-start-2 md:row-start-2">
        <section aria-labelledby="event-title">
          <p className="max-w-prose whitespace-pre-line break-words text-white/75">{event.description}</p>
          <dl className="mt-5 divide-y divide-white/10 border-y border-white/10 text-sm sm:text-base">
            <div className="grid grid-cols-[6.5rem_minmax(0,1fr)] gap-x-3 py-3 sm:grid-cols-[8rem_minmax(0,1fr)]">
              <dt className="text-white/60">Date and time</dt>
              <dd className="font-medium">{formatEventSchedule(event.startsAt, event.endsAt)}</dd>
            </div>
            <div className="grid grid-cols-[6.5rem_minmax(0,1fr)] gap-x-3 py-3 sm:grid-cols-[8rem_minmax(0,1fr)]">
              <dt className="text-white/60">Venue</dt>
              <dd className="break-words font-medium">{event.venue}</dd>
            </div>
            {!bookingAction && (
              <div className="grid grid-cols-[6.5rem_minmax(0,1fr)] gap-x-3 py-3 sm:grid-cols-[8rem_minmax(0,1fr)]">
                <dt className="text-white/60">Tickets</dt>
                <dd className="font-semibold text-[#00DBDC]">{event.pricePaise ? `${formatTrialPrice(event.pricePaise)} per ticket` : "Free registration"}</dd>
              </div>
            )}
          </dl>
        </section>
        {bookingAction && <div className="mt-5">{bookingAction}</div>}
        {children && <div className="mt-6">{children}</div>}
      </div>
    </div>
  );
}
