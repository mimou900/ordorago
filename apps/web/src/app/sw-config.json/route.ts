// The push service worker's settings (Task 15): the API it may call. Served by the server
// from its own configuration, so script injected on a page can never point the worker's
// "I'm coming" (and the order token it carries) at another address (security review).
const API_URL = process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:4000";

export function GET() {
  return Response.json(
    { api: API_URL.replace(/\/$/, "") },
    { headers: { "cache-control": "no-store" } },
  );
}
