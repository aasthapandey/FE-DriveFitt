import { NextRequest, NextResponse } from "next/server";
import { waitUntil } from "@vercel/functions";
import { executeQuery } from "@/lib/database";
import { EXCLUDED_ENQUIRY_TEST_PHONE } from "@/lib/enquiryConfig";
import { assignAndSyncEnquiry, readEnquiryStaffAssignment } from "@/lib/enquiryService";
import { fetchYoactivEnquiryOptions } from "@/lib/yoactivService";
import { readEnquiryClassification } from "@/types/enquiry";
import {
  ENQUIRY_ADMIN_COOKIE,
  ENQUIRY_ADMIN_SESSION_SECONDS,
  getEnquiryAdminSession,
  sendEnquiryAdminOtp,
  verifyEnquiryAdminToken,
  verifyEnquiryAdminOtp,
} from "@/lib/enquiryAdminService";

export const runtime = "nodejs";
export const preferredRegion = "bom1";
export const maxDuration = 30;
export const dynamic = "force-dynamic";

interface LeadRow {
  id: number;
  name: string;
  phone: string;
  email: string;
  gender: string;
  enquiry_type: string;
  customer_type: string | null;
  source_label: string;
  submitted_at: Date | string;
}

interface AssignableLeadRow extends LeadRow {
  crm_status: string | null;
  crm_summary: string | null;
}

const noStoreHeaders = { "Cache-Control": "private, no-store, max-age=0" };

const parseFilters = (request: NextRequest) => {
  const search = (request.nextUrl.searchParams.get("search") || "").trim().slice(0, 100);
  const from = request.nextUrl.searchParams.get("from") || "";
  const to = request.nextUrl.searchParams.get("to") || "";
  const validDate = /^\d{4}-\d{2}-\d{2}$/;
  return {
    search,
    from: validDate.test(from) ? from : "",
    to: validDate.test(to) ? to : "",
  };
};

const buildWhere = (filters: ReturnType<typeof parseFilters>) => {
  const clauses: string[] = [];
  const params: Array<string | number> = [];
  if (filters.search) {
    clauses.push("(e.name LIKE ? OR e.email LIKE ? OR p.phone LIKE ?)");
    const value = `%${filters.search}%`;
    params.push(value, value, value);
  }
  if (filters.from) {
    clauses.push("e.submitted_at >= ?");
    params.push(`${filters.from} 00:00:00`);
  }
  if (filters.to) {
    clauses.push("e.submitted_at < DATE_ADD(?, INTERVAL 1 DAY)");
    params.push(`${filters.to} 00:00:00`);
  }
  return { sql: clauses.length ? `WHERE ${clauses.join(" AND ")}` : "", params };
};

const csvCell = (value: unknown) => {
  let text = value instanceof Date ? value.toISOString() : String(value ?? "");
  if (/^[=+\-@]/.test(text)) text = `'${text}`;
  return `"${text.replace(/"/g, '""')}"`;
};

const indiaDateKey = (value: Date | string) =>
  new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Kolkata",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date(value));

const listLeads = async (
  request: NextRequest,
  admin: { adminId: number; phone: string; loginAt: string },
) => {
  const filters = parseFilters(request);
  const where = buildWhere(filters);
  const filterSql = where.sql ? `AND ${where.sql.slice("WHERE ".length)}` : "";
  const rows = await executeQuery<AssignableLeadRow[]>(
    `SELECT e.id, e.name, p.phone, e.email, e.gender, e.enquiry_type, e.customer_type,
            e.source_label, e.submitted_at, crm.status AS crm_status, crm.response_summary AS crm_summary
     FROM enquiry_admin_users a
     CROSS JOIN enquiries e
     INNER JOIN enquiry_prospects p ON p.id = e.prospect_id
     LEFT JOIN enquiry_crm_sync crm ON crm.enquiry_id = e.id AND crm.provider = 'yoactiv'
     WHERE a.id = ? AND a.phone = ? AND a.active = TRUE
       AND a.last_login_at = ?
       AND p.phone <> ?
     ${filterSql}
     ORDER BY e.submitted_at DESC
     LIMIT 1000`,
    [
      admin.adminId,
      admin.phone,
      new Date(admin.loginAt),
      EXCLUDED_ENQUIRY_TEST_PHONE,
      ...where.params,
    ],
  );

  const today = indiaDateKey(new Date());
  const submittedToday = rows.filter(
    (row) => indiaDateKey(row.submitted_at) === today,
  ).length;

  return NextResponse.json(
    {
      success: true,
      data: {
        leads: rows.map((row) => {
          const { enquiryType, customerType } = readEnquiryClassification(row.enquiry_type, row.customer_type);
          return {
            id: row.id,
            name: row.name,
            phone: row.phone,
            email: row.email,
            gender: row.gender,
            enquiryType: enquiryType?.label ?? "",
            customerType: customerType?.label ?? "",
            source: row.source_label,
            submittedAt: row.submitted_at,
            canAssignStaff: row.crm_status === "awaiting_staff",
            followUpStaff: readEnquiryStaffAssignment(row.crm_summary),
          };
        }),
        pagination: { page: 1, pageSize: 1000, total: rows.length },
        summary: {
          total: rows.length,
          today: submittedToday,
        },
      },
    },
    { headers: noStoreHeaders },
  );
};

