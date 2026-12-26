// Apple Push Notification service (Task 20a, Blueprint §8): how READY reaches the App Clip on
// a locked iPhone. Token authentication: a short JWT signed with our APNs key (ES256), reused
// for 50 minutes as Apple asks (signing more often than every 20 minutes is refused). Apple
// speaks only HTTP/2. How a request travels is a transport of its own: Node's node:http2
// keeps one connection open and reconnects when it closes (apns-http2.ts), and the Edge
// Functions, which have no such client, use their fetch, which does the same by itself.
//
// Failures throw ApnsSendError, a PushSendError: the alert loop treats both channels the
// same way. Apple's reason ("BadDeviceToken", "Unregistered"...) is kept for the logs; the
// device token never is.
import { createPrivateKey, webcrypto } from "node:crypto";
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
   * Alerts only: a sound file in the app (default: iOS's own). READY uses the 5-second pager
   * ring, so with a reminder every 5 s a locked phone rings and buzzes until "I'm coming". A phone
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

export interface ApnsAnswer {
  status: number;
  body: string;
}

/** Carries one request to Apple. Rejects when there was no answer. */
export interface ApnsTransport {
  post(
    url: { origin: string; path: string },
    headers: Record<string, string>,
    body: string,
    timeoutMs: number,
  ): Promise<ApnsAnswer>;
  close(): void;
}

/** For runtimes whose fetch speaks HTTP/2, such as Deno. Node's does not. */
export function fetchTransport(fetcher: typeof fetch = fetch): ApnsTransport {
  return {
    async post({ origin, path }, headers, body, timeoutMs) {
      const response = await fetcher(`${origin}${path}`, {
        method: "POST",
        headers,
        body,
        signal: AbortSignal.timeout(timeoutMs),
      });
      return { status: response.status, body: await response.text() };
    },
    close() {},
  };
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
  transport: ApnsTransport,
  options: { now?: () => number; timeoutMs?: number } = {},
): ApnsSender {
  const now = options.now ?? Date.now;
  const timeoutMs = options.timeoutMs ?? 10_000;
  // Web Crypto, not node:crypto's sign(): Supabase's runtime ignores its `dsaEncoding` there and
  // gives a signature Apple refuses (measured 2026-12-26). This one is the same everywhere.
  const algorithm = { name: "ECDSA", namedCurve: "P-256", hash: "SHA-256" };
  const pkcs8 = createPrivateKey(config.privateKey).export({ type: "pkcs8", format: "der" });
  let jwt: { token: string; at: number } | null = null;

  /** Only a token that was signed is kept: after a failure the next send signs again. */
  async function bearer(): Promise<string> {
    const t = now();
    if (jwt && t - jwt.at < TOKEN_LIFETIME_MS) return jwt.token;
    const signed = `${b64({ alg: "ES256", kid: config.keyId })}.${b64({
      iss: config.teamId,
      iat: Math.floor(t / 1000),
    })}`;
    const key = await webcrypto.subtle.importKey("pkcs8", pkcs8, algorithm, false, ["sign"]);
    const signature = await webcrypto.subtle.sign(algorithm, key, Buffer.from(signed));
    const token = `${signed}.${Buffer.from(signature).toString("base64url")}`;
    jwt = { token, at: t };
    return token;
  }

  const topicOf = (message: ApnsMessage) =>
    message.app === "full" ? config.appTopic : config.topic;

  const payloadOf = (message: ApnsMessage) => {
    const la = message.liveActivity;
    if (message.pushType === "liveactivity" && la) {
      return {
        aps: {
          timestamp: la.timestamp,
          event: la.event,
          "content-state": la.contentState,
          ...(la.dismissalDate === undefined ? {} : { "dismissal-date": la.dismissalDate }),
        },
      };
    }
    if (message.pushType === "alert") {
      return {
        aps: {
          alert: { title: message.title, body: message.body },
          sound: message.sound ?? "default",
          "interruption-level": message.interruptionLevel ?? "active",
        },
        ...message.data,
      };
    }
    return { aps: { "content-available": 1 }, ...message.data };
  };

  const send: ApnsSend = async (deviceToken, message) => {
    const token = await bearer().catch(() => {
      // Our own word, never the error: it says the key is the problem, not Apple or the phone
      throw new ApnsSendError(null, "SigningFailed");
    });
    let answer: ApnsAnswer;
    try {
      answer = await transport.post(
        { origin: config.url, path: `/3/device/${deviceToken}` },
        {
          authorization: `bearer ${token}`,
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
        },
        JSON.stringify(payloadOf(message)),
        timeoutMs,
      );
    } catch {
      // The error may name the address, which holds the device token: it is never kept
      throw new ApnsSendError(null, null);
    }
    if (answer.status === 200) return;
    const reason = reasonOf(answer.body);
    // Signed too long ago in Apple's view: sign afresh on the next send
    if (reason === "ExpiredProviderToken") jwt = null;
    throw new ApnsSendError(answer.status, reason);
  };

  return { send, close: () => transport.close() };
}
