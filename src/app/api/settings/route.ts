import { NextRequest, NextResponse } from "next/server";
import { getSetting, setSetting } from "@/lib/db";

export async function GET() {
  try {
    const token = getSetting("github_token") || "";
    const hasToken = Boolean(token.trim());
    const maskedToken = hasToken
      ? `${token.slice(0, 4)}••••••${token.slice(-4)}`
      : "";
    return NextResponse.json({
      hasToken,
      maskedToken,
    });
  } catch (error) {
    console.error("GET /api/settings error:", error);
    return NextResponse.json({ error: "读取设置失败" }, { status: 500 });
  }
}

export async function PUT(request: NextRequest) {
  try {
    const body = (await request.json()) as { githubToken?: string };
    if (typeof body.githubToken === "string") {
      setSetting("github_token", body.githubToken.trim());
    }
    const token = getSetting("github_token") || "";
    const hasToken = Boolean(token.trim());
    const maskedToken = hasToken
      ? `${token.slice(0, 4)}••••••${token.slice(-4)}`
      : "";
    return NextResponse.json({
      ok: true,
      hasToken,
      maskedToken,
    });
  } catch (error) {
    console.error("PUT /api/settings error:", error);
    return NextResponse.json({ error: "保存设置失败" }, { status: 500 });
  }
}