const exportLeads = async (
  request: NextRequest,
  admin: { adminId: number; phone: string; loginAt: string },
) => {
  const where = buildWhere(parseFilters(request));
  const filterSql = where.sql ? `AND ${where.sql.slice("WHERE ".length)}` : "";
  const rows = await executeQuery<LeadRow[]>(
    `SELECT e.id, e.name, p.phone, e.email, e.gender, e.enquiry_type, e.customer_type,
            e.source_label, e.submitted_at
     FROM enquiry_admin_users a
     CROSS JOIN enquiries e
     INNER JOIN enquiry_prospects p ON p.id = e.prospect_id
     WHERE a.id = ? AND a.phone = ? AND a.active = TRUE
       AND a.last_login_at = ?
       AND p.phone <> ?
     ${filterSql}
     ORDER BY e.submitted_at DESC
     LIMIT 5000`,
    [
      admin.adminId,
      admin.phone,
      new Date(admin.loginAt),
      EXCLUDED_ENQUIRY_TEST_PHONE,
      ...where.params,
    ],
  );
  const headings = [
    "Submitted at",
    "Name",
    "Contact number",
    "Email",
    "Gender",
    "Enquiry type",
    "Customer type",
    "Lead source",
  ];
  const lines = [
    headings.map(csvCell).join(","),
    ...rows.map((row) => {
      const { enquiryType, customerType } = readEnquiryClassification(row.enquiry_type, row.customer_type);
      return [
        row.submitted_at,
        row.name,
        row.phone,
        row.email,
        row.gender,
        enquiryType?.value,
        customerType?.value,
        row.source_label,
      ]
        .map(csvCell)
        .join(",");
    }),
  ];
  return new NextResponse(`\uFEFF${lines.join("\r\n")}`, {
    headers: {
      ...noStoreHeaders,
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="drivefitt-enquiries-${new Date()
        .toISOString()
        .slice(0, 10)}.csv"`,
    },
  });
};

export async function GET(request: NextRequest) {
  try {
    const token = request.cookies.get(ENQUIRY_ADMIN_COOKIE)?.value;
    const tokenPayload = verifyEnquiryAdminToken(token);
    if (!tokenPayload) {
      return NextResponse.json(
        { success: false, message: "Authentication required." },
        { status: 401, headers: noStoreHeaders },
      );
    }

    const view = request.nextUrl.searchParams.get("view") || "session";
    if (view === "list") return await listLeads(request, tokenPayload);
    if (view === "export") return exportLeads(request, tokenPayload);
    const admin = await getEnquiryAdminSession(token);
    if (!admin) {
      return NextResponse.json(
        { success: false, message: "Authentication required." },
        { status: 401, headers: noStoreHeaders },
      );
    }
    if (view === "staff") {
      const options = await fetchYoactivEnquiryOptions();
      return NextResponse.json({ success: true, data: options.staff }, { headers: noStoreHeaders });
    }
    return NextResponse.json(
      { success: true, data: { admin } },
      { headers: noStoreHeaders },
    );
  } catch (error) {
    console.error("Enquiry admin request failed:", error);
    return NextResponse.json(
      { success: false, message: "Unable to load the dashboard." },
      { status: 500, headers: noStoreHeaders },
    );
  }
}

