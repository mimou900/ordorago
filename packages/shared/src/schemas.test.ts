import { describe, expect, it } from "vitest";
import {
  branchCreateSchema,
  branchSettingsSchema,
  branchSettingsUpdateSchema,
  branchUpdateSchema,
  numberFormatSchema,
  organizationCreateSchema,
} from "./schemas.ts";

const validBranch = {
  name: "Vilnius Old Town",
  slug: "vilnius-old-town",
  timezone: "Europe/Vilnius",
  defaultLocale: "lt",
  pickupText: "Atsiimkite prie prekystalio",
  settings: { languages: ["lt", "en", "ru"] },
};

describe("numberFormatSchema", () => {
  it("accepts a range and a prefix format", () => {
    expect(numberFormatSchema.parse({ kind: "range", min: 1, max: 999 })).toEqual({
      kind: "range",
      min: 1,
      max: 999,
    });
    expect(numberFormatSchema.parse({ kind: "prefix", prefix: " k7 ", digits: 3 })).toEqual({
      kind: "prefix",
      prefix: "K7",
      digits: 3,
    });
  });

  it.each([
    [{ kind: "range", min: 50, max: 10 }],
    [{ kind: "range", min: -1, max: 10 }],
    [{ kind: "range", min: 1, max: 1.5 }],
    [{ kind: "prefix", prefix: "7A", digits: 3 }],
    [{ kind: "prefix", prefix: "ABCD", digits: 3 }],
    [{ kind: "prefix", prefix: "A", digits: 0 }],
    [{ kind: "letters" }],
  ])("rejects %j", (format) => {
    expect(numberFormatSchema.safeParse(format).success).toBe(false);
  });
});

describe("branchSettingsSchema", () => {
  it("fills in the defaults from the Blueprint", () => {
    expect(branchSettingsSchema.parse({})).toEqual({
      reminderDelaySeconds: 120,
      maxReminders: 2,
      autoCloseHours: 4,
      numberFormat: { kind: "range", min: 1, max: 999 },
      languages: ["en"],
      orderQr: "staff",
      counter: "one",
      guard: "open",
      place: null,
    });
  });

  it("knows two ways for a number to reach the order QR screen", () => {
    expect(branchSettingsSchema.parse({ orderQr: "auto" }).orderQr).toBe("auto");
    expect(branchSettingsSchema.safeParse({ orderQr: "pos" }).success).toBe(false);
    // An update that doesn't name it leaves the stored choice alone
    expect(branchSettingsUpdateSchema.parse({ languages: ["lt"] })).toEqual({ languages: ["lt"] });
  });

  it("rejects duplicate languages and languages outside the launch set", () => {
    expect(branchSettingsSchema.safeParse({ languages: ["lt", "lt"] }).success).toBe(false);
    expect(branchSettingsSchema.safeParse({ languages: ["nl"] }).success).toBe(false);
    expect(branchSettingsSchema.safeParse({ languages: [] }).success).toBe(false);
  });

  it("keeps reminders within sane limits", () => {
    expect(branchSettingsSchema.safeParse({ maxReminders: 10 }).success).toBe(false);
    expect(branchSettingsSchema.safeParse({ reminderDelaySeconds: 5 }).success).toBe(false);
  });
});

