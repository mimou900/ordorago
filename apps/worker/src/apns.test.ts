// The APNs sender (Task 20a) against a local HTTP/2 server that stands in for Apple's.
import { generateKeyPairSync, verify, webcrypto, type KeyObject } from "node:crypto";
import { createServer, type Http2Server, type IncomingHttpHeaders } from "node:http2";
import type { AddressInfo } from "node:net";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { http2Transport } from "./apns-http2.ts";
import { ApnsSendError, apnsSender, fetchTransport, type ApnsMessage } from "./apns.ts";

interface Seen {
  headers: IncomingHttpHeaders;
  body: string;
  session: unknown;
}

let server: Http2Server;
let url: string;
const seen: Seen[] = [];
/** What the fake Apple answers next: status and body. */
let answer: { status: number; body?: string; hang?: boolean } = { status: 200 };

let privatePem: string;
let publicKey: KeyObject;

beforeAll(async () => {
  const pair = generateKeyPairSync("ec", { namedCurve: "P-256" });
  privatePem = pair.privateKey.export({ type: "pkcs8", format: "pem" }).toString();
  publicKey = pair.publicKey;
  server = createServer();
  server.on("stream", (stream, headers) => {
    let body = "";
    stream.setEncoding("utf8");
    stream.on("data", (c: string) => (body += c));
    stream.on("end", () => {
      seen.push({ headers, body, session: stream.session });
      if (answer.hang) return;
      stream.respond({ ":status": answer.status, "content-type": "application/json" });
      stream.end(answer.body ?? "");
    });
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  url = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});

afterAll(async () => {
  await new Promise<void>((resolve) => server.close(() => resolve()));
});

afterEach(() => {
  seen.length = 0;
  answer = { status: 200 };
});

const token = "ab".repeat(32);
const ready: ApnsMessage = {
  pushType: "alert",
  title: "Order 034 is ready",
  body: "Collect it at the counter",
  ttlSeconds: 900,
  priority: 10,
  collapseId: "o1abc",
  data: { kind: "ready", code: "gbd7byn4" },
};

function make(now = () => 1_800_000_000_000) {
  return apnsSender(
    {
      keyId: "ABC123DEFG",
      teamId: "ZDUL8RVQSJ",
      privateKey: privatePem,
      topic: "com.ordorago.app.Clip",
      appTopic: "com.ordorago.app",
      url,
    },
    http2Transport(),
    { now, timeoutMs: 500 },
  );
}

function decodeJwt(jwt: string) {
  const [h, c, s] = jwt.split(".") as [string, string, string];
  return {
    header: JSON.parse(Buffer.from(h, "base64url").toString()),
    claims: JSON.parse(Buffer.from(c, "base64url").toString()),
    valid: verify(
      "sha256",
      Buffer.from(`${h}.${c}`),
      { key: publicKey, dsaEncoding: "ieee-p1363" },
      Buffer.from(s, "base64url"),
    ),
  };
}

describe("sending to APNs", () => {
  it("posts an alert to /3/device/<token> with Apple's headers and a signed token", async () => {
    const apns = make();
    await apns.send(token, ready);
    apns.close();
    const [req] = seen;
    expect(req?.headers[":method"]).toBe("POST");
    expect(req?.headers[":path"]).toBe(`/3/device/${token}`);
    expect(req?.headers["apns-topic"]).toBe("com.ordorago.app.Clip");
    expect(req?.headers["apns-push-type"]).toBe("alert");
    expect(req?.headers["apns-priority"]).toBe("10");
    expect(req?.headers["apns-expiration"]).toBe(String(1_800_000_000 + 900));
    expect(req?.headers["apns-collapse-id"]).toBe("o1abc");
    const auth = String(req?.headers.authorization);
    expect(auth.startsWith("bearer ")).toBe(true);
    const jwt = decodeJwt(auth.slice(7));
    expect(jwt.header).toEqual({ alg: "ES256", kid: "ABC123DEFG" });
    expect(jwt.claims).toEqual({ iss: "ZDUL8RVQSJ", iat: 1_800_000_000 });
    expect(jwt.valid).toBe(true);
    expect(JSON.parse(req?.body ?? "")).toEqual({
      aps: {
        alert: { title: "Order 034 is ready", body: "Collect it at the counter" },
        sound: "default",
        "interruption-level": "active",
      },
      kind: "ready",
      code: "gbd7byn4",
    });
  });

  it("a failed signature says so, and the next send signs again", async () => {
    const apns = make();
    const sign = vi.spyOn(webcrypto.subtle, "sign").mockRejectedValueOnce(new Error("no"));
    await expect(apns.send(token, ready)).rejects.toMatchObject({ reason: "SigningFailed" });
    expect(seen).toHaveLength(0);
    await apns.send(token, ready);
    expect(seen).toHaveLength(1);
    sign.mockRestore();
    apns.close();
  });

  it("an alert may name a sound file in the app", async () => {
    const apns = make();
    await apns.send(token, { ...ready, sound: "ready.caf" });
    apns.close();
    expect(JSON.parse(seen[0]?.body ?? "").aps.sound).toBe("ready.caf");
  });

  it("an order card update goes to the card's topic, with its state, no alert and no sound", async () => {
    const apns = make();
    const state = { status: "READY", acknowledged: false, recalled: false, cancelReason: null };
    await apns.send(token, {
      pushType: "liveactivity",
      title: "",
      body: "",
      ttlSeconds: 900,
      priority: 10,
      collapseId: "c1abc",
      liveActivity: { event: "update", contentState: state, timestamp: 1_800_000_000 },
    });
    await apns.send(token, {
      pushType: "liveactivity",
      title: "",
      body: "",
      ttlSeconds: 900,
      priority: 10,
      collapseId: "c2abc",
      liveActivity: {
        event: "end",
        contentState: { ...state, status: "CANCELLED" },
        timestamp: 1_800_000_000,
        dismissalDate: 1_800_000_900,
      },
    });
    apns.close();
    expect(seen[0]?.headers["apns-topic"]).toBe("com.ordorago.app.Clip.push-type.liveactivity");
    expect(seen[0]?.headers["apns-push-type"]).toBe("liveactivity");
    expect(JSON.parse(seen[0]?.body ?? "")).toEqual({
      aps: { timestamp: 1_800_000_000, event: "update", "content-state": state },
    });
    expect(JSON.parse(seen[1]?.body ?? "")).toEqual({
      aps: {
        timestamp: 1_800_000_000,
        event: "end",
        "content-state": { ...state, status: "CANCELLED" },
        "dismissal-date": 1_800_000_900,
      },
    });
  });

  it("the full app's pushes use its own topic, and only they may be Time Sensitive", async () => {
    const apns = make();
    await apns.send(token, { ...ready, app: "full", interruptionLevel: "time-sensitive" });
    await apns.send(token, {
      app: "full",
      pushType: "liveactivity",
      title: "",
      body: "",
      ttlSeconds: 900,
      priority: 5,
      collapseId: "c1abc",
      liveActivity: {
        event: "update",
        contentState: {
          status: "WAITING",
          acknowledged: false,
          recalled: false,
          cancelReason: null,
        },
        timestamp: 1_800_000_000,
      },
    });
    await apns.send(token, { ...ready, app: "clip" });
    apns.close();
    expect(seen.map((r) => r.headers["apns-topic"])).toEqual([
      "com.ordorago.app",
      "com.ordorago.app.push-type.liveactivity",
      "com.ordorago.app.Clip",
    ]);
    expect(JSON.parse(seen[0]?.body ?? "").aps["interruption-level"]).toBe("time-sensitive");
    expect(JSON.parse(seen[2]?.body ?? "").aps["interruption-level"]).toBe("active");
  });

  it("a background push carries no alert and no sound", async () => {
    const apns = make();
    await apns.send(token, {
      pushType: "background",
      title: "",
      body: "",
      ttlSeconds: 300,
      priority: 5,
      collapseId: "v1abc",
    });
    apns.close();
    expect(seen[0]?.headers["apns-push-type"]).toBe("background");
    expect(seen[0]?.headers["apns-priority"]).toBe("5");
    expect(JSON.parse(seen[0]?.body ?? "")).toEqual({ aps: { "content-available": 1 } });
  });

  it("reuses one connection and one signed token for 50 minutes, then signs a new one", async () => {
    let clock = 1_800_000_000_000;
    const apns = make(() => clock);
    await apns.send(token, ready);
    await apns.send(token, ready);
    clock += 49 * 60_000;
    await apns.send(token, ready);
    clock += 2 * 60_000;
    await apns.send(token, ready);
    apns.close();
    const auths = seen.map((s) => s.headers.authorization);
    expect(auths[0]).toBe(auths[1]);
    expect(auths[1]).toBe(auths[2]);
    expect(auths[3]).not.toBe(auths[2]);
    expect(new Set(seen.map((s) => s.session)).size).toBe(1);
  });

  it.each([
    [410, "Unregistered"],
    [400, "BadDeviceToken"],
    [429, "TooManyRequests"],
    [500, "InternalServerError"],
  ])("a %i answer throws with its status and Apple's reason", async (status, reason) => {
    answer = { status, body: JSON.stringify({ reason }) };
    const apns = make();
    const error = await apns.send(token, ready).catch((e: unknown) => e);
    apns.close();
    expect(error).toBeInstanceOf(ApnsSendError);
    expect(error).toMatchObject({ statusCode: status, reason });
  });

  it("an odd reason from the server is dropped, never logged as is", async () => {
    answer = { status: 400, body: JSON.stringify({ reason: "<script>x</script>" }) };
    const apns = make();
    const error = await apns.send(token, ready).catch((e: unknown) => e);
    apns.close();
    expect(error).toMatchObject({ statusCode: 400, reason: null });
  });

  it("an expired provider token is signed again on the next send", async () => {
    let clock = 1_800_000_000_000;
    const apns = make(() => clock);
    answer = { status: 403, body: JSON.stringify({ reason: "ExpiredProviderToken" }) };
    await expect(apns.send(token, ready)).rejects.toMatchObject({ statusCode: 403 });
    answer = { status: 200 };
    clock += 1_000;
    await apns.send(token, ready);
    apns.close();
    expect(seen[1]?.headers.authorization).not.toBe(seen[0]?.headers.authorization);
  });

  it("no answer in time is a network failure (status null)", async () => {
    answer = { status: 200, hang: true };
    const apns = make();
    const error = await apns.send(token, ready).catch((e: unknown) => e);
    apns.close();
    expect(error).toMatchObject({ statusCode: null });
  });

  it("an unreachable server is a network failure, and the next send connects again", async () => {
    const apns = apnsSender(
      {
        keyId: "ABC123DEFG",
        teamId: "ZDUL8RVQSJ",
        privateKey: privatePem,
        topic: "com.ordorago.app.Clip",
        appTopic: "com.ordorago.app",
        url: "http://127.0.0.1:1",
      },
      http2Transport(),
      { timeoutMs: 500 },
    );
    await expect(apns.send(token, ready)).rejects.toMatchObject({ statusCode: null });
    await expect(apns.send(token, ready)).rejects.toMatchObject({ statusCode: null });
    apns.close();
  });
});

describe("over fetch (the Edge Functions)", () => {
  const over = (fetcher: typeof fetch) =>
    apnsSender(
      {
        keyId: "ABC123DEFG",
        teamId: "ZDUL8RVQSJ",
        privateKey: privatePem,
        topic: "com.ordorago.app.Clip",
        appTopic: "com.ordorago.app",
        url: "https://api.push.apple.com",
      },
      fetchTransport(fetcher),
      { now: () => 1_800_000_000_000, timeoutMs: 500 },
    );

  it("sends the same request as over node:http2", async () => {
    const http2 = make();
    await http2.send(token, ready);
    http2.close();
    let request: Request | undefined;
    await over(async (input, init) => {
      request = new Request(input as string, init);
      return new Response(null, { status: 200 });
    }).send(token, ready);

    expect(request?.method).toBe("POST");
    expect(request?.url).toBe(`https://api.push.apple.com/3/device/${token}`);
    for (const name of [
      "apns-topic",
      "apns-push-type",
      "apns-priority",
      "apns-expiration",
      "apns-collapse-id",
      "content-type",
    ])
      expect(request?.headers.get(name)).toBe(seen[0]?.headers[name]);
    const jwt = decodeJwt((request?.headers.get("authorization") ?? "").slice("bearer ".length));
    expect(jwt.valid).toBe(true);
    expect(await request?.text()).toBe(seen[0]?.body);
  });

  it("keeps Apple's status and reason", async () => {
    const sender = over(async () => Response.json({ reason: "Unregistered" }, { status: 410 }));
    await expect(sender.send(token, ready)).rejects.toMatchObject({
      statusCode: 410,
      reason: "Unregistered",
    });
  });

  it("a failed request is a network failure that never names the phone", async () => {
    const sender = over(async (input) => {
      throw new Error(`could not reach ${String(input)}`);
    });
    const error = (await sender.send(token, ready).catch((e: unknown) => e)) as Error;
    expect(error).toBeInstanceOf(ApnsSendError);
    expect(error).toMatchObject({ statusCode: null });
    expect(`${error.message} ${String(error.cause)}`).not.toContain(token);
  });
});
