import Link from "next/link";
import { redirect } from "next/navigation";
import { adminButton } from "@/components/Events/adminStyles";
import { formatTrialPrice } from "@/config/trialPass";
import { getEventAdmin, listAdminEvents } from "@/lib/events/admin";
import { formatEventSchedule } from "@/lib/events/shared";

export default async function EventAdminPage() {
  const admin = await getEventAdmin();
  if (!admin) redirect("/admin/enquiries");
  const events = await listAdminEvents();

  return (
    <>
      <div className="mb-6 flex flex-wrap items-center justify-between gap-4">
        <h1 className="text-3xl font-semibold tracking-tight md:text-[40px]">Events</h1>
        {admin.canMake && <Link href="/admin/events/new" className={adminButton}>Create event</Link>}
      </div>
      <div className="overflow-x-auto rounded-xl border border-white/10 bg-[#151515]">
        <table className="w-full min-w-[700px] text-left text-sm">
          <thead className="border-b border-white/10 text-white/65">
            <tr>{["Event", "Schedule", "Price", "Public page", "Latest version", "Registrations"].map((label) => (
              <th key={label} scope="col" className="px-4 py-3 font-medium">{label}</th>
            ))}</tr>
          </thead>
          <tbody className="divide-y divide-white/10">
            {events.map((event) => (
              <tr key={event.eventId}>
                <td className="px-4 py-4 font-semibold"><Link href={`/admin/events/${event.eventId}`} className="text-[#00DBDC] hover:underline">{event.title}</Link></td>
                <td className="px-4 py-4">{formatEventSchedule(event.startsAt, event.endsAt)}</td>
                <td className="px-4 py-4">{event.pricePaise ? formatTrialPrice(event.pricePaise) : "Free"}</td>
                <td className="px-4 py-4 capitalize">{event.status === "draft" ? "Awaiting publication" : event.status}</td>
                <td className="px-4 py-4 capitalize">{event.state === "review" ? "In review" : event.state}</td>
                <td className="px-4 py-4"><Link href={`/admin/events/${event.eventId}/attendees`} className="text-[#00DBDC] hover:underline">View attendees</Link></td>
              </tr>
            ))}
            {!events.length && <tr><td colSpan={6} className="px-4 py-12 text-center text-white/65">No events yet.</td></tr>}
          </tbody>
        </table>
      </div>
    </>
  );
}
