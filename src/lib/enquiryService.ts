import crypto from "crypto";
import jwt from "jsonwebtoken";
import { privacyData } from "@/data/privacy";
import { termsData } from "@/data/terms";
import { executeQuery, getConnection } from "@/lib/database";
import { EXCLUDED_ENQUIRY_TEST_PHONE } from "@/lib/enquiryConfig";
import { otpService } from "@/lib/otpService";
import { smsService } from "@/lib/smsService";
import {
  buildYoactivEnquiryPayload,
  createYoactivEnquiry,
  fetchYoactivEnquiryOptions,
  fetchYoactivMemberByPhone,
} from "@/lib/yoactivService";
import { OTPPurpose } from "@/types/auth";
import {
  readEnquiryClassification,
  EnquiryGender,
  EnquirySource,
  EnquiryStaffOption,
  EnquiryStaffStep,
  EnquirySubmission,
  EnquiryVerificationPayload,
} from "@/types/enquiry";

const TERMS_URL = "/terms";
const TERMS_VERSION = process.env.ENQUIRY_TERMS_VERSION || "enquiry-2026-09";
const OTP_EXPIRY_MINUTES = 5;
const DEV_SOURCES: EnquirySource[] = [
  ...[
    ["Social Media", "social-media"],
    ["Walk-by", "walk-by"],
    ["Website", "website"],
    ["Phone", "phone"],
    ["Referral", "referral"],
    ["Event", "event"],
    ["Others", "others"],
  ].map(([label, slug], index) => ({
    id: index + 1,
    label,
    slug,
    active: true,
    sortOrder: (index + 1) * 10,
  })),
];

interface ConsentTokenPayload {
  kind: "enquiry_consent";
  phone: string;
  acceptedAt: string;
  termsVersion: string;
  termsHash: string;
}

interface ResultHeader {
  insertId: number;
  affectedRows: number;
}

interface DatabaseError extends Error {
  code?: string;
}

interface ProspectPrefill {
  name: string;
  email: string;
  gender?: EnquiryGender;
}

const getTokenSecret = () => {
  const value = process.env.JWT_SECRET;
  if (!value) {
    if (process.env.NODE_ENV !== "production") {
      return "drivefitt-enquiry-local-development-only-secret";
    }
    throw new Error("Missing JWT_SECRET");
  }
  return value;
};

const getTermsHash = () =>
  crypto
    .createHash("sha256")
    .update(
      `${termsData.policySection?.htmlContent || ""}\n${privacyData.policySection?.htmlContent || ""}`,
    )
    .digest("hex");

const isUuid = (value: string) =>
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(
    value,
  );

const normalizeGender = (value: string | null): EnquiryGender | undefined => {
  const normalized = value?.trim().toLowerCase().replace(/[ -]+/g, "_");
  if (normalized === "male" || normalized === "female") return normalized;
  if (normalized === "prefer_not_to_say") return normalized;
  return undefined;
};

const getProspectPrefill = async (phone: string): Promise<ProspectPrefill | null> => {
  const prospects = await executeQuery<
    Array<{ name: string; email: string; gender: string | null }>
  >(
    `SELECT name, email, gender
     FROM enquiry_prospects
     WHERE phone = ?
     LIMIT 1`,
    [phone],
  );
  if (prospects[0]) {
    return {
      name: prospects[0].name || "",
      email: prospects[0].email || "",
      gender: normalizeGender(prospects[0].gender),
    };
  }

  const localPhone = phone.slice(3);
  const users = await executeQuery<
    Array<{
      name: string;
      email: string | null;
      gender: string | null;
    }>
  >(
    `SELECT TRIM(CONCAT_WS(' ', first_name, last_name)) AS name, email, gender
     FROM users
     WHERE phone IN (?, ?)
     ORDER BY id DESC
     LIMIT 1`,
    [localPhone, phone],
  );
  if (users[0]) {
    return {
      name: users[0].name || "",
      email: users[0].email || "",
      gender: normalizeGender(users[0].gender),
    };
  }

  const yoactivMember = await fetchYoactivMemberByPhone(phone);
  if (!yoactivMember) return null;
  return {
    name: yoactivMember.name,
    email: yoactivMember.email,
    gender: normalizeGender(yoactivMember.gender || null),
  };
};

export const normalizeIndianPhone = (value: string) => {
  const digits = value.replace(/\D/g, "");
  const local = digits.startsWith("91") && digits.length === 12 ? digits.slice(2) : digits;
  return /^[6-9]\d{9}$/.test(local) ? `+91${local}` : null;
};

