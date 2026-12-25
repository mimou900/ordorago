// The counter stand's QR code as SVG (Task 18a): it leads to /r/<code>, the location's
// customer page. Built on the server with qrcode-generator, so no QR code reaches a browser
// bundle. Codes are public (printed on every stand), so this needs no sign-in.
import type { NextRequest } from "next/server";
import { linkOrigin } from "@/lib/origins";
import { qrSvg } from "@/lib/qr";

/** The counter code alphabet (packages/db/src/qr.ts): 8 characters, no look-alikes. */
const CODE = /^[23456789abcdefghjkmnpqrstuvwxyz]{8}$/;
/** apps/api/src/order-qr.ts */
const TICKET = /^[23456789abcdefghjkmnpqrstuvwxyz]{12}$/;
/** What parseOrderNumber can make: up to 4 letters and 6 digits. */
const NUMBER = /^[A-Z]{0,4}\d{1,6}$/;

export async function GET(request: NextRequest, { params }: { params: Promise<{ code: string }> }) {
  const { code } = await params;
  if (!CODE.test(code)) return new Response("Not found", { status: 404 });
  const link = new URL(`/r/${code}`, linkOrigin(request.nextUrl.origin));
  // ?s= a code for one order (a friend's phone, or staff turning theirs round), ?n= a numbered
  // paper ticket: only these exact shapes ever go into the picture
  const { searchParams } = request.nextUrl;
  const ticket = searchParams.get("s");
  const number = searchParams.get("n");
  if (ticket !== null) {
    if (!TICKET.test(ticket)) return new Response("Not found", { status: 404 });
    link.searchParams.set("s", ticket);
  } else if (number !== null) {
    if (!NUMBER.test(number)) return new Response("Not found", { status: 404 });
    link.searchParams.set("n", number);
  }
  const url = link.toString();
  // ?on=paper: white behind the code, for the printed stand
  const on = searchParams.get("on") === "paper" ? "paper" : "screen";
  return new Response(qrSvg(url, on), {
    headers: {
      "content-type": "image/svg+xml",
      // The link inside comes from this request's host: only the screen's own browser may
      // keep it, never a shared cache that could hand one host's answer to another
      "cache-control": ticket === null ? "private, max-age=86400" : "private, no-store",
      // An SVG opened on its own runs nothing: no scripts, no outside requests
      "content-security-policy": "default-src 'none'; style-src 'unsafe-inline'",
    },
  });
}
