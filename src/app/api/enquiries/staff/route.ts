import { NextRequest, NextResponse } from "next/server";
import { handleEnquiryStaffStep } from "@/lib/enquiryService";

export const runtime = "nodejs";
export const preferredRegion = "bom1";
export const maxDuration = 30;

const headers = { "Cache-Control": "private, no-store" };
const errors: Record<string, { status: number; message: string }> = {
  ENQUIRY_ASSIGNMENT_EXPIRED: { status: 401, message: "This assignment session has expired. The enquiry was saved." },
  ENQUIRY_STAFF_UNAVAILABLE: { status: 409, message: "This staff member is no longer available. Refresh the staff list." },
  YOACTIV_OPTIONS_UNAVAILABLE: { status: 502, message: "Unable to load follow-up staff. Please try again." },
  YOACTIV_ENQUIRY_MAPPING_UNAVAILABLE: { status: 502, message: "YoActiv is missing an option for this enquiry. The enquiry was saved." },
  YOACTIV_ENQUIRY_REJECTED: { status: 502, message: "YoActiv declined the assignment. The enquiry was saved." },
};

export async function POST(request: NextRequest) {
  const body = await request.json().catch(() => null);
  const token = body?.token;
  if (typeof token !== "string" || !token) {
    return NextResponse.json({ success: false, ...errors.ENQUIRY_ASSIGNMENT_EXPIRED }, { status: 401, headers });
  }

  const staffId: unknown = body?.staffId;
  if (staffId !== undefined && (typeof staffId !== "number" || !Number.isSafeInteger(staffId) || staffId <= 0)) {
    return NextResponse.json({ success: false, message: "Choose a valid staff member." }, { status: 400, headers });
  }

  try {
    const data = await handleEnquiryStaffStep(token, staffId);
    return NextResponse.json({ success: true, data }, { headers });
  } catch (error) {
    const code = error instanceof Error ? error.message : "";
    const known = errors[code];
    if (!known) console.error("Enquiry staff step failed", { code: (error as { code?: string })?.code });
    return NextResponse.json({
      success: false,
      message: known?.message ?? "Unable to confirm the assignment. Please try again.",
    }, { status: known?.status ?? 500, headers });
  }
}
