import type { RowDataPacket } from "mysql2";
import { getConnection } from "@/lib/database";
import { getEventAdmin } from "@/lib/events/admin";
import { isEventId } from "@/lib/events/shared";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(_request: Request, { params }: { params: { id: string } }) {
  if (!isEventId(params.id)) return new Response(null, { status: 404 });
  const pool = await getConnection();
  const [rows] = await pool.execute<(RowDataPacket & { type: string; content: Buffer; published: number })[]>(
    `SELECT c.content_type AS type, c.content,
      (e.status IN ('published', 'cancelled') AND r.creative_id = c.id) AS published
     FROM event_creatives c JOIN events e ON e.id = c.event_id
     LEFT JOIN event_revisions r ON r.id = e.published_revision_id
     WHERE c.id = ?`, [params.id],
  );
  const creative = rows[0];
  if (!creative || (!creative.published && !await getEventAdmin())) return new Response(null, { status: 404 });
  return new Response(new Uint8Array(creative.content), {
    headers: {
      "Content-Type": creative.type,
      "Cache-Control": "private, no-store",
      "X-Content-Type-Options": "nosniff",
    },
  });
}
