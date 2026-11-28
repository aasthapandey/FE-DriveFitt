import type { Metadata } from "next";
import Image from "next/image";
import Link from "next/link";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import AdminTabs from "@/components/EnquiryAdminDashboard/AdminTabs";
import { executeQuery } from "@/lib/database";
import { ENQUIRY_ADMIN_COOKIE, getEnquiryAdminSession } from "@/lib/enquiryAdminService";
import type { ContactUs } from "@/types/database";

export const metadata: Metadata = {
  title: "Contact Submissions | Drive FITT",
  robots: { index: false, follow: false },
};

const PATH = "/admin/contact-submissions";
const PAGE_SIZE = 25;
const dateTime = new Intl.DateTimeFormat("en-IN", {
  dateStyle: "medium",
  timeStyle: "short",
  timeZone: "Asia/Kolkata",
});

type ContactSubmission = {
  [Field in "id" | "first_name" | "last_name" | "email" | "phone" | "message" | "created_at"]: ContactUs[Field] | null;
};

function formatSubmittedAt(value: ContactSubmission["created_at"]) {
  if (!value) return "—";
  const date = new Date(value);
  return Number.isFinite(date.getTime()) ? dateTime.format(date) : "—";
}

async function loadSubmissions(requestedPage: number) {
  const [count] = await executeQuery<Array<{ total: number | string }>>(
    "SELECT COUNT(*) AS total FROM contact_us",
  );
  const total = Number(count.total);
  if (!Number.isSafeInteger(total) || total < 0) throw new Error("Invalid contact submission count");

  const pageCount = Math.max(1, Math.ceil(total / PAGE_SIZE));
  const page = Math.min(requestedPage, pageCount);
  const offset = (page - 1) * PAGE_SIZE;
  const rows = await executeQuery<ContactSubmission[]>(
    `SELECT id, first_name, last_name, email, phone, message, created_at
     FROM contact_us
     ORDER BY created_at DESC, id DESC
     LIMIT ${PAGE_SIZE} OFFSET ${offset}`,
  );
  return { rows, page, pageCount, total };
}

export default async function ContactSubmissionsPage({
  searchParams,
}: {
  searchParams: Record<string, string | string[] | undefined>;
}) {
  const admin = await getEnquiryAdminSession(cookies().get(ENQUIRY_ADMIN_COOKIE)?.value);
  if (!admin) redirect("/admin/enquiries");

  const pageParam = Number(typeof searchParams.page === "string" ? searchParams.page : "");
  const requestedPage = Number.isSafeInteger(pageParam) && pageParam > 0 ? pageParam : 1;
  const data = await loadSubmissions(requestedPage).catch((error) => {
    console.error("Unable to load Contact Us submissions", { code: (error as { code?: string })?.code });
    return null;
  });

  return (
    <main className="min-h-screen bg-[#0D0D0D] text-white">
      <header className="border-b border-white/10 px-5 py-5 md:px-10">
        <div className="mx-auto flex max-w-[1440px] items-center justify-between gap-4">
          <Link href="/admin/enquiries" aria-label="Drive FITT admin">
            <Image src="/images/logo.svg" alt="Drive FITT" width={338} height={36} className="h-auto w-[175px] md:w-[220px]" />
          </Link>
          <p className="text-sm font-medium">{admin.name}</p>
        </div>
      </header>

      <div className="mx-auto max-w-[1440px] px-5 py-8 md:px-10 md:py-10">
        <AdminTabs active={PATH} />
        <h1 className="text-3xl font-semibold tracking-[-1.5px] md:text-[40px]">Contact submissions</h1>

        {!data ? (
          <p role="alert" className="mt-6 rounded-lg border border-red-400/30 bg-red-400/10 px-4 py-3 text-sm text-red-300">
            Unable to load contact submissions. Please refresh the page.
          </p>
        ) : (
          <section className="mt-6 overflow-hidden rounded-xl border border-white/10 bg-[#151515]">
            <div className="overflow-x-auto">
              <table className="w-full min-w-[760px] border-collapse text-left text-sm">
                <thead className="border-b border-white/10 bg-white/[0.03] text-xs uppercase tracking-wide text-[#8A8A8A]">
                  <tr>
                    {["Submitted (IST)", "Name", "Contact", "Message"].map((label) => (
                      <th key={label} scope="col" className="px-4 py-3 font-medium">{label}</th>
                    ))}
                  </tr>
                </thead>
                <tbody className="divide-y divide-white/10">
                  {data.rows.length ? data.rows.map((row) => (
                    <tr key={row.id} className="align-top">
                      <td className="whitespace-nowrap px-4 py-4 text-white/70">{formatSubmittedAt(row.created_at)}</td>
                      <td className="min-w-32 break-words px-4 py-4 font-medium">
                        {[row.first_name, row.last_name].filter(Boolean).join(" ") || "—"}
                      </td>
                      <td className="min-w-40 px-4 py-4">
                        {row.phone || row.email ? (
                          <>
                            {row.phone && <p>{row.phone}</p>}
                            {row.email && <p className="break-all text-xs text-white/70">{row.email}</p>}
                          </>
                        ) : "—"}
                      </td>
                      <td className="w-1/2 whitespace-pre-wrap px-4 py-4 [overflow-wrap:anywhere]">{row.message || "—"}</td>
                    </tr>
                  )) : (
                    <tr><td colSpan={4} className="px-4 py-12 text-center text-[#8A8A8A]">No contact submissions found.</td></tr>
                  )}
                </tbody>
              </table>
            </div>
            <div className="flex flex-wrap items-center justify-between gap-3 border-t border-white/10 px-4 py-3 text-xs text-white/65">
              <span>{data.total} {data.total === 1 ? "submission" : "submissions"}</span>
              <div className="flex items-center gap-3">
                {data.page > 1 && <Link href={`${PATH}?page=${data.page - 1}`} className="rounded border border-white/20 px-3 py-1.5">Previous</Link>}
                <span>Page {data.page} of {data.pageCount}</span>
                {data.page < data.pageCount && <Link href={`${PATH}?page=${data.page + 1}`} className="rounded border border-white/20 px-3 py-1.5">Next</Link>}
              </div>
            </div>
          </section>
        )}
      </div>
    </main>
  );
}
