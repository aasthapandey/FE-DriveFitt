import { ENQUIRY_CUSTOMER_TYPES, type EnquiryStaffOption, type EnquiryType } from "@/types/enquiry";

const YOACTIV_BASE_URL = "https://api.yoactiv.com";
const DEFAULT_SERVICE_ID = 44354;
const DEFAULT_CUSTOMER_TYPE_ID = 1;
const DEFAULT_ENQUIRY_TYPE_ID = 6;
const DEFAULT_LEAD_SOURCE_ID = 17;
const DEFAULT_TIMEOUT_MS = 8000;

type JsonRecord = Record<string, unknown>;

export interface YoactivMemberProfile {
  name: string;
  email: string;
  gender?: string;
}

export interface YoactivEnquiryInput {
  publicId: string;
  phone: string;
  name: string;
  email: string;
  gender: "male" | "female" | "prefer_not_to_say";
  enquiryType: EnquiryType;
  sourceLabel: string;
  submittedAt: Date;
}

export interface YoactivSyncResult {
  success: boolean;
  ambiguous: boolean;
  httpStatus?: number;
  message: string;
  responseSummary: string;
}

const isRecord = (value: unknown): value is JsonRecord =>
  Boolean(value) && typeof value === "object" && !Array.isArray(value);

const asString = (value: unknown) =>
  typeof value === "string" ? value.trim() : value == null ? "" : String(value);

const positiveInteger = (value: string | undefined, fallback: number) => {
  const parsed = Number.parseInt(value || "", 10);
  return Number.isInteger(parsed) && parsed > 0 ? parsed : fallback;
};

const getConfig = () => ({
  apiKey: process.env.YOACTIV_API_KEY?.trim() || "",
  branchId: process.env.YOACTIV_BRANCH_ID?.trim() || "",
  serviceId: positiveInteger(
    process.env.YOACTIV_DEFAULT_SERVICE_ID,
    DEFAULT_SERVICE_ID,
  ),
  customerTypeId: positiveInteger(
    process.env.YOACTIV_CUSTOMER_TYPE_ID,
    DEFAULT_CUSTOMER_TYPE_ID,
  ),
  enquiryTypeId: positiveInteger(
    process.env.YOACTIV_ENQUIRY_TYPE_ID,
    DEFAULT_ENQUIRY_TYPE_ID,
  ),
  leadSourceId: positiveInteger(
    process.env.YOACTIV_LEAD_SOURCE_ID,
    DEFAULT_LEAD_SOURCE_ID,
  ),
  timeoutMs: positiveInteger(
    process.env.YOACTIV_TIMEOUT_MS,
    DEFAULT_TIMEOUT_MS,
  ),
});

const formatIndiaDate = (date: Date) => {
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone: "Asia/Kolkata",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(date);
  const values = Object.fromEntries(parts.map((part) => [part.type, part.value]));
  return `${values.year}-${values.month}-${values.day}`;
};

const parseResponse = async (response: Response): Promise<JsonRecord> => {
  const text = await response.text();
  if (!text) return {};
  try {
    const parsed = JSON.parse(text) as unknown;
    return isRecord(parsed) ? parsed : { Message: "Unexpected YoActiv response" };
  } catch {
    return { Message: text.slice(0, 500) };
  }
};

const responseSummary = (
  httpStatus: number | undefined,
  message: string,
  error: string,
) =>
  JSON.stringify({
    httpStatus: httpStatus ?? null,
    message: message.slice(0, 500) || null,
    error: error.slice(0, 500) || null,
  });

const request = async (
  path: string,
  body: JsonRecord,
  minimumTimeoutMs = 0,
): Promise<
  | { type: "response"; httpStatus: number; data: JsonRecord }
  | { type: "network_error"; message: string }
