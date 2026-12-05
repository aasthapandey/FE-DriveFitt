import { randomUUID } from "node:crypto";
import { cookies } from "next/headers";
import type { ResultSetHeader, RowDataPacket } from "mysql2";
import type { PoolConnection } from "mysql2/promise";
import { getConnection } from "@/lib/database";
import { ENQUIRY_ADMIN_COOKIE, getEnquiryAdminSession } from "@/lib/enquiryAdminService";
import { EventError, eventColumns, eventTransaction } from "./store";
import { dateTimeInput, type EventPageData, type RevisionState } from "./shared";

export async function getEventAdmin() {
  const admin = await getEnquiryAdminSession(cookies().get(ENQUIRY_ADMIN_COOKIE)?.value);
  if (!admin) return null;
  const pool = await getConnection();
  const [rows] = await pool.execute<(RowDataPacket & { checker: "sahil" | "shikhar" | "dev_techkat" })[]>(
    "SELECT checker FROM event_checkers WHERE admin_id = ?",
    [admin.id],
  );
  const checker = rows[0]?.checker;
  const isShikhar = checker === "shikhar" || /^shikhar(?:\s|$)/i.test(admin.name.trim());
  return { ...admin, canMake: !isShikhar, canCheck: Boolean(checker) };
}

type EventAdmin = NonNullable<Awaited<ReturnType<typeof getEventAdmin>>>;

export type AdminRevision = EventPageData & {
  state: RevisionState;
  reviewNote: string | null;
  selfReview: number;
  publishedRevisionId: number | null;
  activeTickets: number;
  version: number;
};

export async function listAdminEvents() {
  const pool = await getConnection();
  const [rows] = await pool.execute<(AdminRevision & RowDataPacket)[]>(
    `SELECT ${eventColumns}, r.state, e.published_revision_id AS publishedRevisionId
     FROM events e JOIN event_revisions r ON r.id = (
       SELECT MAX(id) FROM event_revisions WHERE event_id = e.id
     )
     ORDER BY e.created_at DESC, e.id`,
  );
  return rows;
}

export async function getAdminEvent(id: string, adminId: number) {
  const pool = await getConnection();
  const [rows] = await pool.execute<(RowDataPacket & AdminRevision)[]>(
    `SELECT ${eventColumns}, r.state, r.review_note AS reviewNote, e.published_revision_id AS publishedRevisionId,
       (SELECT COALESCE(MAX(id), 0) FROM event_audit WHERE event_id = e.id AND action <> 'checked_in') AS version,
       CAST(EXISTS(SELECT 1 FROM event_revision_editors WHERE revision_id = r.id AND admin_id = ?)
        OR r.submitted_by <=> ? AS UNSIGNED) AS selfReview,
       COALESCE((SELECT SUM(b.quantity) FROM event_bookings b WHERE b.event_id = e.id
         AND (b.state = 'confirmed' OR (b.state = 'pending' AND b.reserved_until > UTC_TIMESTAMP(3)))), 0) AS activeTickets
     FROM events e JOIN event_revisions r ON r.event_id = e.id
     WHERE e.id = ? ORDER BY r.id DESC LIMIT 1`, [adminId, adminId, id],
  );
  return rows[0] ?? null;
}

export async function listEventAudit(id: string) {
  const pool = await getConnection();
  const [rows] = await pool.execute<(RowDataPacket & {
    id: number; admin: string; action: string; note: string | null; occurredAt: string;
  })[]>(
    `SELECT a.id, u.name AS admin, a.action, a.note,
      DATE_FORMAT(a.occurred_at, '%Y-%m-%dT%H:%i:%sZ') AS occurredAt
     FROM event_audit a JOIN enquiry_admin_users u ON u.id = a.admin_id
     WHERE a.event_id = ? AND a.action <> 'checked_in' ORDER BY a.id DESC LIMIT 30`, [id],
  );
  return rows;
}

