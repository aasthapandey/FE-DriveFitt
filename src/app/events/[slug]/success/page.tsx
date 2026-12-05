import type { Metadata } from "next";
import { notFound } from "next/navigation";
import EventBookingResult from "@/components/Events/EventBookingResult";
import { isEventSlug } from "@/lib/events/shared";

export const metadata: Metadata = {
  title: "Event booking | Drive FITT",
  robots: { index: false, follow: false },
};

export default function EventSuccessPage({ params }: { params: { slug: string } }) {
  if (!isEventSlug(params.slug)) notFound();
  return (
    <main className="mx-auto max-w-3xl px-5 pb-16 pt-8 sm:px-8">
      <EventBookingResult slug={params.slug} />
    </main>
  );
}
