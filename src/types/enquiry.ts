export type EnquiryGender = "male" | "female" | "prefer_not_to_say";
export const ENQUIRY_TYPES = [
  { value: "walk_in", label: "Walk-in" },
  { value: "appointment", label: "Appointment" },
] as const;

export const ENQUIRY_CUSTOMER_TYPES = [
  { value: "self", label: "Self" },
  { value: "group", label: "Group" },
  { value: "couple", label: "Couple" },
  { value: "youth", label: "Youth" },
  { value: "kids", label: "Kids" },
] as const;

export type EnquiryType = (typeof ENQUIRY_TYPES)[number]["value"];
export type EnquiryCustomerType = (typeof ENQUIRY_CUSTOMER_TYPES)[number]["value"];

type EnquiryClassification =
  | { enquiryType: EnquiryType; customerType: EnquiryCustomerType }
  | { enquiryType: EnquiryType | EnquiryCustomerType; customerType?: undefined };

export function readEnquiryClassification(enquiryType: string, customerType: string | null) {
  return {
    enquiryType: ENQUIRY_TYPES.find(({ value }) => value === enquiryType) ?? null,
    // For a short period the form stored customer type in the enquiry type column.
    customerType: ENQUIRY_CUSTOMER_TYPES.find(({ value }) => value === (customerType ?? enquiryType)) ?? null,
  };
}

export interface EnquiryStaffOption {
  id: number;
  name: string;
}

export type EnquiryStaffStep =
  | { status: "awaiting_staff"; staff: EnquiryStaffOption[] }
  | { status: "pending" | "synced" | "review" };

export interface EnquirySource {
  id: number;
  label: string;
  slug: string;
  active: boolean;
  sortOrder: number;
}

export type EnquirySubmission = EnquiryClassification & {
  name: string;
  email: string;
  gender: EnquiryGender;
  sourceId: number;
  verificationToken: string;
  idempotencyKey: string;
};

export interface EnquiryVerificationPayload {
  kind: "enquiry_verification";
  phone: string;
  consentId: number;
}
