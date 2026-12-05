import type { RowDataPacket } from "mysql2";
import type { Pool, PoolConnection } from "mysql2/promise";
import { getConnection } from "@/lib/database";
import type { EventPageData } from "./shared";

export async function eventTicketInventory(
  connection: Pick<Pool | PoolConnection, "execute">, eventId: string, requestId: string | null = null,
) {
  const [rows] = await connection.execute<(RowDataPacket & { active: number; held: number })[]>(
    `SELECT COALESCE(SUM(quantity), 0) AS active,
            COALESCE(SUM(CASE WHEN request_id = ? AND state = 'pending' THEN quantity ELSE 0 END), 0) AS held
     FROM event_bookings WHERE event_id = ?
       AND (state = 'confirmed' OR (state = 'pending' AND reserved_until > UTC_TIMESTAMP(3)))`,
    [requestId, eventId],
  );
  return { active: Number(rows[0].active), held: Number(rows[0].held) };
}

export async function getEventAvailability(event: EventPageData, requestId: string | null = null) {
  if (event.capacity === null) return { remainingTickets: null, heldTickets: 0 };
  const { active, held } = await eventTicketInventory(await getConnection(), event.eventId, requestId);
  return { remainingTickets: Math.max(0, event.capacity - active), heldTickets: held };
}

export class EventError extends Error {
  constructor(message: string, public status = 409) {
    super(message);
  }
}

export async function eventTransaction<T>(run: (connection: PoolConnection) => Promise<T>) {
  const pool = await getConnection();
  const connection = await pool.getConnection();
  try {
    await connection.beginTransaction();
    const result = await run(connection);
    await connection.commit();
    return result;
  } catch (error) {
    await connection.rollback();
    throw error;
  } finally {
    connection.release();
  }
}

export const eventColumns = `e.id AS eventId, e.slug, e.status, e.registration_closed AS registrationClosed,
  r.id AS revisionId, r.title, r.description, r.venue, r.price_paise AS pricePaise,
  r.capacity, r.max_tickets AS maxTickets, r.creative_id AS creativeId,
  DATE_FORMAT(r.starts_at, '%Y-%m-%dT%H:%i:%sZ') AS startsAt,
  DATE_FORMAT(r.ends_at, '%Y-%m-%dT%H:%i:%sZ') AS endsAt`;

const localPreview = process.env.NODE_ENV === "development" && !process.env.DB_HOST && !process.env.DB_USER;
export const blitzPreview: EventPageData = {
  eventId: "ec68d9b0-ad97-4599-9a5d-4f964e477920",
  revisionId: 0,
  slug: "blitz-2-0",
  title: "Blitz 2.0",
  description: "Event by DriveFITT",
  venue: "M3M 65th Avenue, Sector 65, Gurugram",
  startsAt: "2026-12-13T04:30:00Z",
  endsAt: "2026-12-13T12:30:00Z",
  pricePaise: 49_900,
  capacity: null,
  maxTickets: 6,
  registrationClosed: 0,
  status: "published",
  creativeId: null,
};

export async function getPublicEvent(slug: string): Promise<EventPageData | null> {
  if (localPreview) return slug === blitzPreview.slug ? blitzPreview : null;
  const pool = await getConnection();
  const [rows] = await pool.execute<(EventPageData & RowDataPacket)[]>(
    `SELECT ${eventColumns} FROM events e
     JOIN event_revisions r ON r.id = e.published_revision_id AND r.event_id = e.id
     WHERE e.slug = ? AND e.status IN ('published', 'cancelled')`, [slug],
  );
  return rows[0] ?? null;
}

export async function listPublicEvents(): Promise<EventPageData[]> {
  if (localPreview) return [blitzPreview];
  const pool = await getConnection();
  const [rows] = await pool.execute<(EventPageData & RowDataPacket)[]>(
    `SELECT ${eventColumns} FROM events e
     JOIN event_revisions r ON r.id = e.published_revision_id AND r.event_id = e.id
     WHERE e.status = 'published' AND r.ends_at > UTC_TIMESTAMP()
     ORDER BY r.starts_at, e.slug`,
  );
  return rows;
}
