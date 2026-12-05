import { randomUUID } from "node:crypto";
import { waitUntil } from "@vercel/functions";
import { getConnection } from "@/lib/database";

export interface EmailDeliveryDetails {
  type: "contact_form" | "lead_generation" | "franchise_enquiry" | "membership_receipt" | "trial_pass_receipt" | "event_confirmation" | "diagnostic";
  trigger: string;
  reference?: string | number;
  recipient: string;
  subject: string;
}

interface ProviderResult<T> {
  value: T;
  messageId?: string;
  httpStatus?: number;
  duplicate?: boolean;
}

interface Outcome {
  status: "pending" | "accepted" | "failed" | "duplicate";
  completedAt?: string;
  messageId?: string;
  httpStatus?: number;
  errorCode?: string;
}

const utcDateTime = () => new Date().toISOString().replace("T", " ").slice(0, -1);
const providerStatus = (status: unknown) =>
  typeof status === "number" && Number.isInteger(status) && status >= 100 && status < 600
    ? status
    : null;

function failedOutcome(error: unknown): Outcome {
  const failure = error as {
    code?: unknown;
    name?: unknown;
    statusCode?: unknown;
    response?: { statusCode?: unknown };
    body?: { code?: unknown };
  } | null;
  const errorCode = failure?.body?.code ?? failure?.code ?? failure?.name;
  return {
    status: "failed",
    completedAt: utcDateTime(),
    httpStatus: providerStatus(failure?.response?.statusCode ?? failure?.statusCode) ?? undefined,
    errorCode: typeof errorCode === "string" && /^[a-zA-Z0-9_.-]{1,64}$/.test(errorCode)
      ? errorCode
      : "SEND_ERROR",
  };
}

export async function sendWithEmailLog<T>(
  details: EmailDeliveryDetails,
  send: () => Promise<ProviderResult<T>>,
): Promise<T> {
  const id = randomUUID();
  const attemptedAt = utcDateTime();
  const environment = process.env.VERCEL_ENV || process.env.NODE_ENV || "unknown";

  async function write(outcome: Outcome) {
    try {
      const pool = await getConnection();
      const resultFields = [
        outcome.status,
        outcome.completedAt ?? null,
        outcome.messageId?.slice(0, 255) ?? null,
        providerStatus(outcome.httpStatus),
        outcome.errorCode ?? null,
      ];
      await pool.execute(
        `INSERT INTO email_deliveries
           (id, email_type, trigger_path, source_record_id, environment, recipient_email,
            subject, attempted_at, status, completed_at, provider_message_id, provider_http_status, error_code)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
         ON DUPLICATE KEY UPDATE status = ?, completed_at = ?,
           provider_message_id = ?, provider_http_status = ?, error_code = ?`,
        [
          id, details.type, details.trigger.slice(0, 120),
          details.reference == null ? null : String(details.reference).slice(0, 64),
          environment.slice(0, 20), details.recipient.slice(0, 320), details.subject.slice(0, 255),
          attemptedAt, ...resultFields, ...resultFields,
        ],
      );
    } catch (error) {
      console.error("Unable to record email delivery", { id, code: (error as { code?: string })?.code });
    }
  }

  const pending = write({ status: "pending" });
  const delivery = Promise.resolve().then(send);
  const outcome = delivery.then(
    (result): Outcome => ({
      status: result.duplicate ? "duplicate" : "accepted",
      completedAt: utcDateTime(),
      messageId: typeof result.messageId === "string" ? result.messageId : undefined,
      httpStatus: result.httpStatus,
    }),
    failedOutcome,
  );

  // Keep the delivery audit running after the response without delaying the sender.
  waitUntil(Promise.all([pending, outcome]).then(([, result]) => write(result)));
  return (await delivery).value;
}