describe("organizationCreateSchema", () => {
  const details = {
    address: "Pilies g. 12, Vilnius",
    websiteUrl: "https://maps.app.goo.gl/abc123",
    phone: "+370 612 34567",
  };

  it("trims the name and upper-cases the country", () => {
    expect(
      organizationCreateSchema.parse({ ...details, name: "  Kepykla  ", country: "lt" }),
    ).toEqual({ ...details, name: "Kepykla", country: "LT", companyNumber: undefined });
  });

  it("rejects an empty name and a bad country code", () => {
    expect(
      organizationCreateSchema.safeParse({ ...details, name: " ", country: "LT" }).success,
    ).toBe(false);
    expect(
      organizationCreateSchema.safeParse({ ...details, name: "A", country: "LTU" }).success,
    ).toBe(false);
  });

  it("needs the address, a link and a phone; the company number is optional", () => {
    const base = { name: "Kepykla", country: "LT" };
    for (const missing of ["address", "websiteUrl", "phone"] as const) {
      const body = Object.fromEntries(
        Object.entries({ ...base, ...details }).filter(([key]) => key !== missing),
      );
      expect(organizationCreateSchema.safeParse(body).success).toBe(false);
    }
    expect(
      organizationCreateSchema.parse({ ...base, ...details, companyNumber: " LT100001234567 " })
        .companyNumber,
    ).toBe("LT100001234567");
    expect(
      organizationCreateSchema.parse({ ...base, ...details, companyNumber: "  " }).companyNumber,
    ).toBeUndefined();
  });

  it("refuses line breaks and control characters in typed text", () => {
    for (const field of ["name", "address", "companyNumber"]) {
      expect(
        organizationCreateSchema.safeParse({
          name: "K",
          country: "LT",
          ...details,
          [field]: "Kepykla\u001b[2J fake",
        }).success,
      ).toBe(false);
    }
    expect(
      organizationCreateSchema.safeParse({ name: "K\nBcc: x", country: "LT", ...details }).success,
    ).toBe(false);
  });

  it("trims the link before checking it", () => {
    expect(
      organizationCreateSchema.parse({
        name: "K",
        country: "LT",
        ...details,
        websiteUrl: "  https://kepykla.lt  ",
      }).websiteUrl,
    ).toBe("https://kepykla.lt");
  });

  it.each(["http://kepykla.lt", "javascript:alert(1)", "kepykla.lt", "https://localhost"])(
    "refuses %s as the link",
    (websiteUrl) => {
      expect(
        organizationCreateSchema.safeParse({ name: "K", country: "LT", ...details, websiteUrl })
          .success,
      ).toBe(false);
    },
  );

  it.each([
    ["+370 612 34567", true],
    ["(01) 42 68 53 00", true],
    ["06.12.34.56.78", true],
    ["12345", false],
    ["call me", false],
  ])("phone %s → %s", (phone, ok) => {
    expect(
      organizationCreateSchema.safeParse({ name: "K", country: "LT", ...details, phone }).success,
    ).toBe(ok);
  });
});

describe("branchCreateSchema", () => {
  it("accepts a complete branch and applies settings defaults", () => {
    const branch = branchCreateSchema.parse(validBranch);
    expect(branch.settings.maxReminders).toBe(2);
    expect(branch.settings.languages).toEqual(["lt", "en", "ru"]);
  });

  it("applies every settings default when settings are omitted", () => {
    const { settings: _settings, ...rest } = validBranch;
    const branch = branchCreateSchema.parse({ ...rest, defaultLocale: "en" });
    expect(branch.settings.languages).toEqual(["en"]);
  });

  it("requires the default language to be one the branch offers", () => {
    const result = branchCreateSchema.safeParse({ ...validBranch, defaultLocale: "fr" });
    expect(result.success).toBe(false);
  });

  it.each([
    ["slug with capitals", { slug: "Vilnius" }],
    ["slug with a double dash", { slug: "vilnius--old" }],
    ["slug too short", { slug: "ab" }],
    ["unknown time zone", { timezone: "Europe/Atlantis" }],
    ["time zone given as an offset", { timezone: "+02:00" }],
    ["empty pickup text", { pickupText: "   " }],
  ])("rejects a %s", (_case, change) => {
    expect(branchCreateSchema.safeParse({ ...validBranch, ...change }).success).toBe(false);
  });
});

describe("branchUpdateSchema", () => {
  it("accepts a partial update and still validates what is sent", () => {
    expect(branchUpdateSchema.parse({ pickupText: "Collect at the bar" })).toEqual({
      pickupText: "Collect at the bar",
    });
    expect(branchUpdateSchema.safeParse({ slug: "Bad Slug" }).success).toBe(false);
  });

  it("never fills in default settings, so a partial update cannot reset stored ones", () => {
    expect(branchUpdateSchema.parse({ settings: { maxReminders: 1 } })).toEqual({
      settings: { maxReminders: 1 },
    });
  });

  it("still validates settings that are sent", () => {
    expect(branchUpdateSchema.safeParse({ settings: { maxReminders: 9 } }).success).toBe(false);
  });
});