const adminText = (form: FormData, name: string) => String(form.get(name) ?? "").trim();

function positiveInteger(value: string, max: number) {
  const count = Number(value);
  return /^\d+$/.test(value) && count > 0 && count <= max ? count : null;
}

function utcFromIst(value: string) {
  if (!/^20\d{2}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(value)) return null;
  const parsed = new Date(`${value}:00+05:30`);
  if (!Number.isFinite(parsed.getTime()) || dateTimeInput(parsed.toISOString()) !== value) return null;
  return parsed.toISOString().slice(0, 19).replace("T", " ");
}

async function readCreative(file: FormDataEntryValue | null) {
  if (!file || typeof file === "string" || !file.size) return null;
  if (file.size > 900 * 1024) throw new EventError("Choose an image up to 900 KB.", 400);
  const data = Buffer.from(await file.arrayBuffer());
  let type;
  if (data.subarray(0, 3).equals(Buffer.from([0xff, 0xd8, 0xff]))) type = "image/jpeg";
  if (data.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))) type = "image/png";
  if (data.subarray(0, 4).toString() === "RIFF" && data.subarray(8, 12).toString() === "WEBP") type = "image/webp";
  if (!type) throw new EventError("Choose a JPEG, PNG or WebP image.", 400);
  return { type, data };
}

async function readDraft(form: FormData) {
  const title = adminText(form, "title");
  const description = adminText(form, "description");
  const venue = adminText(form, "venue");
  if (!title || title.length > 100 || !description || description.length > 4000 || !venue || venue.length > 300) {
    throw new EventError("Enter the title, description and venue within the field limits.", 400);
  }
  const starts = utcFromIst(adminText(form, "startsAt"));
  const ends = utcFromIst(adminText(form, "endsAt"));
  if (!starts || !ends || starts >= ends) throw new EventError("Enter valid event times in IST, with the end after the start.", 400);
  const pricing = adminText(form, "pricing");
  const price = adminText(form, "price");
  if (pricing !== "free" && (pricing !== "paid" || !/^\d{1,5}(?:\.\d{1,2})?$/.test(price) || Number(price) < 1)) {
    throw new EventError("Choose free registration or enter a price of at least ₹1 per ticket.", 400);
  }
  const capacityInput = adminText(form, "capacity");
  const capacity = capacityInput ? positiveInteger(capacityInput, 100_000) : null;
  const maxTickets = positiveInteger(adminText(form, "maxTickets"), 100);
  if ((capacityInput && capacity === null) || !maxTickets || (capacity !== null && capacity < maxTickets)) {
    throw new EventError("Check the event capacity and maximum tickets per booking.", 400);
  }
  return {
    title, description, venue, starts, ends, capacity, maxTickets,
    pricePaise: pricing === "free" ? 0 : Math.round(Number(price) * 100),
    creative: await readCreative(form.get("creative")),
  };
}

type LockedEvent = RowDataPacket & { status: EventPageData["status"]; published_revision_id: number | null; registration_closed: number };
type LockedRevision = RowDataPacket & {
  id: number; state: RevisionState; submitted_by: number | null; creative_id: string | null;
  capacity: number | null; ended: number;
};

async function lockEvent(connection: PoolConnection, id: string) {
  const [events] = await connection.execute<LockedEvent[]>(
    "SELECT status, published_revision_id, registration_closed FROM events WHERE id = ? FOR UPDATE", [id],
  );
  if (!events[0]) throw new EventError("Event unavailable.", 404);
  const [revisions] = await connection.execute<LockedRevision[]>(
    `SELECT id, state, submitted_by, creative_id, capacity, ends_at <= UTC_TIMESTAMP() AS ended
     FROM event_revisions WHERE event_id = ? ORDER BY id DESC LIMIT 1 FOR UPDATE`, [id],
  );
  return { event: events[0], revision: revisions[0] };
}

