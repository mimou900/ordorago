// Runs inside Supabase's own runtime (scripts/runtime.mjs): takes the settings the live worker
// takes and answers with what it would send to Apple.
import { apnsSender, type ApnsTransport } from "@ordorago/worker/apns";
import { parseEnv } from "@ordorago/worker/env";
import { edge } from "../../src/edge.ts";

edge.Deno.serve(async () => {
  try {
    const { apns, push } = parseEnv({ ...process.env, DATABASE_URL: "postgres://x@127.0.0.1/x" });
    if (!apns || !push) throw new Error("the alert settings are missing");
    let sent: Record<string, string> = {};
    const transport: ApnsTransport = {
      post: (_to, headers) => {
        sent = headers;
        return Promise.resolve({ status: 200, body: "" });
      },
      close: () => {},
    };
    await apnsSender(apns, transport).send("0".repeat(64), {
      pushType: "alert",
      title: "Ready",
      body: "42",
      ttlSeconds: 60,
      priority: 10,
      collapseId: "check",
    });
    return Response.json(sent);
  } catch (error) {
    return new Response(error instanceof Error ? error.message : "failed", { status: 500 });
  }
});
