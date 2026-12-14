// Apple Push Notification service (Task 20a, Blueprint §8): how READY reaches the App Clip on
// a locked iPhone. Token authentication: a short JWT signed with our APNs key (ES256), reused
// for 50 minutes as Apple asks (signing more often than every 20 minutes is refused). One
// HTTP/2 connection is kept open and reconnected when it closes. Built on node:http2 and
// node:crypto, so no extra dependency.
//
// Failures throw ApnsSendError, a PushSendError: the alert loop treats both channels the
// same way. Apple's reason ("BadDeviceToken", "Unregistered"...) is kept for the logs; the
// device token never is.
import { createPrivateKey, sign, type KeyObject } from "node:crypto";
import { connect, constants, type ClientHttp2Session } from "node:http2";
import { PushSendError } from "./push.ts";

export interface ApnsConfig {
  /** The key's 10-character ID from the Apple Developer site. */
  keyId: string;
  teamId: string;
  /** The .p8 key file's contents (PEM). */
  privateKey: string;
  /** The App Clip's bundle ID. */
  topic: string;
  /** The full app's bundle ID (Task 21a): its pushes and order card use this topic. */
  appTopic: string;
  /** https://api.push.apple.com, or the sandbox for builds run from Xcode. */
  url: string;
}

/** An update to the App Clip's order card (Live Activity, Task 20b). Never a sound. */
export interface LiveActivityUpdate {
  event: "update" | "end";
  /** Decoded by the card as OrderCardState (apps/ios/OrdoragoKit). */
  contentState: Record<string, unknown>;
  /** Seconds: iOS ignores an update older than the one it shows. */
  timestamp: number;
  /** Seconds: when an ended card leaves the Lock Screen. */
  dismissalDate?: number;
}

export interface ApnsMessage {
  pushType: "alert" | "background" | "liveactivity";
  title: string;
  body: string;
  /** Seconds Apple may hold the message for a phone that is offline. */
  ttlSeconds: number;
  /** 10: at once (alerts); 5: when convenient (background, as Apple requires). */
  priority: 10 | 5;
  /** A newer message with the same ID replaces an older one still showing. */
  collapseId: string;
  /** Which app the token is for: the App Clip (the default) or the full app (Task 21a). */
  app?: "clip" | "full";
  /**
   * Alerts only. "time-sensitive" rings through Focus modes (Sleep, Do Not Disturb), like a
   * pager. Only the full app may use it: Apple doesn't offer it to App Clips (decision 45).
   */
  interruptionLevel?: "active" | "time-sensitive";
  /**
   * Alerts only: a sound file in the app (default: iOS's own). READY uses the 10-second pager
   * ring, so with a reminder every 10 s a locked phone rings and buzzes until "I'm coming". A phone
   * whose app predates the file plays the default sound instead.
   */
  sound?: string;
  /** Read by the App Clip: what happened and which branch page to open. */
  data?: { kind: string; code: string };
  /** The order card's new state (pushType "liveactivity" only). */
  liveActivity?: LiveActivityUpdate;
}

export type ApnsSend = (deviceToken: string, message: ApnsMessage) => Promise<void>;

export interface ApnsSender {
  send: ApnsSend;
  /** Closes the connection (worker shutdown). */
  close(): void;
}

/** A refusal from APNs: the status and Apple's reason, if it looks like one. */
export class ApnsSendError extends PushSendError {
  readonly reason: string | null;
  constructor(statusCode: number | null, reason: string | null) {
    super(statusCode);
    this.reason = reason;
  }
}

/** Apple asks for a new token at most every 20 min and accepts one for up to 60 min. */
const TOKEN_LIFETIME_MS = 50 * 60_000;

const b64 = (value: object) => Buffer.from(JSON.stringify(value)).toString("base64url");

function reasonOf(body: string): string | null {
  try {
    const reason = (JSON.parse(body) as { reason?: unknown }).reason;
    return typeof reason === "string" && /^[A-Za-z]{1,40}$/.test(reason) ? reason : null;
  } catch {
    return null;
  }
}