async function assignStaff(request: NextRequest, body: Record<string, unknown>) {
  const admin = await getEnquiryAdminSession(request.cookies.get(ENQUIRY_ADMIN_COOKIE)?.value);
  if (!admin) {
    return NextResponse.json({ success: false, message: "Authentication required." }, { status: 401, headers: noStoreHeaders });
  }

  const { enquiryId, staffId } = body;
  if (typeof enquiryId !== "number" || !Number.isSafeInteger(enquiryId) || enquiryId <= 0 ||
      typeof staffId !== "number" || !Number.isSafeInteger(staffId) || staffId <= 0) {
    return NextResponse.json({ success: false, message: "Choose a valid staff member." }, { status: 400, headers: noStoreHeaders });
  }

  try {
    const result = await assignAndSyncEnquiry(enquiryId, staffId);
    return NextResponse.json({ success: true, data: result }, { headers: noStoreHeaders });
  } catch (error) {
    const code = error instanceof Error ? error.message : "";
    const messages: Record<string, string> = {
      ENQUIRY_ASSIGNMENT_UNAVAILABLE: "This enquiry is already being handled. Refresh the list to see its current assignment.",
      ENQUIRY_STAFF_UNAVAILABLE: "This staff member is no longer available. Refresh the list and choose another.",
      YOACTIV_OPTIONS_UNAVAILABLE: "Unable to load YoActiv staff. Please try again.",
      YOACTIV_ENQUIRY_MAPPING_UNAVAILABLE: "YoActiv is missing an option for this enquiry. Ask the club to check its CRM settings.",
      YOACTIV_ENQUIRY_REJECTED: "YoActiv declined this enquiry. Check its details before trying again.",
    };
    if (!messages[code]) console.error("Enquiry staff assignment failed", { enquiryId, code: (error as { code?: string })?.code });
    const status = code === "ENQUIRY_ASSIGNMENT_UNAVAILABLE" || code === "ENQUIRY_STAFF_UNAVAILABLE" ? 409 : 502;
    return NextResponse.json({
      success: false,
      message: messages[code] || "Unable to confirm the assignment. Refresh the enquiry list.",
    }, { status, headers: noStoreHeaders });
  }
}

export async function POST(request: NextRequest) {
  let body: Record<string, unknown>;
  try {
    const value: unknown = await request.json();
    if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error("INVALID_REQUEST");
    body = value as Record<string, unknown>;
  } catch {
    return NextResponse.json(
      { success: false, message: "Invalid request." },
      { status: 400, headers: noStoreHeaders },
    );
  }

  const action = typeof body.action === "string" ? body.action : "";
  if (action === "assign_staff") return assignStaff(request, body);
  if (action === "logout") {
    const response = NextResponse.json(
      { success: true, message: "Signed out." },
      { headers: noStoreHeaders },
    );
    response.cookies.set(ENQUIRY_ADMIN_COOKIE, "", { path: "/", maxAge: 0 });
    return response;
  }

  try {
    const phone = typeof body.phone === "string" ? body.phone : "";
    if (action === "send_otp") {
      const recordDelivery = await sendEnquiryAdminOtp(phone);
      if (recordDelivery) waitUntil(recordDelivery());
      return NextResponse.json(
        recordDelivery
          ? { success: true, message: "OTP sent on WhatsApp." }
          : { success: true, data: { delivery: "local" } },
        { headers: noStoreHeaders },
      );
    }
    if (action === "verify_otp") {
      const otp = typeof body.otp === "string" ? body.otp : "";
      const result = await verifyEnquiryAdminOtp(phone, otp);
      const response = NextResponse.json(
        { success: true, message: "Signed in.", data: { admin: result.admin } },
        { headers: noStoreHeaders },
      );
      response.cookies.set(ENQUIRY_ADMIN_COOKIE, result.token, {
        httpOnly: true,
        secure: process.env.NODE_ENV === "production",
        sameSite: "strict",
        path: "/",
        maxAge: ENQUIRY_ADMIN_SESSION_SECONDS,
      });
      return response;
    }
    return NextResponse.json(
      { success: false, message: "Invalid request." },
      { status: 400, headers: noStoreHeaders },
    );
  } catch (error) {
    const code = error instanceof Error ? error.message : "UNKNOWN";
    if (!["UNAUTHORIZED", "INVALID_OTP", "OTP_DELIVERY_FAILED"].includes(code)) {
      console.error("Enquiry admin authentication failed:", error);
    }
    const message =
      code === "INVALID_OTP"
        ? "The OTP is invalid or has expired."
        : code === "OTP_DELIVERY_FAILED"
          ? "We could not send the OTP. Please try again."
          : "Unable to sign in with this mobile number.";
    return NextResponse.json(
      { success: false, message },
      { status: code === "OTP_DELIVERY_FAILED" ? 502 : 401, headers: noStoreHeaders },
    );
  }
}
