"use client";

import { adminSecondary } from "@/components/Events/adminStyles";

export default function EventsAdminError({ reset }: { reset: () => void }) {
  return (
    <section role="alert" className="space-y-4">
      <h1 className="text-3xl font-semibold">Events are temporarily unavailable</h1>
      <button type="button" onClick={() => reset()} className={adminSecondary}>Try again</button>
    </section>
  );
}
