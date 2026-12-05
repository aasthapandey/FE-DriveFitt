import Link from "next/link";
import { cookies } from "next/headers";
import { notFound, redirect } from "next/navigation";
import type { RowDataPacket } from "mysql2";
import { adminButton, adminInput, adminSecondary } from "@/components/Events/adminStyles";
import { formatTrialPrice } from "@/config/trialPass";
import { getConnection } from "@/lib/database";
import { getAdminEvent, getEventAdmin } from "@/lib/events/admin";
import { formatEventSchedule, isEventId } from "@/lib/events/shared";
import { normalizeIndianPhone } from "@/lib/enquiryService";
import { attendeeAction, filterAttendees } from "../../actions";

type Attendee = RowDataPacket & {
  id: string; name: string; phone: string; email: string; quantity: number; amount: number;
  state: "pending" | "confirmed" | "payment_review"; held: number; paymentId: string | null;
  checkedInAt: string | null; checkedInBy: string | null; emailSent: string | null;
  startsAt: string; endsAt: string;
};
const pageSize = 30;
const checkInTime = new Intl.DateTimeFormat("en-IN", {
  dateStyle: "medium", timeStyle: "short", timeZone: "Asia/Kolkata",
});

export default async function AttendeesPage({
  params, searchParams,
}: { params: { id: string }; searchParams: { page?: string; message?: string } }) {
  const admin = await getEventAdmin();
  if (!admin) redirect("/admin/enquiries");
  const id = params.id;
  if (!isEventId(id)) notFound();
  const event = await getAdminEvent(id, admin.id);
  if (!event) notFound();
  const path = `/admin/events/${id}/attendees`;
  const lookup = cookies().get("drivefitt_event_attendee_filter")?.value ?? "";
  const phone = normalizeIndianPhone(lookup);
  const where = isEventId(lookup) ? "AND b.id = ?" : phone ? "AND b.phone = ?" : "";
  const values = where ? [id, phone ?? lookup] : [id];
  const pool = await getConnection();
  const [counts] = await pool.execute<(RowDataPacket & { total: number })[]>(
    `SELECT COUNT(*) AS total FROM event_bookings b WHERE b.event_id = ? ${where}`, values,
  );
  const requested = Number(searchParams.page);
  const pages = Math.max(1, Math.ceil(Number(counts[0].total) / pageSize));
  const page = Number.isSafeInteger(requested) && requested > 1 ? Math.min(requested, pages) : 1;
  const [attendees] = await pool.execute<Attendee[]>(
    `SELECT b.id, b.name, b.phone, b.email, b.quantity, b.amount_paise AS amount, b.state,
      b.razorpay_payment_id AS paymentId, b.email_sent_at AS emailSent, u.name AS checkedInBy,
      b.reserved_until > UTC_TIMESTAMP(3) AS held,
      DATE_FORMAT(b.checked_in_at, '%Y-%m-%dT%H:%i:%sZ') AS checkedInAt,
      DATE_FORMAT(r.starts_at, '%Y-%m-%dT%H:%i:%sZ') AS startsAt,
      DATE_FORMAT(r.ends_at, '%Y-%m-%dT%H:%i:%sZ') AS endsAt
     FROM event_bookings b JOIN event_revisions r ON r.id = b.revision_id
     LEFT JOIN enquiry_admin_users u ON u.id = b.checked_in_by
     WHERE b.event_id = ? ${where}
     ORDER BY FIELD(b.state, 'payment_review', 'confirmed', 'pending'), b.created_at DESC, b.id
     LIMIT ${pageSize} OFFSET ${(page - 1) * pageSize}`, values,
  );

  return (
    <>
      <Link href={`/admin/events/${id}`} className="text-sm text-[#00DBDC] hover:underline">Back to event</Link>
      <h1 className="mt-4 text-3xl font-semibold tracking-tight">{event.title} attendees</h1>
      <form action={filterAttendees.bind(null, id)} className="my-5 flex flex-wrap items-end gap-2">
        <label className="grid w-full max-w-sm gap-2 text-sm text-white/80">
          Find by mobile number or booking reference
          <input name="lookup" maxLength={40} defaultValue={lookup} className={adminInput} autoComplete="off" />
        </label>
        <button className={adminButton}>Find booking</button>
        <button name="clear" value="yes" className={adminSecondary}>Clear</button>
      </form>
      {typeof searchParams.message === "string" && <p role="alert" className="mb-4 text-sm text-red-300">{searchParams.message.slice(0, 240)}</p>}
      <div className="overflow-x-auto rounded-xl border border-white/10 bg-[#151515]">
        <table className="w-full min-w-[980px] text-left text-sm">
          <thead className="border-b border-white/10 text-white/65">
            <tr>{["Attendee", "Booking", "Tickets", "Payment", "Confirmation", "Check-in"].map((label) =>
              <th key={label} scope="col" className="px-4 py-3 font-medium">{label}</th>)}</tr>
          </thead>
          <tbody className="divide-y divide-white/10">
            {attendees.map((attendee) => {
              const action = attendeeAction.bind(null, id, attendee.id);
              const confirmed = attendee.state === "confirmed";
              return (
                <tr key={attendee.id} className="align-top">
                  <td className="space-y-1 px-4 py-4">
                    <p className="font-semibold">{attendee.name}</p>
                    <a className="block text-[#00DBDC]" href={`tel:${attendee.phone}`}>{attendee.phone}</a>
                    <p className="break-all text-xs text-white/65">{attendee.email}</p>
                  </td>
                  <td className="px-4 py-4">
                    <p className="break-all text-xs">{attendee.id}</p>
                    <p className="mt-1 text-xs text-white/65">{formatEventSchedule(attendee.startsAt, attendee.endsAt)}</p>
                  </td>
                  <td className="px-4 py-4">{attendee.quantity}</td>
                  <td className="px-4 py-4">
                    <p>{confirmed ? (attendee.amount ? formatTrialPrice(attendee.amount) : "Free") :
                      attendee.state === "payment_review" ? "Review required" : attendee.held ? "Pending" : "Hold expired"}</p>
                    {attendee.paymentId && <p className="mt-1 break-all text-xs text-white/65">{attendee.paymentId}</p>}
                  </td>
                  <td className="px-4 py-4">
                    {confirmed ? attendee.emailSent ? "Sent" : (
                      <>
                        <p className="text-white/70">Email pending</p>
                        {event.status !== "cancelled" && (
                          <form action={action} className="mt-1">
                            <button name="retryEmail" value="yes" className="text-xs text-[#00DBDC] underline">Retry email</button>
                          </form>
                        )}
                      </>
                    ) : "Awaiting confirmation"}
                  </td>
                  <td className="px-4 py-4">
                    {attendee.checkedInAt ? (
                      <>
                        <p className="text-[#00DBDC]">Checked in</p>
                        <p className="mt-1 text-xs text-white/65">{checkInTime.format(new Date(attendee.checkedInAt))} IST · {attendee.checkedInBy}</p>
                      </>
                    ) : confirmed && event.status !== "cancelled" ? (
                      <details>
                        <summary className="cursor-pointer text-[#00DBDC]">Check in</summary>
                        <form action={action} className="mt-2">
                          <button name="confirm" value="yes" className={adminButton}>
                            Confirm check-in{attendee.quantity > 1 ? ` for ${attendee.quantity}` : ""}
                          </button>
                        </form>
                      </details>
                    ) : "—"}
                  </td>
                </tr>
              );
            })}
            {!attendees.length && <tr><td colSpan={6} className="px-4 py-12 text-center text-white/65">No matching bookings.</td></tr>}
          </tbody>
        </table>
        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-white/10 px-4 py-3 text-xs text-white/70">
          <span>{counts[0].total} bookings</span>
          <div className="flex items-center gap-3">
            {page > 1 && <Link href={`${path}?page=${page - 1}`}>Previous</Link>}
            <span>Page {page} of {pages}</span>
            {page < pages && <Link href={`${path}?page=${page + 1}`}>Next</Link>}
          </div>
        </div>
      </div>
    </>
  );
}