> => {
  const config = getConfig();
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), Math.max(config.timeoutMs, minimumTimeoutMs));

  try {
    const response = await fetch(`${YOACTIV_BASE_URL}${path}`, {
      method: "POST",
      headers: {
        API_Key: config.apiKey,
        Branch_Id: config.branchId,
        "Content-Type": "application/json",
      },
      body: JSON.stringify(body),
      cache: "no-store",
      signal: controller.signal,
    });
    return {
      type: "response",
      httpStatus: response.status,
      data: await parseResponse(response),
    };
  } catch (error) {
    return {
      type: "network_error",
      message:
        error instanceof Error && error.name === "AbortError"
          ? "YoActiv request timed out"
          : "YoActiv request failed",
    };
  } finally {
    clearTimeout(timeout);
  }
};

export const isYoactivConfigured = () => {
  const config = getConfig();
  return Boolean(config.apiKey && config.branchId);
};

const readOptions = (values: unknown, idKey: string, nameKey: string) => {
  const options = new Map<number, { id: number; name: string }>();
  if (!Array.isArray(values)) throw new Error("YOACTIV_OPTIONS_UNAVAILABLE");
  for (const value of values) {
    if (!isRecord(value)) continue;
    const id = Number(asString(value[idKey]));
    const name = asString(value[nameKey]);
    if (Number.isSafeInteger(id) && id > 0 && name) options.set(id, { id, name });
  }
  return Array.from(options.values());
};

export const fetchYoactivEnquiryOptions = async () => {
  if (!isYoactivConfigured()) throw new Error("YOACTIV_OPTIONS_UNAVAILABLE");
  const result = await request("/Enquiry/GetEnquiryOptions", {});
  if (result.type !== "response" || result.httpStatus !== 200 || !isRecord(result.data.Data)) {
    throw new Error("YOACTIV_OPTIONS_UNAVAILABLE");
  }

  const data = result.data.Data;
  return {
    leadSources: readOptions(data.Lead_source, "Value", "Text"),
    enquiryTypes: readOptions(data.Enquiry_Type, "Value", "Text"),
    customerTypes: readOptions(data.Customer_Type, "Value", "Text"),
    staff: readOptions(data.Staff, "ID", "Staff"),
  };
};

export async function fetchYoactivServiceVariation(serviceId: number, variationId: number) {
  if (!isYoactivConfigured()) throw new Error("YoActiv credentials are not configured.");

  const response = await request("/Billing/GetServiceVariations", { ServiceId: serviceId }, 15000);
  if (response.type === "network_error") throw new Error(response.message);
  if (response.httpStatus !== 200) {
    throw new Error(`YoActiv service variations returned HTTP ${response.httpStatus}.`);
  }

  const { Data: data } = response.data;
  if (!isRecord(data) || !Array.isArray(data.ServiceVariations)) {
    throw new Error("Unexpected YoActiv service variations response.");
  }
  const variation = data.ServiceVariations.find(
    (item): item is JsonRecord => isRecord(item) && asString(item.serviceVariationid) === String(variationId),
  );
  if (!variation) return null;

  const name = asString(variation.ServiceVariation) || asString(variation.ServiceVeriation);
  const price = asString(variation.amount);
  const amountPaise = Math.round(Number(price) * 100);
  if (!name || !/^\d+(\.\d{1,2})?$/.test(price) || !Number.isSafeInteger(amountPaise) || amountPaise <= 0) {
    throw new Error("YoActiv returned invalid variation details.");
  }
  return { name, amountPaise };
}

export const fetchYoactivMemberByPhone = async (
  phone: string,
): Promise<YoactivMemberProfile | null> => {
  if (!isYoactivConfigured()) return null;

  const response = await request("/Users/Fetch", {
    Mobile_No: phone.replace(/^\+91/, ""),
  });
  if (response.type !== "response" || response.httpStatus !== 200) return null;

  const member = isRecord(response.data.Data) ? response.data.Data : response.data;
  const name = asString(member.Name);
  const email = asString(member.Mail);
  const memberId = asString(member.MemberId ?? member.Member_Id);
  if (!memberId || !name) return null;

  return {
    name,
    email,
    gender: asString(member.Gender) || undefined,
  };
};