export const getActiveEnquirySources = async (): Promise<EnquirySource[]> => {
  if (
    process.env.NODE_ENV !== "production" &&
    !process.env.DB_HOST &&
    !process.env.DB_USER
  ) {
    return DEV_SOURCES;
  }

  const rows = await executeQuery<
    Array<{
      id: number;
      label: string;
      slug: string;
      active: number | boolean;
      sort_order: number;
    }>
  >(
    `SELECT id, label, slug, active, sort_order
     FROM enquiry_sources
     WHERE active = TRUE
     ORDER BY sort_order ASC, label ASC`,
  );

  return rows.map((row) => ({
    id: row.id,
    label: row.label,
    slug: row.slug,
    active: Boolean(row.active),
    sortOrder: row.sort_order,
  }));
};

export const createEnquiryOtpChallenge = async ({
  phoneInput,
  consentAccepted,
  resend,
}: {
  phoneInput: string;
  consentAccepted: boolean;
  resend: boolean;
}) => {
  const phone = normalizeIndianPhone(phoneInput);
  if (!phone) throw new Error("INVALID_PHONE");
  if (!consentAccepted) throw new Error("CONSENT_REQUIRED");

  const consentPayload: ConsentTokenPayload = {
    kind: "enquiry_consent",
    phone,
    acceptedAt: new Date().toISOString(),
    termsVersion: TERMS_VERSION,
    termsHash: getTermsHash(),
  };
  const consentToken = jwt.sign(consentPayload, getTokenSecret(), {
    expiresIn: `${OTP_EXPIRY_MINUTES}m`,
  });

  const localPhone = phone.slice(3);
  const previousOtp = await otpService.getOTPRecord(
    localPhone,
    OTPPurpose.LOGIN,
  );
  const hasUnexpiredOtp =
    previousOtp !== null &&
    new Date(previousOtp.expires_at).getTime() > Date.now();
  const shouldBypassCoolingPeriod = resend || hasUnexpiredOtp;

  const otpResult = await otpService.generateAndStoreOTP(
    localPhone,
    OTPPurpose.LOGIN,
  );
  if (!otpResult.success || !otpResult.otp) throw new Error("OTP_DELIVERY_FAILED");
  const otp = otpResult.otp;
  const delivery = await smsService.sendOTP(phone.slice(3), otp, {
    resend: shouldBypassCoolingPeriod,
  });
  const otpRecord = await otpService.getOTPRecord(localPhone, OTPPurpose.LOGIN);
  if (otpRecord) await otpService.updateVendorResponse(otpRecord.id, delivery);

  if (!delivery.success) throw new Error("OTP_DELIVERY_FAILED");
  return { consentToken, phone, expiresInSeconds: OTP_EXPIRY_MINUTES * 60 };
};

export const verifyEnquiryOtpChallenge = async ({
  consentToken,
  phoneInput,
  otp,
  ipAddress,
  userAgent,
}: {
  consentToken: string;
  phoneInput: string;
  otp: string;
  ipAddress: string | null;
  userAgent: string | null;
}) => {
  const phone = normalizeIndianPhone(phoneInput);
  if (!phone || !/^\d{4}$/.test(otp) || !consentToken) {
    throw new Error("INVALID_OTP");
  }

  let consent: ConsentTokenPayload;
  try {
    consent = jwt.verify(consentToken, getTokenSecret()) as ConsentTokenPayload;
    if (consent.kind !== "enquiry_consent" || consent.phone !== phone) throw new Error();
  } catch {
    throw new Error("INVALID_OTP");
  }

  const isValid = await otpService.verifyOTP(
    phone.slice(3),
    otp,
    OTPPurpose.LOGIN,
  );
  if (!isValid) throw new Error("INVALID_OTP");

  const consentResult = await executeQuery<ResultHeader>(
    `INSERT INTO enquiry_consent_acceptances
      (phone, terms_url, terms_version, terms_hash, accepted_at,
       verified_at, ip_address, user_agent)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      phone,
      TERMS_URL,
      consent.termsVersion,
      consent.termsHash,
      new Date(consent.acceptedAt),
      new Date(),
      ipAddress,
      userAgent,
    ],
  );
  const consentId = consentResult.insertId;

  const payload: EnquiryVerificationPayload = {
    kind: "enquiry_verification",
    phone,
    consentId,
  };
  const verificationToken = jwt.sign(payload, getTokenSecret(), { expiresIn: "10m" });
  let profile: ProspectPrefill | null = null;
  try {
    profile = await getProspectPrefill(phone);
  } catch (profileError) {
    console.error("Unable to prefill enquiry profile:", profileError);
  }
  return { verificationToken, phone, profile };
};

const validateSubmission = (body: EnquirySubmission) => {
  const name = typeof body.name === "string" ? body.name.trim() : "";
  const email = typeof body.email === "string" ? body.email.trim().toLowerCase() : "";
  const validName =
    Boolean(name) &&
    name.length >= 2 &&
    name.length <= 100 &&
    !/[0-9<>()[\]{}\\/|@#$%^&*=+_~`!?;:"]/g.test(name);
  const validEmail = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email || "") && email.length <= 254;
  const validGender: EnquiryGender[] = ["male", "female", "prefer_not_to_say"];
  const classification = readEnquiryClassification(body.enquiryType, body.customerType ?? null);
  const validClassification = body.customerType === undefined
    ? classification.enquiryType || classification.customerType
    : classification.enquiryType && classification.customerType;

  if (
    !validName ||
    !validEmail ||
    !validGender.includes(body.gender) ||
    !validClassification ||
    !Number.isInteger(body.sourceId) ||
    !isUuid(body.idempotencyKey) ||
    !body.verificationToken
  ) {
    throw new Error("INVALID_SUBMISSION");
  }
  return { name, email };
};

