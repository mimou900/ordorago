import { describe, expect, it } from "vitest";
import {
  MAX_REALERTS,
  REALERT_EVERY_MS,
  isPushEndpoint,
  pushMessage,
  pushPayloadSchema,
  subscribeBodySchema,
  webPushSubscriptionSchema,
} from "./push.ts";

// A real-shaped P-256 public point (65 bytes, 0x04 first) and a 16-byte auth secret
const keys = {
  p256dh: Buffer.concat([Buffer.from([4]), Buffer.alloc(64, 7)]).toString("base64url"),
  auth: Buffer.alloc(16, 9).toString("base64url"),
};

describe("push endpoints: only real push services (no requests sent anywhere else)", () => {
  it.each([
    "https://fcm.googleapis.com/fcm/send/abc:APA91b",
    "https://updates.push.services.mozilla.com/wpush/v2/gAAAA",
    "https://web.push.apple.com/QGuQyavXutnMH",
    "https://android.googleapis.com/gcm/send/abc",
  ])("accepts %s", (url) => {
    expect(isPushEndpoint(url)).toBe(true);
  });

  it.each([
    "http://fcm.googleapis.com/fcm/send/abc", // not https
    "https://fcm.googleapis.com:8443/x", // odd port
    "https://evil.example/fcm.googleapis.com",
    "https://fcm.googleapis.com.evil.example/x",
    "https://user:pw@fcm.googleapis.com/x",
    "https://127.0.0.1/x",
    "https://localhost/x",
    "https://metadata.google.internal/computeMetadata",
    "not a url",
    // Spelling variants of one endpoint would hash differently (security review): only
    // the canonical form a browser sends is accepted
    "https://FCM.googleapis.com/fcm/send/abc",
    "https://fcm.googleapis.com:443/fcm/send/abc",
    "https://fcm.googleapis.com/fcm/send/abc#again",
    "https://fcm.googleapis.com/fcm/send/./abc",
    "https://fcm.googleapis.com./fcm/send/abc",
    // A query or percent-encoding would still give one phone several spellings: only the
    // exact path each push service uses is accepted
    "https://fcm.googleapis.com/fcm/send/abc?x=1",
    "https://fcm.googleapis.com/fcm/send/%61bc",
    "https://fcm.googleapis.com/fcm/send/abc/extra",
    "https://fcm.googleapis.com/other/abc",
    "https://updates.push.services.mozilla.com/wpush/v3/gAAAA",
    "https://web.push.apple.com/a/b",
    // Desktop Edge's Windows service is not a customer phone, and needs a query: not accepted
    "https://wns2-par02p.notify.windows.com/w/?token=abc",
  ])("refuses %s", (url) => {
    expect(isPushEndpoint(url)).toBe(false);
  });
});

describe("the subscription a browser sends", () => {
  it("accepts PushSubscription.toJSON()", () => {
    const sub = { endpoint: "https://fcm.googleapis.com/fcm/send/x", expirationTime: null, keys };
    expect(webPushSubscriptionSchema.parse(sub)).toEqual(sub);
    expect(subscribeBodySchema.parse({ subscription: sub, locale: "lt" }).locale).toBe("lt");
  });

  it.each<[unknown, string]>([
    [{ keys }, "no endpoint"],
    [{ endpoint: "https://fcm.googleapis.com/x", keys: { p256dh: "x", auth: "y" } }, "short keys"],
    [{ endpoint: "https://fcm.googleapis.com/x", keys: { ...keys, extra: "1" } }, "extra key"],
    [
      { endpoint: "https://fcm.googleapis.com/x", keys: { ...keys, auth: "a b c".repeat(6) } },
      "not base64url",
    ],
  ])("refuses %j (%s)", (sub) => {
    expect(() => webPushSubscriptionSchema.parse(sub)).toThrow();
  });

  it.each([
    ["a 65-byte key not starting with 0x04", Buffer.alloc(65, 7).toString("base64url")],
    [
      "a key of the wrong length",
      Buffer.concat([Buffer.from([4]), Buffer.alloc(40)]).toString("base64url"),
    ],
  ])("refuses %s (made-up subscriptions)", (_name, p256dh) => {
    const endpoint = "https://fcm.googleapis.com/x";
    expect(() =>
      webPushSubscriptionSchema.parse({ endpoint, keys: { ...keys, p256dh } }),
    ).toThrow();
  });

  it("refuses an auth secret that is not 16 bytes", () => {
    const endpoint = "https://fcm.googleapis.com/x";
    const auth = Buffer.alloc(12).toString("base64url");
    expect(() => webPushSubscriptionSchema.parse({ endpoint, keys: { ...keys, auth } })).toThrow();
  });

  it("refuses an unknown language and unknown fields", () => {
    const subscription = { endpoint: "https://fcm.googleapis.com/x", keys };
    expect(() => subscribeBodySchema.parse({ subscription, locale: "xx" })).toThrow();
    expect(() => subscribeBodySchema.parse({ subscription, locale: "en", token: "t" })).toThrow();
  });
});

