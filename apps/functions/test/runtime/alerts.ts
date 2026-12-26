// Runs inside Supabase's own runtime (scripts/runtime.mjs): takes the settings the live server
// takes, does all its encryption and signing, opens logos, and answers with the results for Node to check.
import { endpointHash, openSecret, sealSecret, secretKey } from "@ordorago/db";
import { apnsSender, type ApnsTransport } from "@ordorago/worker/apns";
import { parseEnv } from "@ordorago/worker/env";
import { checkedLogo } from "../../../api/src/logo.ts";
import { signedByStripe } from "../../../api/src/stripe.ts";
import { pushRequest } from "../../../worker/test/push-request.ts";
import { edge } from "../../src/edge.ts";

interface Given {
  sealed: string;
  /** The same with one bit changed: opening it must fail. */
  tampered: string;
  subscription: { endpoint: string; keys: { p256dh: string; auth: string } };
  stripe: { body: string; header: string; secret: string };
  /** PNGs, base64. */
  logos: string[];
}

function refuses(open: () => string): boolean {
  try {
    open();
    return false;
  } catch {
    return true;
  }
}

async function toApple(apns: Parameters<typeof apnsSender>[0]) {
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
  return sent.authorization;
}

edge.Deno.serve(async (request) => {
  try {
    const given = (await request.json()) as Given;
    const { apns, push } = parseEnv({ ...process.env, DATABASE_URL: "postgres://x@127.0.0.1/x" });
    if (!apns || !push) throw new Error("the alert settings are missing");
    const key = secretKey(process.env.PUSH_ENCRYPTION_KEY ?? "");
    const { body, header, secret } = given.stripe;
    return Response.json({
      apple: await toApple(apns),
      opened: openSecret(key, given.sealed),
      tamperedRefused: refuses(() => openSecret(key, given.tampered)),
      sealed: sealSecret(key, "from the runtime"),
      hash: endpointHash(key, given.subscription.endpoint),
      push: pushRequest(given.subscription, "Ready 42", {
        publicKey: process.env.VAPID_PUBLIC_KEY ?? "",
        privateKey: process.env.VAPID_PRIVATE_KEY ?? "",
        subject: process.env.VAPID_SUBJECT ?? "",
      }),
      logos: await Promise.all(
        given.logos.map(async (png) => (await checkedLogo(Buffer.from(png, "base64"))) !== null),
      ),
      stripe: signedByStripe(Buffer.from(body), header, secret),
      forged: signedByStripe(Buffer.from(`${body} `), header, secret),
    });
  } catch (error) {
    const text = error instanceof Error ? `${error.message}\n${error.stack ?? ""}` : "failed";
    return new Response(text, { status: 500 });
  }
});