async function createEvent(connection: PoolConnection, id: string, title: string) {
  const stem = title.normalize("NFKD").replace(/[\u0300-\u036f]/g, "").toLowerCase()
    .replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "") || "event";
  try {
    await connection.execute("INSERT INTO events (id, slug) VALUES (?, ?)", [id, stem]);
  } catch (error) {
    if ((error as { code?: string }).code !== "ER_DUP_ENTRY") throw error;
    await connection.execute("INSERT INTO events (id, slug) VALUES (?, ?)", [id, `${stem}-${id.slice(0, 8)}`]);
  }
}

async function audit(
  connection: PoolConnection, eventId: string, revisionId: number | null,
  adminId: number, action: string, note: string | null = null,
) {
  await connection.execute(
    `INSERT INTO event_audit (event_id, revision_id, admin_id, action, note, occurred_at)
     VALUES (?, ?, ?, ?, ?, UTC_TIMESTAMP(3))`, [eventId, revisionId, adminId, action, note],
  );
}

async function checkVersion(connection: PoolConnection, id: string, form: FormData) {
  const [rows] = await connection.execute<(RowDataPacket & { version: number })[]>(
    "SELECT COALESCE(MAX(id), 0) AS version FROM event_audit WHERE event_id = ? AND action <> 'checked_in'", [id],
  );
  if (String(rows[0].version) !== adminText(form, "version")) {
    throw new EventError("The event changed. Reload before continuing.");
  }
}

export async function saveEventDraft(admin: EventAdmin, id: string | null, form: FormData) {
  if (!admin.canMake) throw new EventError("Your account cannot edit event drafts.", 403);
  const draft = await readDraft(form);
  const eventId = id ?? randomUUID();

  return eventTransaction(async (connection) => {
    let revision: LockedRevision | undefined;
    if (id) {
      const current = await lockEvent(connection, id);
      revision = current.revision;
      if (current.event.status === "cancelled" || revision.state === "review") {
        throw new EventError("This event cannot be edited in its current state.");
      }
      if (String(revision.id) !== adminText(form, "revisionId")) {
        throw new EventError("The draft changed. Reload the event before saving.");
      }
      await checkVersion(connection, id, form);
    } else {
      await createEvent(connection, eventId, draft.title);
    }

    let creativeId = revision?.creative_id ?? null;
    if (draft.creative) {
      creativeId = randomUUID();
      await connection.execute(
        "INSERT INTO event_creatives (id, event_id, content_type, content) VALUES (?, ?, ?, ?)",
        [creativeId, eventId, draft.creative.type, draft.creative.data],
      );
    }

    const values = [draft.title, draft.description, draft.starts, draft.ends, draft.venue,
      draft.pricePaise, draft.capacity, draft.maxTickets, creativeId];
    let revisionId: number;
    if (revision && revision.state !== "approved") {
      revisionId = revision.id;
      await connection.execute(
        `UPDATE event_revisions SET title = ?, description = ?, starts_at = ?, ends_at = ?, venue = ?,
           price_paise = ?, capacity = ?, max_tickets = ?, creative_id = ?
         WHERE id = ?`, [...values, revisionId],
      );
    } else {
      const [result] = await connection.execute<ResultSetHeader>(
        `INSERT INTO event_revisions
         (title, description, starts_at, ends_at, venue, price_paise, capacity, max_tickets, creative_id, event_id)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`, [...values, eventId],
      );
      revisionId = result.insertId;
    }
    await connection.execute(
      "INSERT IGNORE INTO event_revision_editors (revision_id, admin_id) VALUES (?, ?)", [revisionId, admin.id],
    );
    await audit(connection, eventId, revisionId, admin.id, "saved");
    return eventId;
  });
}