describe("the token an App Clip sends (Task 20a)", () => {
  const deviceToken = "a1".repeat(32);

  it("accepts an APNs device token in lowercase hex, with the language", () => {
    expect(subscribeBodySchema.parse({ channel: "appclip", deviceToken, locale: "fr" })).toEqual({
      channel: "appclip",
      deviceToken,
      locale: "fr",
    });
  });

  it("still accepts a browser's subscription with or without channel webpush", () => {
    const subscription = { endpoint: "https://fcm.googleapis.com/fcm/send/x", keys };
    expect(subscribeBodySchema.parse({ subscription, locale: "en" })).toMatchObject({
      locale: "en",
    });
    expect(
      subscribeBodySchema.parse({ channel: "webpush", subscription, locale: "en" }),
    ).toMatchObject({ channel: "webpush" });
  });

  it.each<[string, unknown]>([
    ["too short", "a1".repeat(31)],
    ["too long", "a".repeat(201)],
    ["not hex", "z1".repeat(32)],
    ["uppercase", "A1".repeat(32)],
    ["not a string", 42],
  ])("refuses a token %s", (_name, token) => {
    expect(() =>
      subscribeBodySchema.parse({ channel: "appclip", deviceToken: token, locale: "en" }),
    ).toThrow();
  });

  it("refuses mixing the two shapes and unknown languages", () => {
    const subscription = { endpoint: "https://fcm.googleapis.com/fcm/send/x", keys };
    expect(() =>
      subscribeBodySchema.parse({ channel: "appclip", deviceToken, subscription, locale: "en" }),
    ).toThrow();
    expect(() => subscribeBodySchema.parse({ deviceToken, locale: "en" })).toThrow();
    expect(() =>
      subscribeBodySchema.parse({ channel: "appclip", deviceToken, locale: "xx" }),
    ).toThrow();
  });
});

describe("the order card's push token (Live Activity, Task 20b)", () => {
  const pushToken = "b2".repeat(40);

  it("accepts the card's push token in lowercase hex, with the language", () => {
    expect(subscribeBodySchema.parse({ channel: "liveactivity", pushToken, locale: "lt" })).toEqual(
      { channel: "liveactivity", pushToken, locale: "lt" },
    );
  });

  it.each<[string, unknown]>([
    ["too short", "b2".repeat(31)],
    ["uppercase", "B2".repeat(40)],
    ["not a string", 42],
  ])("refuses a token %s", (_name, token) => {
    expect(() =>
      subscribeBodySchema.parse({ channel: "liveactivity", pushToken: token, locale: "en" }),
    ).toThrow();
  });

  it("refuses a card token under the App Clip's name, and the other way round", () => {
    expect(() =>
      subscribeBodySchema.parse({ channel: "liveactivity", deviceToken: pushToken, locale: "en" }),
    ).toThrow();
    expect(() =>
      subscribeBodySchema.parse({ channel: "appclip", pushToken, locale: "en" }),
    ).toThrow();
  });
});

describe("pushMessage", () => {
  const values = { number: "021", pickupText: "Collect it at the counter", code: "gbd7byn4" };

  it("READY: the number, the pickup text and the I'm coming button", () => {
    expect(pushMessage("en", "ready", values)).toEqual({
      v: 1,
      kind: "ready",
      title: "Your order #021 is ready!",
      body: "Collect it at the counter",
      coming: "I'm coming",
      code: "gbd7byn4",
    });
  });

  it("speaks the customer's pilot language", () => {
    expect(pushMessage("lt", "ready", values).title).toBe("Jūsų užsakymas #021 paruoštas!");
    expect(pushMessage("fr", "reminder", values).coming).toBe("J'arrive");
  });

  it("falls back to English for languages not reviewed yet", () => {
    expect(pushMessage("de", "ready", values).title).toBe("Your order #021 is ready!");
    expect(pushMessage("zz", "ready", values).title).toBe("Your order #021 is ready!");
  });

  it("correction and cancelled carry no I'm coming button", () => {
    expect(pushMessage("en", "correction", values)).toMatchObject({
      title: "Order #021 needs a little more time",
      body: "We'll alert you again when it's ready.",
    });
    expect(pushMessage("en", "correction", values).coming).toBeUndefined();
    expect(pushMessage("en", "cancelled", values)).toMatchObject({ body: "" });
  });

  it("always produces a valid, small payload", () => {
    const long = { ...values, pickupText: "x".repeat(500) };
    const payload = pushMessage("en", "ready", long);
    expect(pushPayloadSchema.parse(payload)).toEqual(payload);
    expect(JSON.stringify(payload).length).toBeLessThan(600);
  });

  it("subscribed: a quiet confirmation that alerts are on, with no I'm coming button", () => {
    expect(pushMessage("en", "subscribed", values)).toEqual({
      v: 1,
      kind: "subscribed",
      title: "Alerts are on for order #021",
      body: "We'll alert you here when it's ready.",
      code: "gbd7byn4",
    });
    expect(pushMessage("lt", "subscribed", values).title).toBe("Pranešimai įjungti užsakymui #021");
    expect(pushMessage("fr", "subscribed", values).title).toBe(
      "Alertes activées pour la commande n°021",
    );
  });

  it("re-alerts every 30 s, at most 10 times (5 minutes)", () => {
    expect(REALERT_EVERY_MS * MAX_REALERTS).toBe(5 * 60_000);
  });
});