const verifySubmissionToken = (token: string) => {
  try {
    const payload = jwt.verify(token, getTokenSecret()) as EnquiryVerificationPayload;
    if (payload.kind !== "enquiry_verification") throw new Error();
    return payload;
  } catch {
    throw new Error("VERIFICATION_REQUIRED");
  }
};

interface CrmEnquiryRow {
  id: number;
  status: string;
  public_id: string;
  phone: string;
  name: string;
  email: string;
  gender: EnquiryGender;
  enquiry_type: string;
  customer_type: string | null;
  source_label: string;
  submitted_at: Date | string;
}

export function readEnquiryStaffAssignment(summary: string | null): EnquiryStaffOption | null {
  if (!summary) return null;
  try {
    const { followUpStaff } = JSON.parse(summary) as { followUpStaff?: EnquiryStaffOption };
    if (!followUpStaff || !Number.isSafeInteger(followUpStaff.id) || followUpStaff.id <= 0 ||
        typeof followUpStaff.name !== "string" || !followUpStaff.name.trim()) return null;
    return { id: followUpStaff.id, name: followUpStaff.name };
  } catch {
    return null;
  }
}

const createStaffAssignmentToken = (publicId: string, phone: string) =>
  phone === EXCLUDED_ENQUIRY_TEST_PHONE ? null : jwt.sign(
    { kind: "enquiry_staff_assignment", publicId },
    getTokenSecret(),
    { expiresIn: "10m" },
  );

export async function handleEnquiryStaffStep(token: string, staffId?: number): Promise<EnquiryStaffStep> {
  let publicId: string;
  try {
    const payload = jwt.verify(token, getTokenSecret());
    if (typeof payload === "string" || payload.kind !== "enquiry_staff_assignment" ||
        typeof payload.publicId !== "string" || !isUuid(payload.publicId)) throw new Error();
    publicId = payload.publicId;
  } catch {
    throw new Error("ENQUIRY_ASSIGNMENT_EXPIRED");
  }

  const [enquiry] = await executeQuery<CrmEnquiryRow[]>(
    `SELECT e.id, crm.status, e.public_id, p.phone, e.name, e.email, e.gender, e.enquiry_type, e.customer_type,
            e.source_label, e.submitted_at
     FROM enquiry_crm_sync AS crm
     INNER JOIN enquiries AS e ON e.id = crm.enquiry_id
     INNER JOIN enquiry_prospects AS p ON p.id = e.prospect_id
     WHERE e.public_id = ? AND p.phone <> ? AND crm.provider = 'yoactiv'`,
    [publicId, EXCLUDED_ENQUIRY_TEST_PHONE],
  );
  if (enquiry?.status === "pending" || enquiry?.status === "synced" || enquiry?.status === "review") {
    return { status: enquiry.status };
  }
  if (enquiry?.status !== "awaiting_staff") throw new Error("ENQUIRY_ASSIGNMENT_EXPIRED");

  const options = await fetchYoactivEnquiryOptions();
  if (staffId === undefined) return { status: "awaiting_staff", staff: options.staff };
  const staff = options.staff.find((option) => option.id === staffId);
  if (!staff) throw new Error("ENQUIRY_STAFF_UNAVAILABLE");

  const payload = buildYoactivEnquiryPayload({
    publicId: enquiry.public_id,
    phone: enquiry.phone,
    name: enquiry.name,
    email: enquiry.email,
    gender: enquiry.gender,
    ...readEnquiryClassification(enquiry.enquiry_type, enquiry.customer_type),
    sourceLabel: enquiry.source_label,
    submittedAt: new Date(enquiry.submitted_at),
  }, staff, options);

  // Claim the send once, even if the same enquiry is submitted twice.
  const claim = await executeQuery<ResultHeader>(
    `UPDATE enquiry_crm_sync
     SET status = 'pending', attempts = attempts + 1, last_error = NULL, response_summary = ?
     WHERE enquiry_id = ? AND provider = 'yoactiv' AND status = 'awaiting_staff'`,
    [JSON.stringify({ followUpStaff: staff }), enquiry.id],
  );
  if (claim.affectedRows !== 1) return { status: "pending" };

  const result = await createYoactivEnquiry(payload);
  const status = result.success ? "synced" : result.ambiguous ? "review" : "awaiting_staff";
  await executeQuery(
    `UPDATE enquiry_crm_sync
     SET status = ?, last_error = ?, response_summary = ?, synced_at = ?
     WHERE enquiry_id = ? AND provider = 'yoactiv' AND status = 'pending'`,
    [
      status,
      result.success ? null : result.message.slice(0, 1000),
      JSON.stringify({ ...JSON.parse(result.responseSummary), followUpStaff: staff }),
      result.success ? new Date() : null,
      enquiry.id,
    ],
  );

  if (status === "awaiting_staff") throw new Error("YOACTIV_ENQUIRY_REJECTED");
  return { status };
}