export async function changeEventState(admin: EventAdmin, id: string, form: FormData) {
  const action = adminText(form, "action");
  const note = adminText(form, "note");
  await eventTransaction(async (connection) => {
    const { event, revision } = await lockEvent(connection, id);
    if (String(revision.id) !== adminText(form, "revisionId") || event.status === "cancelled") {
      throw new EventError("The event changed. Reload before continuing.");
    }
    await checkVersion(connection, id, form);
    if (action === "submitted") {
      if (!admin.canMake || (revision.state !== "draft" && revision.state !== "returned")) {
        throw new EventError("This version cannot be submitted for review.");
      }
      if (!revision.creative_id) throw new EventError("Add an event creative before submitting.");
      await connection.execute(
        "UPDATE event_revisions SET state = 'review', submitted_by = ?, review_note = NULL WHERE id = ?",
        [admin.id, revision.id],
      );
    } else if (action === "returned" || action === "published") {
      if (!admin.canCheck || revision.state !== "review") throw new EventError("This version is not available for your review.", 403);
      const [editors] = await connection.execute<RowDataPacket[]>(
        "SELECT 1 FROM event_revision_editors WHERE revision_id = ? AND admin_id = ?", [revision.id, admin.id],
      );
      if (editors.length || revision.submitted_by === admin.id) throw new EventError("Another checker must review your work.", 403);
      if (action === "returned") {
        if (!note || note.length > 500) throw new EventError("Enter a review note up to 500 characters.", 400);
        await connection.execute(
          "UPDATE event_revisions SET state = 'returned', review_note = ? WHERE id = ?", [note, revision.id],
        );
      } else {
        if (revision.ended) throw new EventError("Change the event dates before publishing.");
        if (!revision.creative_id) throw new EventError("Add an event creative before publishing.");
        if (revision.capacity !== null) {
          const [rows] = await connection.execute<(RowDataPacket & { booked: number })[]>(
            `SELECT COALESCE(SUM(quantity), 0) AS booked FROM event_bookings WHERE event_id = ?
              AND (state = 'confirmed' OR (state = 'pending' AND reserved_until > UTC_TIMESTAMP(3)))`, [id],
          );
          if (Number(rows[0].booked) > revision.capacity) throw new EventError("Capacity is below the number of confirmed and held tickets.");
        }
        await connection.execute("UPDATE event_revisions SET state = 'approved' WHERE id = ?", [revision.id]);
        await connection.execute("UPDATE events SET status = 'published', published_revision_id = ? WHERE id = ?", [revision.id, id]);
      }
    } else if (action === "unpublished" || action === "cancelled") {
      if (!admin.canCheck || !event.published_revision_id || adminText(form, "confirm") !== "yes" ||
          (action === "unpublished" && event.status !== "published")) {
        throw new EventError("Confirm the event status change as an authorized checker.", 403);
      }
      await connection.execute("UPDATE events SET status = ? WHERE id = ?", [action, id]);
    } else if (action === "closed" || action === "reopened") {
      if (!admin.canCheck || event.status !== "published") throw new EventError("This event is not available for registration changes.", 403);
      await connection.execute("UPDATE events SET registration_closed = ? WHERE id = ?", [action === "closed", id]);
    } else {
      throw new EventError("Choose a valid action.", 400);
    }
    await audit(connection, id, revision.id, admin.id, action, action === "returned" ? note : null);
  });
}

export async function checkInAttendee(admin: EventAdmin, eventId: string, bookingId: string) {
  await eventTransaction(async (connection) => {
    const { event } = await lockEvent(connection, eventId);
    if (event.status === "cancelled") throw new EventError("This event has been cancelled.");
    const [result] = await connection.execute<ResultSetHeader>(
      `UPDATE event_bookings SET checked_in_at = UTC_TIMESTAMP(3), checked_in_by = ?
       WHERE event_id = ? AND id = ? AND state = 'confirmed' AND checked_in_at IS NULL`,
      [admin.id, eventId, bookingId],
    );
    if (!result.affectedRows) throw new EventError("The booking is already checked in or cannot be checked in.");
    await audit(connection, eventId, null, admin.id, "checked_in", bookingId);
  });
}
