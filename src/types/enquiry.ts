export type EnquiryGender = "male" | "female" | "prefer_not_to_say";
export const ENQUIRY_CUSTOMER_TYPES = [
  { value: "self", label: "Self" },
  { value: "group", label: "Group" },
  { value: "couple", label: "Couple" },
  { value: "youth", label: "Youth" },
  { value: "kids", label: "Kids" },
] as const;

export type EnquiryType = "walk_in" | "appointment" | (typeof ENQUIRY_CUSTOMER_TYPES)[number]["value"];

export interface EnquiryStaffOption {
  id: number;
  name: string;
}

export interface EnquirySource {
  id: number;
  label: string;
  slug: string;
  active: boolean;
  sortOrder: number;
}

export interface EnquirySubmission {
  name: string;
  email: string;
  gender: EnquiryGender;
  enquiryType: EnquiryType;
  sourceId: number;
  verificationToken: string;
  idempotencyKey: string;
}

export interface EnquiryVerificationPayload {
  kind: "enquiry_verification";
  phone: string;
  consentId: number;
}