export function apnsSender(
  config: ApnsConfig,
  options: { now?: () => number; timeoutMs?: number } = {},
): ApnsSender {
  const now = options.now ?? Date.now;
  const timeoutMs = options.timeoutMs ?? 10_000;
  const key: KeyObject = createPrivateKey(config.privateKey);
  let jwt: { token: string; at: number } | null = null;
  let session: ClientHttp2Session | null = null;

  function bearer(): string {
    const t = now();
    if (jwt && t - jwt.at < TOKEN_LIFETIME_MS) return jwt.token;
    const signed = `${b64({ alg: "ES256", kid: config.keyId })}.${b64({
      iss: config.teamId,
      iat: Math.floor(t / 1000),
    })}`;
    const signature = sign("sha256", Buffer.from(signed), { key, dsaEncoding: "ieee-p1363" });
    jwt = { token: `${signed}.${signature.toString("base64url")}`, at: t };
    return jwt.token;
  }

  function client(): ClientHttp2Session {
    if (session && !session.closed && !session.destroyed) return session;
    const s = connect(config.url);
    const forget = () => {
      if (session === s) session = null;
    };
    // Errors reach the request that was waiting on it; the next send connects again
    s.on("error", forget);
    s.on("close", forget);
    s.on("goaway", forget);
    session = s;
    return s;
  }

  const topicOf = (message: ApnsMessage) =>
    message.app === "full" ? config.appTopic : config.topic;

  const send: ApnsSend = (deviceToken, message) =>
    new Promise<void>((resolve, reject) => {
      const la = message.liveActivity;
      const payload =
        message.pushType === "liveactivity" && la
          ? {
              aps: {
                timestamp: la.timestamp,
                event: la.event,
                "content-state": la.contentState,
                ...(la.dismissalDate === undefined ? {} : { "dismissal-date": la.dismissalDate }),
              },
            }
          : message.pushType === "alert"
            ? {
                aps: {
                  alert: { title: message.title, body: message.body },
                  sound: message.sound ?? "default",
                  "interruption-level": message.interruptionLevel ?? "active",
                },
                ...message.data,
              }
            : { aps: { "content-available": 1 }, ...message.data };
      let settled = false;
      const done = (error?: Error) => {
        if (settled) return;
        settled = true;
        if (error) reject(error);
        else resolve();
      };
      let request;
      try {
        request = client().request({
          ":method": "POST",
          ":path": `/3/device/${deviceToken}`,
          authorization: `bearer ${bearer()}`,
          // Each app has its topic; the order card's is derived from it
          "apns-topic":
            message.pushType === "liveactivity"
              ? `${topicOf(message)}.push-type.liveactivity`
              : topicOf(message),
          "apns-push-type": message.pushType,
          "apns-priority": String(message.priority),
          "apns-expiration": String(Math.floor(now() / 1000) + message.ttlSeconds),
          "apns-collapse-id": message.collapseId,
          "content-type": "application/json",
        });
      } catch {
        done(new ApnsSendError(null, null));
        return;
      }
      request.setTimeout(timeoutMs, () => {
        request.close(constants.NGHTTP2_CANCEL);
        done(new ApnsSendError(null, null));
      });
      let status: number | null = null;
      let body = "";
      request.setEncoding("utf8");
      request.on("response", (headers) => {
        status = Number(headers[":status"]);
      });
      request.on("data", (chunk: string) => {
        if (body.length < 2048) body += chunk;
      });
      request.on("end", () => {
        if (status === 200) return done();
        const reason = reasonOf(body);
        // Signed too long ago in Apple's view: sign afresh on the next send
        if (reason === "ExpiredProviderToken") jwt = null;
        done(new ApnsSendError(status, reason));
      });
      request.on("error", () => done(new ApnsSendError(null, null)));
      request.end(JSON.stringify(payload));
    });

  return {
    send,
    close() {
      session?.close();
      session = null;
    },
  };
}
