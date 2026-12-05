import { headers } from "next/headers";
import Footer from "@/components/common/Footer";
import Navbar from "@/components/common/Navbar";
import { homeData } from "@/data/home";
import { navbarData } from "@/data/navbar";
import { isMobileDevice } from "@/utils/deviceDetection";

export const dynamic = "force-dynamic";

export default function EventsLayout({ children }: { children: React.ReactNode }) {
  const isMobile = isMobileDevice(headers().get("user-agent") || "");

  return (
    <div className="flex min-h-screen flex-col bg-[#0D0D0D] text-white">
      <Navbar data={navbarData} isMobile={isMobile} />
      {children}
      {homeData.footerSection && (
        <div id="events-site-footer" className="mt-auto">
          <Footer data={homeData.footerSection} isMobile={isMobile} />
        </div>
      )}
    </div>
  );
}
