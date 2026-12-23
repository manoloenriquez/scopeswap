import { NextResponse } from "next/server";
import { currentDemoToken } from "@/server";

export const dynamic = "force-dynamic";

/** A stable address for the sample client link, whose real token changes on every reset. */
export async function GET() {
  const token = await currentDemoToken();
  return new NextResponse(null, { status: 307, headers: { Location: token ? `/p/${token}` : "/dashboard", "Cache-Control": "no-store" } });
}