export const submitEnquiry = async (body: EnquirySubmission) => {
  const { name, email } = validateSubmission(body);
  const verification = verifySubmissionToken(body.verificationToken);

  const pool = await getConnection();
  const connection = await pool.getConnection();
  try {
    await connection.beginTransaction();
    const submittedAt = new Date();
    const [consentResult] = await connection.execute(
      `UPDATE enquiry_consent_acceptances
       SET used_at = ?
       WHERE id = ? AND phone = ? AND verified_at IS NOT NULL AND used_at IS NULL`,
      [submittedAt, verification.consentId, verification.phone],
    );
    if ((consentResult as ResultHeader).affectedRows !== 1) {
      throw new Error("VERIFICATION_REQUIRED");
    }

    const [prospectResult] = await connection.execute(
      `INSERT INTO enquiry_prospects (phone, name, email, gender)
       VALUES (?, ?, ?, ?)
       ON DUPLICATE KEY UPDATE
         id = LAST_INSERT_ID(id), name = VALUES(name), email = VALUES(email),
         gender = VALUES(gender), updated_at = CURRENT_TIMESTAMP`,
      [verification.phone, name, email, body.gender],
    );
    const prospectId = (prospectResult as ResultHeader).insertId;
    const publicId = crypto.randomUUID();
    const [enquiryResult] = await connection.execute(
      `INSERT INTO enquiries
        (public_id, prospect_id, consent_id, source_id, source_label, name, email,
         gender, enquiry_type, customer_type, idempotency_key, submitted_at)
       SELECT ?, ?, ?, source.id, source.label, ?, ?, ?, ?, ?, ?, ?
       FROM enquiry_sources AS source
       WHERE source.id = ? AND source.active = TRUE`,
      [
        publicId,
        prospectId,
        verification.consentId,
        name,
        email,
        body.gender,
        body.enquiryType,
        body.customerType ?? null,
        body.idempotencyKey,
        submittedAt,
        body.sourceId,
      ],
    );
    if ((enquiryResult as ResultHeader).affectedRows !== 1) {
      throw new Error("INVALID_SOURCE");
    }
    if (verification.phone !== EXCLUDED_ENQUIRY_TEST_PHONE) {
      await connection.execute(
        `INSERT INTO enquiry_crm_sync (enquiry_id, provider, status)
         VALUES (?, 'yoactiv', 'awaiting_staff')`,
        [(enquiryResult as ResultHeader).insertId],
      );
    }
    await connection.commit();
    return {
      enquiryId: publicId,
      submittedAt: submittedAt.toISOString(),
      duplicate: false,
      staffAssignmentToken: createStaffAssignmentToken(publicId, verification.phone),
    };
  } catch (error) {
    await connection.rollback();

    const shouldCheckForExistingSubmission =
      (error as DatabaseError).code === "ER_DUP_ENTRY" ||
      (error instanceof Error && error.message === "VERIFICATION_REQUIRED");
    if (shouldCheckForExistingSubmission) {
      const [existingRows] = await connection.execute(
        `SELECT public_id, submitted_at
         FROM enquiries
         WHERE idempotency_key = ? AND consent_id = ?
         LIMIT 1`,
        [body.idempotencyKey, verification.consentId],
      );
      const existing = (
        existingRows as Array<{ public_id: string; submitted_at: Date | string }>
      )[0];
      if (existing) {
        return {
          enquiryId: existing.public_id,
          submittedAt: new Date(existing.submitted_at).toISOString(),
          duplicate: true,
          staffAssignmentToken: createStaffAssignmentToken(existing.public_id, verification.phone),
        };
      }
    }

    throw error;
  } finally {
    connection.release();
  }
};
