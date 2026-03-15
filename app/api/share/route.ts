import { NextRequest } from "next/server";

export async function POST(req: NextRequest) {
  const { category } = await req.json().catch(() => ({}));
  // Return the current page URL as the share link
  const origin = req.headers.get("origin") ?? "";
  const url = category ? `${origin}/?category=${encodeURIComponent(category)}` : origin;
  return Response.json({ url });
}
