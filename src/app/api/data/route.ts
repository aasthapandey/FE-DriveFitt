import { NextRequest, NextResponse } from "next/server";
import { DataFileType } from "@/types/dataFiles";

// Import all data files statically
import { homeData } from "@/data/home";
import { runningData } from "@/data/running";
import { contactUsData } from "@/data/contactUs";
import { cricketData } from "@/data/cricket";
import { fitnessData } from "@/data/fitness";
import { franchiseData } from "@/data/franchise";
import { recoveryData } from "@/data/recovery";
import { comingSoonData } from "@/data/comingSoon";
import { error404Data } from "@/data/error404";
import { licensesData } from "@/data/licenses";
import { privacyData } from "@/data/privacy";
import { termsData } from "@/data/terms";
import { navbarData } from "@/data/navbar";

// Create a data map for easy access
const dataMap = {
  [DataFileType.HOME]: homeData,
  [DataFileType.RUNNING]: runningData,
  [DataFileType.CONTACT_US]: contactUsData,
  [DataFileType.CRICKET]: cricketData,
  [DataFileType.FITNESS]: fitnessData,
  [DataFileType.FRANCHISE]: franchiseData,
  [DataFileType.RECOVERY]: recoveryData,
  [DataFileType.COMING_SOON]: comingSoonData,
  [DataFileType.ERROR_404]: error404Data,
  [DataFileType.LICENSES]: licensesData,
  [DataFileType.PRIVACY]: privacyData,
  [DataFileType.TERMS]: termsData,
  [DataFileType.NAVBAR]: navbarData,
};

// GET handler
export async function GET(request: NextRequest) {
  try {
    const searchParams = request.nextUrl.searchParams;
    const fileType = parseInt(searchParams.get("fileType") || "0");

    if (!fileType || !Object.values(DataFileType).includes(fileType)) {
      return NextResponse.json(
        { error: "Invalid fileType parameter" },
        { status: 400 }
      );
    }

    // Get data from the static import map
    const data = dataMap[fileType as DataFileType];

    if (!data) {
      return NextResponse.json({ error: "Data not found" }, { status: 404 });
    }

    return NextResponse.json(data);
  } catch (error) {
    console.error("Error reading data:", error);
    return NextResponse.json(
      { error: error instanceof Error ? error.message : "Error reading data" },
      { status: 500 }
    );
  }
}
