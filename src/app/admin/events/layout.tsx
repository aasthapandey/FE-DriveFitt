import type { Metadata } from "next";
import { cookies } from "next/headers";
import Image from "next/image";
import Link from "next/link";
import { redirect } from "next/navigation";
import AdminTabs from "@/components/EnquiryAdminDashboard/AdminTabs";
import { ENQUIRY_ADMIN_COOKIE, getEnquiryAdminSession } from "@/lib/enquiryAdminService";

export const metadata: Metadata = {
  title: "Events admin | Drive FITT",
  robots: { index: false, follow: false },
};

export default async function EventAdminLayout({ children }: { children: React.ReactNode }) {
  const admin = await getEnquiryAdminSession(cookies().get(ENQUIRY_ADMIN_COOKIE)?.value);
  if (!admin) redirect("/admin/enquiries");

  return (
    <main className="min-h-screen bg-[#0D0D0D] text-white">
      <header className="border-b border-white/10 px-5 py-5 md:px-10">
        <div className="mx-auto flex max-w-[1440px] items-center justify-between gap-4">
          <Link href="/admin/enquiries">
            <Image src="/images/logo.svg" alt="Drive FITT admin" width={338} height={36} className="h-auto w-[175px] md:w-[220px]" />
          </Link>
          <p className="text-sm font-medium">{admin.name}</p>
        </div>
      </header>
      <div className="mx-auto max-w-[1440px] px-5 py-8 md:px-10 md:py-10">
        <AdminTabs active="/admin/events" />
        {children}
      </div>
    </main>
  );
}