export const buildYoactivEnquiryPayload = (
  input: YoactivEnquiryInput,
  staff: EnquiryStaffOption,
  options: Awaited<ReturnType<typeof fetchYoactivEnquiryOptions>>,
) => {
  const config = getConfig();
  const findOption = (list: { id: number; name: string }[], name: string) =>
    list.find((option) => option.name.toLowerCase() === name.toLowerCase());
  const customerType = ENQUIRY_CUSTOMER_TYPES.find((type) => type.value === input.enquiryType);
  const requestedType = customerType?.label ?? (input.enquiryType === "walk_in" ? "Walk-in" : "Appointment");
  const sourceLabel = input.sourceLabel.toLowerCase() === "walk-by" ? "Walk-in" : input.sourceLabel;
  const leadSource = findOption(options.leadSources, sourceLabel)
    ?? findOption(options.leadSources, "Others")
    ?? options.leadSources.find((source) => source.id === config.leadSourceId);
  const enquiryType = input.enquiryType === "appointment"
    ? findOption(options.enquiryTypes, "Website") ?? options.enquiryTypes.find((type) => type.id === config.enquiryTypeId)
    : findOption(options.enquiryTypes, "Walk-in");
  const customer = customerType ? findOption(options.customerTypes, customerType.label)
    : options.customerTypes.find((type) => type.id === config.customerTypeId);
  if (!leadSource || !enquiryType || !customer) throw new Error("YOACTIV_ENQUIRY_MAPPING_UNAVAILABLE");

  const message = [
    "Drive FITT website enquiry",
    `Requested type: ${requestedType}`,
    `Local source: ${input.sourceLabel}`,
    `Local reference: ${input.publicId}`,
  ].join("\n");

  return {
    Mail: input.email,
    Country_Code: "+91",
    Mobile: input.phone.replace(/^\+91/, ""),
    Name: input.name,
    Gender:
      input.gender === "male" ? "Male" : input.gender === "female" ? "Female" : "",
    Service_Id: String(config.serviceId),
    Enquiry_Date: formatIndiaDate(input.submittedAt),
    Locality: "",
    Emergency_contact_Name: "",
    Emergency_contact_Number: "",
    Emergency_contact_Relationship: "",
    "Follow-up_Date": "",
    Message: message,
    Lead_source: String(leadSource.id),
    Customer_Type: String(customer.id),
    Enquiry_Type: String(enquiryType.id),
    "Follow-up_Staff": String(staff.id),
    Trial_Staff: "",
    Trial_DateTime: "",
  };
};

export const createYoactivEnquiry = async (
  payload: ReturnType<typeof buildYoactivEnquiryPayload>,
): Promise<YoactivSyncResult> => {
  const response = await request("/Enquiry/SaveEnquiry", payload);

  if (response.type === "network_error") {
    return {
      success: false,
      ambiguous: true,
      message: response.message,
      responseSummary: responseSummary(undefined, "", response.message),
    };
  }

  const apiMessage = asString(response.data.Message ?? response.data.MSG);
  const apiError = asString(response.data.Error);
  const success =
    response.httpStatus >= 200 &&
    response.httpStatus < 300 &&
    !apiError &&
    /\benquiry details added\b|^success(?:ful(?:ly)?)?[.!]?$/i.test(apiMessage);

  return {
    success,
    ambiguous: response.httpStatus === 408 || response.httpStatus >= 500 ||
      /already exists/i.test(`${apiError} ${apiMessage}`) ||
      (!success && !apiError && response.httpStatus >= 200 && response.httpStatus < 300),
    httpStatus: response.httpStatus,
    message: success
      ? apiMessage || "Enquiry synced"
      : apiError || apiMessage || `YoActiv returned HTTP ${response.httpStatus}`,
    responseSummary: responseSummary(response.httpStatus, apiMessage, apiError),
  };
};
