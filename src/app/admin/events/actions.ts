"use server";

import { cookies } from "next/headers";
import { notFound, redirect } from "next/navigation";
import { getEventAdmin, saveEventDraft, changeEventState, checkInAttendee } from "@/lib/events/admin";
import { deliverEventConfirmation } from "@/lib/events/email";
import { normalizeIndianPhone } from "@/lib/enquiryService";
import { getConnection } from "@/lib/database";
import type { RowDataPacket } from "mysql2";
import { isEventId } from "@/lib/events/shared";
import { EventError } from "@/lib/events/store";

async function requireAdmin() {
  const admin = await getEventAdmin();
  if (!admin) redirect("/admin/enquiries");
  return admin;
}

function actionError(error: unknown) {
  if (error instanceof EventError) return error.message;
  console.error("Event admin action failed", { code: (error as { code?: string }).code });
  return "The event could not be updated. Please try again.";
}

export async function saveDraft(id: string | null, form: FormData) {
  if (id && !isEventId(id)) notFound();
  const admin = await requireAdmin();
  let eventId;
  try {
    eventId = await saveEventDraft(admin, id, form);
  } catch (error) {
    return actionError(error);
  }
  redirect(`/admin/events/${eventId}`);
}

export async function updateEvent(id: string, form: FormData) {
  if (!isEventId(id)) notFound();
  const admin = await requireAdmin();
  const path = `/admin/events/${id}`;
  try {
    await changeEventState(admin, id, form);
  } catch (error) {
    redirect(`${path}?message=${encodeURIComponent(actionError(error))}`);
  }
  redirect(path);
}

export async function filterAttendees(id: string, form: FormData) {
  if (!isEventId(id)) notFound();
  await requireAdmin();
  const path = `/admin/events/${id}/attendees`;
  const lookup = form.get("clear") ? "" : String(form.get("lookup") ?? "").trim();
  const filter = isEventId(lookup.toLowerCase()) ? lookup.toLowerCase() : normalizeIndianPhone(lookup);
  cookies().set("drivefitt_event_attendee_filter", filter ?? "", {
    path, maxAge: filter ? 600 : 0, httpOnly: true, sameSite: "strict",
    secure: process.env.NODE_ENV === "production",
  });
  redirect(lookup && !filter ? `${path}?message=Enter+a+mobile+number+or+booking+reference.` : path);
}

export async function attendeeAction(id: string, booking: string, form: FormData) {
  if (!isEventId(id) || !isEventId(booking)) notFound();
  const admin = await requireAdmin();
  const path = `/admin/events/${id}/attendees`;
  try {
    if (form.get("confirm") === "yes") {
      await checkInAttendee(admin, id, booking);
    } else if (form.get("retryEmail") === "yes") {
      const pool = await getConnection();
      const [rows] = await pool.execute<RowDataPacket[]>(
        "SELECT id FROM event_bookings WHERE id = ? AND event_id = ? AND state = 'confirmed' AND email_sent_at IS NULL",
        [booking, id],
      );
      if (!rows.length || !await deliverEventConfirmation(booking, "/admin/events/attendees")) {
        throw new EventError("Confirmation is already sent or another attempt is in progress.");
      }
    } else {
      throw new EventError("Confirm check-in before continuing.", 400);
    }
  } catch (error) {
    redirect(`${path}?message=${encodeURIComponent(actionError(error))}`);
  }
  redirect(path);
}
