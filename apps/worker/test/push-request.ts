// What web-push would send, without sending it: for the check inside Supabase's runtime
// (apps/functions/scripts/runtime.mjs).
import webpush from "web-push";
import type { Vapid } from "../src/push.ts";

export function pushRequest(target: webpush.PushSubscription, payload: string, vapid: Vapid) {
  const { headers, body } = webpush.generateRequestDetails(target, payload, {
    vapidDetails: vapid,
  });
  return { authorization: String(headers.Authorization), body: body?.toString("base64url") };
}
