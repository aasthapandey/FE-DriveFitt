import type { Metadata } from "next";
import Image from "next/image";
import Link from "next/link";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import AdminTabs from "@/components/EnquiryAdminDashboard/AdminTabs";
import { executeQuery } from "@/lib/database";
import { ENQUIRY_ADMIN_COOKIE, getEnquiryAdminSession } from "@/lib/enquiryAdminService";

export const metadata: Metadata = {
  title: "Lead Generation | Drive FITT",
  robots: { index: false, follow: false },
};

const PATH = "/admin/lead-generation";
const PAGE_SIZE = 25;
const columns = ["Submitted (IST)", "Name", "Phone", "Preferred location", "Interests", "Message"];
const interests = {
  cricket: "Cricket",
  fitness: "Fitness",
  recovery: "Recovery",
  running: "Running",
  pilates: "Pilates",
  personal_training: "Personal Training",
  physiotherapy: "Physiotherapy",
  group_classes: "Group Classes",
} as const;
const interestFields = Object.keys(interests) as (keyof typeof interests)[];
const dateTime = new Intl.DateTimeFormat("en-IN", {
  dateStyle: "medium",
  timeStyle: "short",
  timeZone: "Asia/Kolkata",
});

type Lead = Record<keyof typeof interests, number | string | null> & {
  id: number;
  name: string | null;
  phone: string | null;
  preferred_location: string | null;
  message: string | null;
  created_at: Date | string | null;
};

function formatSubmittedAt(value: Lead["created_at"]) {
  if (!value) return "—";
  const date = new Date(value);
  return Number.isFinite(date.getTime()) ? dateTime.format(date) : "—";
}

async function loadLeads(requestedPage: number) {
  const [count] = await executeQuery<Array<{ total: number | string }>>(
    "SELECT COUNT(*) AS total FROM lead_generation",
  );
  const total = Number(count.total);
  if (!Number.isSafeInteger(total) || total < 0) throw new Error("Invalid lead generation count");

  const pageCount = Math.max(1, Math.ceil(total / PAGE_SIZE));
  const page = Math.min(requestedPage, pageCount);
  const offset = (page - 1) * PAGE_SIZE;
  const rows = await executeQuery<Lead[]>(
    `SELECT id, name, phone, preferred_location, message, created_at,
            ${interestFields.join(", ")}
     FROM lead_generation
     ORDER BY created_at DESC, id DESC
     LIMIT ${PAGE_SIZE} OFFSET ${offset}`,
  );
  return { rows, page, pageCount, total };
}

export default async function LeadGenerationPage({
  searchParams,
}: {
  searchParams: Record<string, string | string[] | undefined>;
}) {
  const admin = await getEnquiryAdminSession(cookies().get(ENQUIRY_ADMIN_COOKIE)?.value);
  if (!admin) redirect("/admin/enquiries");

  const pageParam = Number(typeof searchParams.page === "string" ? searchParams.page : "");
  const requestedPage = Number.isSafeInteger(pageParam) && pageParam > 0 ? pageParam : 1;
  const data = await loadLeads(requestedPage).catch((error: { code?: string }) => {
    console.error("Unable to load lead generation submissions", { code: error?.code });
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
        <h1 className="text-3xl font-semibold tracking-[-1.5px] md:text-[40px]">Lead generation</h1>

        {!data ? (
          <p role="alert" className="mt-6 rounded-lg border border-red-400/30 bg-red-400/10 px-4 py-3 text-sm text-red-300">
            Unable to load lead generation submissions. Please refresh the page.
          </p>
        ) : (
          <section className="mt-6 overflow-hidden rounded-xl border border-white/10 bg-[#151515]">
            <div className="overflow-x-auto">
              <table className="w-full min-w-[940px] border-collapse text-left text-sm">
                <thead className="border-b border-white/10 bg-white/[0.03] text-xs uppercase tracking-wide text-[#8A8A8A]">
                  <tr>
                    {columns.map((label) => (
                      <th key={label} scope="col" className="px-4 py-3 font-medium">{label}</th>
                    ))}
                  </tr>
                </thead>
                <tbody className="divide-y divide-white/10">
                  {data.rows.length ? data.rows.map((row) => (
                    <tr key={row.id} className="align-top">
                      <td className="whitespace-nowrap px-4 py-4 text-white/70">{formatSubmittedAt(row.created_at)}</td>
                      <td className="break-words px-4 py-4 font-medium">{row.name || "—"}</td>
                      <td className="whitespace-nowrap px-4 py-4">{row.phone || "—"}</td>
                      <td className="min-w-40 break-words px-4 py-4">{row.preferred_location || "—"}</td>
                      <td className="min-w-36 px-4 py-4">
                        {interestFields
                          .filter((field) => Number(row[field]) === 1)
                          .map((field) => interests[field])
                          .join(", ") || "—"}
                      </td>
                      <td className="w-2/5 whitespace-pre-wrap px-4 py-4 [overflow-wrap:anywhere]">{row.message || "—"}</td>
                    </tr>
                  )) : (
                    <tr><td colSpan={columns.length} className="px-4 py-12 text-center text-[#8A8A8A]">No lead generation submissions found.</td></tr>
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
