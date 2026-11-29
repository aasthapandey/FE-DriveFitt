import { NextRequest, NextResponse } from "next/server";
import type { ResultSetHeader } from "mysql2";
import { executeQuery } from "@/lib/database";
import { ContactUsFormData } from "@/types/database";
import { sendContactFormEmail } from "@/utils/brevo";

export async function POST(request: NextRequest) {
  const input: Partial<ContactUsFormData> | null = await request.json().catch(() => null);
  const text = (value: unknown) => typeof value === "string" ? value.trim() : "";
  const body: ContactUsFormData = {
    first_name: text(input?.first_name),
    last_name: text(input?.last_name),
    email: text(input?.email),
    phone: text(input?.phone),
    message: text(input?.message),
  };

  if (!body.first_name) {
    return NextResponse.json({ error: "Enter your first name." }, { status: 400 });
  }

  let submissionId: number;
  try {
    const result = await executeQuery<ResultSetHeader>(
      `INSERT INTO contact_us (first_name, last_name, email, phone, message)
       VALUES (?, ?, ?, ?, ?)`,
      [body.first_name, body.last_name, body.email, body.phone || null, body.message],
    );
    submissionId = result.insertId;
  } catch (error) {
    console.error("Contact form could not be saved", { code: (error as { code?: string })?.code });
    return NextResponse.json(
      { error: "We couldn’t save your message. Please try again." },
      { status: 503 },
    );
  }

  let timeout: ReturnType<typeof setTimeout> | undefined;
  try {
    const timeoutPromise = new Promise((_, reject) => {
      timeout = setTimeout(() => reject(new Error("Email sending timeout")), 25000);
    });
    await Promise.race([sendContactFormEmail(body, submissionId), timeoutPromise]);
  } catch {
    console.error("Contact form email notification failed");
  } finally {
    clearTimeout(timeout);
  }

  return NextResponse.json(
    { success: true, message: "Contact form submitted successfully" },
    { status: 201 },
  );
}
