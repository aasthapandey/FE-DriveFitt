"use client";

import Navbar from "@/components/common/Navbar";
import { navbarData } from "@/data/navbar";
import { useAuth } from "@/hooks/useAuth";

export default function MemberSessionPanel({ isMobile }: { isMobile?: boolean }) {
  const { sessionStatus, loadUser } = useAuth();

  return (
    <div className="min-h-screen bg-[#0D0D0D] text-white">
      <Navbar data={navbarData} isMobile={isMobile} />
      <div className="mx-auto max-w-[1320px] px-6 py-12 sm:px-10">
        {sessionStatus === "unavailable" ? (
          <div className="space-y-4">
            <p role="alert" className="text-white/80">We couldn’t check your sign-in.</p>
            <button type="button" className="rounded-lg bg-[#00DBDC] px-5 py-2.5 font-medium text-[#0D0D0D]"
              onClick={() => void loadUser()}>
              Try again
            </button>
          </div>
        ) : (
          <p role="status" className="text-white/75">Loading your account…</p>
        )}
      </div>
    </div>
  );
}
