"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";
import { useAuth } from "@/hooks/useAuth";
import ProfilePage from "./ProfilePage";
import MemberSessionPanel from "@/components/common/MemberSessionPanel";
import { ProfilePageData } from "@/types/staticPages";

interface ProfilePageWrapperProps {
  data: ProfilePageData;
  pageName: string;
  isMobile?: boolean;
}

export default function ProfilePageWrapper({
  data,
  pageName,
  isMobile,
}: ProfilePageWrapperProps) {
  const { isAuthenticated, user, sessionStatus } = useAuth();
  const router = useRouter();

  useEffect(() => {
    if (sessionStatus === "ready" && !isAuthenticated) router.replace("/");
  }, [isAuthenticated, sessionStatus, router]);

  if (!isAuthenticated || !user) return <MemberSessionPanel isMobile={isMobile} />;

  // Update the data with actual user information from Redux
  const updatedData: ProfilePageData = {
    ...data,
    userInfo: {
      name: user?.name || data.userInfo.name,
      email: user?.email || data.userInfo.email,
      phone: user?.phone || data.userInfo.phone,
      dateOfBirth: user?.dateOfBirth || data.userInfo.dateOfBirth,
      activePlan:
        user?.membershipInfo?.membershipType?.toString() ||
        data.userInfo.activePlan,
      planExpires: user?.membershipInfo?.expiresAt || data.userInfo.planExpires,
    },
  };

  return (
    <ProfilePage data={updatedData} pageName={pageName} isMobile={isMobile} />
  );
}
