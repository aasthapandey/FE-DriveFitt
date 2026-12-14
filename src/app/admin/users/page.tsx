import type { Metadata } from "next";
import type { RowDataPacket } from "mysql2";
import Image from "next/image";
import Link from "next/link";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import AdminTabs from "@/components/EnquiryAdminDashboard/AdminTabs";
import { getConnection } from "@/lib/database";
import { ENQUIRY_ADMIN_COOKIE, getEnquiryAdminSession } from "@/lib/enquiryAdminService";

export const metadata: Metadata = {
  title: "Users | Drive FITT",
  robots: { index: false, follow: false },
};

export const dynamic = "force-dynamic";

const PATH = "/admin/users";
const PAGE_SIZE = 25;
const columns = ["Name", "Contact", "Signed up (IST)", "First recorded sign-in (IST)", "Latest sign-in (IST)"];
const dateTime = new Intl.DateTimeFormat("en-IN", {
  dateStyle: "medium",
  timeStyle: "short",
  timeZone: "Asia/Kolkata",
});

type Timestamp = number | string | null;

interface UserRow extends RowDataPacket {
  id: number;
  first_name: string | null;
  last_name: string | null;
  phone: string | null;
  email: string | null;
  signedUpAt: Timestamp;
  firstSignInAt: Timestamp;
  latestSignInAt: Timestamp;
}

function formatTimestamp(value: Timestamp) {
  const date = new Date(Number(value) * 1000);
  return value && Number.isFinite(date.getTime()) ? dateTime.format(date) : "—";
}

async function loadUsers(requestedPage: number) {
  const pool = await getConnection();
  const [[count]] = await pool.execute<(RowDataPacket & { total: number })[]>(
    "SELECT COUNT(*) AS total FROM users",
  );
  const total = Number(count.total);
  if (!Number.isSafeInteger(total) || total < 0) throw new Error("Invalid users count");

  const pageCount = Math.max(1, Math.ceil(total / PAGE_SIZE));
  const page = Math.min(requestedPage, pageCount);
  const offset = (page - 1) * PAGE_SIZE;
  const fetchUsers = (firstSignIn: "UNIX_TIMESTAMP(first_login_at)" | "NULL") => pool.execute<UserRow[]>(
    `SELECT id, first_name, last_name, phone, email,
            UNIX_TIMESTAMP(created_at) AS signedUpAt,
            ${firstSignIn} AS firstSignInAt,
            UNIX_TIMESTAMP(last_login_at) AS latestSignInAt
     FROM users
     ORDER BY created_at DESC, id DESC
     LIMIT ${PAGE_SIZE} OFFSET ${offset}`,
  );
  const [rows] = await fetchUsers("UNIX_TIMESTAMP(first_login_at)").catch((error: { code?: string }) => {
    if (error.code !== "ER_BAD_FIELD_ERROR") throw error;
    return fetchUsers("NULL");
  });
  return { rows, page, pageCount, total };
}

export default async function UsersPage({ searchParams }: {
  searchParams: { page?: string | string[] };
}) {
  const admin = await getEnquiryAdminSession(cookies().get(ENQUIRY_ADMIN_COOKIE)?.value);
  if (!admin) redirect("/admin/enquiries");

  const pageParam = Number(typeof searchParams.page === "string" ? searchParams.page : "");
  const requestedPage = Number.isSafeInteger(pageParam) && pageParam > 0 ? pageParam : 1;
  const data = await loadUsers(requestedPage).catch((error) => {
    console.error("Unable to load website users", { code: (error as { code?: string })?.code });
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
        <h1 className="text-3xl font-semibold tracking-[-1.5px] md:text-[40px]">Users</h1>

        {!data ? (
          <p role="alert" className="mt-6 rounded-lg border border-red-400/30 bg-red-400/10 px-4 py-3 text-sm text-red-300">
            Unable to load users. Please refresh the page.
          </p>
        ) : (
          <section className="mt-6 overflow-hidden rounded-xl border border-white/10 bg-[#151515]">
            <div className="overflow-x-auto">
              <table className="w-full min-w-[850px] border-collapse text-left text-sm">
                <thead className="border-b border-white/10 bg-white/[0.03] text-xs uppercase tracking-wide text-[#8A8A8A]">
                  <tr>{columns.map((label) => <th key={label} scope="col" className="px-4 py-3 font-medium">{label}</th>)}</tr>
                </thead>
                <tbody className="divide-y divide-white/10">
                  {data.rows.length ? data.rows.map((user) => (
                    <tr key={user.id} className="align-top">
                      <td className="min-w-32 break-words px-4 py-4 font-medium">
                        {[user.first_name, user.last_name].filter(Boolean).join(" ") || "—"}
                      </td>
                      <td className="min-w-40 px-4 py-4">
                        {user.phone && <p>{user.phone}</p>}
                        {user.email && <p className="break-all text-xs text-white/70">{user.email}</p>}
                        {!user.phone && !user.email && "—"}
                      </td>
                      <td className="whitespace-nowrap px-4 py-4 text-white/70">{formatTimestamp(user.signedUpAt)}</td>
                      <td className="whitespace-nowrap px-4 py-4 text-white/70">{formatTimestamp(user.firstSignInAt)}</td>
                      <td className="whitespace-nowrap px-4 py-4 text-white/70">{formatTimestamp(user.latestSignInAt)}</td>
                    </tr>
                  )) : (
                    <tr><td colSpan={columns.length} className="px-4 py-12 text-center text-[#8A8A8A]">No users found.</td></tr>
                  )}
                </tbody>
              </table>
            </div>
            <div className="flex flex-wrap items-center justify-between gap-3 border-t border-white/10 px-4 py-3 text-xs text-white/65">
              <span>{data.total} {data.total === 1 ? "user" : "users"}</span>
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
