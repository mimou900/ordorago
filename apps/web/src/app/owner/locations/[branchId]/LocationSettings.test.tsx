import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { axe } from "vitest-axe";
import { afterEach, describe, expect, it, vi } from "vitest";
import { renderWithIntl } from "../../../../../test/render";
import { draw } from "@/owner/look";
import { LocationSettings } from "./LocationSettings";

afterEach(() => vi.unstubAllGlobals());

const BRANCH = {
  id: "b0000000-0000-4000-8000-000000000001",
  orgId: "o1",
  name: "Vilnius Old Town",
  standPrintedAt: null,
  liveAt: null,
  slug: "vilnius",
  timezone: "Europe/Vilnius",
  pickupText: "At the counter",
  defaultLocale: "lt",
  settings: {
    numberFormat: { kind: "range" as const, min: 1, max: 999 },
    languages: ["lt", "en"],
    autoCloseHours: 4,
  },
};

/** The API by method and path; records what was sent. */
function fakeApi(answers: Record<string, () => Response>) {
  const calls: { method: string; path: string; body: unknown }[] = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init: RequestInit = {}) => {
      const path = new URL(url).pathname;
      const method = init.method ?? "GET";
      calls.push({ method, path, body: init.body ? JSON.parse(String(init.body)) : undefined });
      const answer = answers[`${method} ${path}`];
      return answer ? answer() : Response.json({ code: "not_found" }, { status: 404 });
    }),
  );
  return calls;
}

const base = (extra: Record<string, () => Response> = {}) =>
  fakeApi({
    [`GET /v1/branches/${BRANCH.id}/devices`]: () =>
      Response.json([
        {
          id: "d1",
          name: "Front counter",
          mode: "queue",
          lastSeenAt: new Date(Date.now() - 120_000).toISOString(),
        },
        { id: "d2", name: "Window TV", mode: "counter", lastSeenAt: null },
      ]),
    [`GET /v1/branches/${BRANCH.id}/staff-pins`]: () => Response.json([{ id: "p1" }, { id: "p2" }]),
    [`GET /v1/branches/${BRANCH.id}/managers`]: () =>
      Response.json({ canInvite: true, managers: [], invitations: [] }),
    ...extra,
  });

const render = (allowed = true, settings: object = {}) =>
  renderWithIntl(
    <LocationSettings
      look={draw(null)}
      branch={{ ...BRANCH, settings: { ...BRANCH.settings, ...settings } }}
      allowed={allowed}
      locales={["lt", "fr", "en"]}
    />,
  );

describe("location settings (O1, O2)", () => {
  it("offers the restaurant's look only where it can be changed", () => {
    base();
    const { unmount } = render();
    expect(screen.queryByRole("link", { name: "Change the look" })).toBeNull();
    unmount();
    renderWithIntl(
      <LocationSettings look={draw(null)} branch={BRANCH} allowed locales={["en"]} lookOf="o1" />,
    );
    expect(screen.getByRole("link", { name: "Change the look" }).getAttribute("href")).toBe(
      "/owner/look?restaurant=o1",
    );
  });

  it("has no accessibility violations", async () => {
    base();
    const { container } = render();
    await screen.findByText("Staff screen · used 2 minutes ago");
    expect((await axe(container)).violations).toEqual([]);
  });

  it("shows the five sections, the tablets and the links", async () => {
    base();
    render();
    expect(screen.getByRole("heading", { name: "Vilnius Old Town", level: 1 })).toBeTruthy();
    for (const name of [
      "Details",
      "Customer languages",
      "Order numbers",
      "Closing",
      "Reviews and social",
    ]) {
      expect(screen.getByRole("heading", { name, level: 2 })).toBeTruthy();
    }
    expect(await screen.findByText("Staff screen · used 2 minutes ago")).toBeTruthy();
    expect(screen.getByText("Counter screen · not used yet")).toBeTruthy();
    expect(await screen.findByText("2 people")).toBeTruthy();
    expect(screen.getByRole("link", { name: /Team/ }).getAttribute("href")).toBe(
      `/owner/pins/${BRANCH.id}`,
    );
    expect(screen.getByRole("link", { name: "My QR code" }).getAttribute("href")).toBe(
      `/owner/locations/${BRANCH.id}/stand`,
    );
    // The card says its number without being opened
    const numbers = screen.getByRole("heading", { name: "Order numbers" }).closest("summary");
    expect(within(numbers as HTMLElement).getByText("034")).toBeTruthy();
  });

  it("saves every section in one request, then says Saved", async () => {
    const calls = base({ [`PATCH /v1/branches/${BRANCH.id}`]: () => Response.json(BRANCH) });
    render();
    fireEvent.change(screen.getByLabelText("Location name"), { target: { value: " Old Town " } });
    // Make English the main language, add French
    fireEvent.click(screen.getByRole("button", { name: "Make English the main language" }));
    fireEvent.change(screen.getByRole("combobox", { name: "Add a language" }), {
      target: { value: "fr" },
    });
    // A letter, then 3 digits
    fireEvent.click(screen.getByRole("radio", { name: /A letter, then digits/ }));
    fireEvent.change(screen.getByLabelText("Letter"), { target: { value: "k" } });
    expect(screen.getByText("K034")).toBeTruthy();
    fireEvent.change(screen.getByLabelText("Close open orders after"), { target: { value: "6" } });
    fireEvent.click(screen.getByRole("button", { name: "Save changes" }));
    expect(await screen.findByText("Saved")).toBeTruthy();
    expect(calls.find((c) => c.method === "PATCH")?.body).toEqual({
      name: "Old Town",
      pickupText: "At the counter",
      defaultLocale: "en",
      settings: {
        languages: ["lt", "en", "fr"],
        numberFormat: { kind: "prefix", prefix: "K", digits: 3 },
        autoCloseHours: 6,
      },
      links: { review: null, instagram: null, facebook: null, tiktok: null, website: null },
    });
  });

  it("the owner chooses how order QR codes get their number; staff typing is recommended", async () => {
    const calls = base({ [`PATCH /v1/branches/${BRANCH.id}`]: () => Response.json(BRANCH) });
    renderWithIntl(
      <LocationSettings
        look={draw(null)}
        branch={{ ...BRANCH, settings: { ...BRANCH.settings, orderQr: "staff" } }}
        allowed
        locales={["lt", "fr", "en"]}
      />,
    );
    expect(screen.getByRole("heading", { name: "New order QR codes", level: 2 })).toBeTruthy();
    const staff = screen.getByRole("radio", { name: /Staff type the number.*Recommended/ });
    expect((staff as HTMLInputElement).checked).toBe(true);
    fireEvent.click(screen.getByRole("radio", { name: /ORDORAGO gives the number/ }));
    // A question of its own: the order-number choice above is untouched
    expect((screen.getByRole("radio", { name: /Numbers only/ }) as HTMLInputElement).checked).toBe(
      true,
    );
    fireEvent.click(screen.getByRole("button", { name: "Save changes" }));
    expect(await screen.findByText("Saved")).toBeTruthy();
    expect(calls.find((c) => c.method === "PATCH")?.body).toMatchObject({
      settings: { orderQr: "auto" },
    });
  });

  it("starts with scan first, and the owner can change it and change it back (decision 94)", async () => {
    const calls = base({ [`PATCH /v1/branches/${BRANCH.id}`]: () => Response.json(BRANCH) });
    render(true, { counter: "first", guard: "added", orderQr: "auto" });
    const first = screen.getByRole("radio", { name: /They scan first.*Recommended/ });
    expect((first as HTMLInputElement).checked).toBe(true);
    fireEvent.click(screen.getByRole("radio", { name: /You take the order first/ }));
    fireEvent.click(screen.getByRole("button", { name: "Save changes" }));
    expect(await screen.findByText("Saved")).toBeTruthy();
    fireEvent.click(screen.getByRole("radio", { name: /They scan first/ }));
    // "Saved" takes its place for 3 seconds
    fireEvent.click(
      await screen.findByRole("button", { name: "Save changes" }, { timeout: 5_000 }),
    );
    await waitFor(() =>
      expect(
        calls
          .filter((c) => c.method === "PATCH")
          .map((c) => (c.body as { settings: { counter: string } }).settings.counter),
      ).toEqual(["one", "first"]),
    );
    // It waits those 3 seconds: the usual limit of 5 is too close on a slow machine
  }, 20_000);

  it("a location from before keeps its older way as the other choice", () => {
    base();
    render(true, { counter: "tickets", guard: "added", orderQr: "auto" });
    const old = screen.getByRole("radio", { name: /What you use now.*numbered ticket/ });
    expect((old as HTMLInputElement).checked).toBe(true);
    expect(screen.queryByRole("radio", { name: /You take the order first/ })).toBeNull();
  });

  it("saves the review and social links tidied, and empties remove them", async () => {
    const calls = base({ [`PATCH /v1/branches/${BRANCH.id}`]: () => Response.json(BRANCH) });
    renderWithIntl(
      <LocationSettings
        look={draw(null)}
        branch={{ ...BRANCH, links: { tiktok: "https://www.tiktok.com/@old" } }}
        allowed
        locales={["lt", "fr", "en"]}
      />,
    );
    expect((screen.getByLabelText("TikTok") as HTMLInputElement).value).toBe(
      "https://www.tiktok.com/@old",
    );
    fireEvent.change(screen.getByLabelText("Google Maps review link"), {
      target: { value: " https://g.page/r/CU1abc/review " },
    });
    fireEvent.change(screen.getByLabelText("Instagram"), {
      target: { value: "instagram.com/oldtown" },
    });
    fireEvent.change(screen.getByLabelText("TikTok"), { target: { value: "" } });
    fireEvent.click(screen.getByRole("button", { name: "Save changes" }));
    expect(await screen.findByText("Saved")).toBeTruthy();
    expect((calls.find((c) => c.method === "PATCH")?.body as { links: unknown }).links).toEqual({
      review: "https://g.page/r/CU1abc/review",
      instagram: "https://instagram.com/oldtown",
      facebook: null,
      tiktok: null,
      website: null,
    });
    expect((screen.getByLabelText("Instagram") as HTMLInputElement).value).toBe(
      "https://instagram.com/oldtown",
    );
  });

  it("shows customers' ratings of the last 30 days as an average and a count", () => {
    base();
    renderWithIntl(
      <LocationSettings
        look={draw(null)}
        branch={{ ...BRANCH, ratings: { days: 30, count: 12, average: 4.3 } }}
        allowed
        locales={["lt", "fr", "en"]}
      />,
    );
    expect(screen.getByText("4.3 out of 5, from 12 ratings in the last 30 days")).toBeTruthy();
  });

  it("says when there are no ratings yet", () => {
    base();
    renderWithIntl(
      <LocationSettings
        look={draw(null)}
        branch={{ ...BRANCH, ratings: { days: 30, count: 0, average: null } }}
        allowed
        locales={["lt", "fr", "en"]}
      />,
    );
    expect(screen.getByText("No ratings in the last 30 days.")).toBeTruthy();
  });

  it("offers Save only once something changed, and not again after saving", async () => {
    base({ [`PATCH /v1/branches/${BRANCH.id}`]: () => Response.json(BRANCH) });
    render();
    const save = () => screen.queryByRole("button", { name: "Save changes" });
    expect(save()).toBeNull();
    fireEvent.change(screen.getByLabelText("Instagram"), {
      target: { value: "instagram.com/oldtown" },
    });
    fireEvent.click(save() as HTMLElement);
    await screen.findByText("Saved");
    await waitFor(() => expect(screen.queryByText("Saved")).toBeNull(), { timeout: 4_000 });
    expect(save()).toBeNull();
  });

  it("opens the card a mistake is in, so nobody has to look for it", async () => {
    base();
    render();
    const pickup = screen.getByLabelText("Where customers collect");
    expect(pickup.closest("details")?.open).toBe(false);
    fireEvent.change(pickup, { target: { value: "" } });
    fireEvent.click(screen.getByRole("button", { name: "Save changes" }));
    expect(await screen.findByText("Say where customers collect.")).toBeTruthy();
    expect(pickup.closest("details")?.open).toBe(true);
    expect(document.activeElement).toBe(pickup);
  });

  it("says under each link what is wrong, focuses the first one and saves nothing", async () => {
    const calls = base();
    render();
    fireEvent.change(screen.getByLabelText("Facebook"), {
      target: { value: "https://example.com/oldtown" },
    });
    fireEvent.change(screen.getByLabelText("Website"), { target: { value: "http://oldtown.lt" } });
    fireEvent.click(screen.getByRole("button", { name: "Save changes" }));
    const facebook = screen.getByLabelText("Facebook");
    expect(await screen.findByText("Use a facebook.com address.")).toBeTruthy();
    expect(screen.getByText("Use an address that starts with https://.")).toBeTruthy();
    expect(facebook.getAttribute("aria-invalid")).toBe("true");
    expect(document.activeElement).toBe(facebook);
    expect(calls.some((c) => c.method === "PATCH")).toBe(false);
  });

  it("checks the fields before saving and says what is wrong in words", async () => {
    const calls = base();
    render();
    fireEvent.change(screen.getByLabelText("From"), { target: { value: "1000" } });
    fireEvent.click(screen.getByRole("button", { name: "Save changes" }));
    expect(await screen.findByText(/From must be a whole number no bigger than To/)).toBeTruthy();
    expect(screen.getByLabelText("From").getAttribute("aria-invalid")).toBe("true");
    fireEvent.change(screen.getByLabelText("From"), { target: { value: "1" } });
    fireEvent.change(screen.getByLabelText("Close open orders after"), { target: { value: "30" } });
    fireEvent.click(screen.getByRole("button", { name: "Save changes" }));
    expect(await screen.findByText("Choose between 1 and 24 hours.")).toBeTruthy();
    expect(calls.some((c) => c.method === "PATCH")).toBe(false);
  });

  it("the main language can't be removed; others can", () => {
    base();
    render();
    expect(screen.queryByRole("button", { name: "Remove Lietuvių" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Remove English" }));
    expect(screen.queryByRole("button", { name: "Remove English" })).toBeNull();
    // It can be added again
    const add = screen.getByRole("combobox", { name: "Add a language" });
    expect(within(add).getByRole("option", { name: "English" })).toBeTruthy();
  });

  it("signs a tablet out without a dialog and says so in words", async () => {
    const calls = base({ "POST /v1/devices/d1/revoke": () => new Response(null, { status: 204 }) });
    render();
    const row = (await screen.findByText("Front counter")).closest("li") as HTMLElement;
    fireEvent.click(within(row).getByRole("button", { name: "Sign out Front counter" }));
    await waitFor(() => expect(within(row).getByText(/Front counter is signed out/)).toBeTruthy());
    expect(calls.some((c) => c.path === "/v1/devices/d1/revoke")).toBe(true);
  });

  it("staff members are told who can change settings, and see no form", () => {
    base();
    render(false);
    expect(screen.getByRole("alert").textContent).toMatch(
      "Only an owner or the location's manager",
    );
    expect(screen.queryByRole("button", { name: "Save changes" })).toBeNull();
  });
});

describe("real customers only (decision 72)", () => {
  const PATCH = `PATCH /v1/branches/${BRANCH.id}`;
  /** The owner's phone, which knows where it is this precisely. */
  const phone = (accuracy: number | null) =>
    vi.stubGlobal("navigator", {
      ...navigator,
      geolocation: {
        getCurrentPosition: (ok: PositionCallback, no: PositionErrorCallback) =>
          accuracy === null
            ? no({ code: 1 } as GeolocationPositionError)
            : ok({
                coords: { latitude: 54.68916, longitude: 25.2798, accuracy },
              } as GeolocationPosition),
      },
    });
  const sent = async (calls: { method: string; body: unknown }[]) => {
    fireEvent.click(screen.getByRole("button", { name: "Save changes" }));
    await screen.findByText("Saved");
    return (calls.find((c) => c.method === "PATCH")?.body as { settings: object }).settings;
  };

  it("is not shown while the server can't do it", () => {
    base();
    render();
    expect(screen.queryByText("Real customers only")).toBeNull();
  });

  it("turns on both, with the place of the phone at the counter", async () => {
    const calls = base({ [PATCH]: () => Response.json({}) });
    phone(20);
    const { container } = render(true, { counter: "one", guard: "open", place: null });
    fireEvent.click(screen.getByRole("checkbox", { name: /Only orders you added/ }));
    fireEvent.click(screen.getByRole("checkbox", { name: /Only inside my restaurant/ }));
    expect(screen.getByText("Your counter is set.")).toBeTruthy();
    expect((await axe(container)).violations).toEqual([]);
    expect(await sent(calls)).toMatchObject({
      guard: "added",
      place: { lat: 54.68916, lng: 25.2798 },
    });
  });

  it("turns off again", async () => {
    const calls = base({ [PATCH]: () => Response.json({}) });
    render(true, { counter: "one", guard: "added", place: { lat: 1, lng: 2 } });
    fireEvent.click(screen.getByRole("checkbox", { name: /Only inside my restaurant/ }));
    expect(await sent(calls)).toMatchObject({ guard: "added", place: null });
  });

  it.each([
    ["an unsure computer", 5_000, "We’re not sure where you are."],
    ["a phone that said no", null, "We couldn’t see where you are."],
  ])("%s sets nothing: customers would be kept out", (_name, accuracy, words) => {
    base();
    phone(accuracy);
    render(true, { counter: "one", guard: "open", place: null });
    const inside = screen.getByRole("checkbox", { name: /Only inside my restaurant/ });
    fireEvent.click(inside);
    expect((inside as HTMLInputElement).checked).toBe(false);
    expect(screen.getByText(new RegExp(`^${words}`))).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Save changes" })).toBeNull();
  });

  it("numbered tickets: customers open their own order, so only the place is asked", () => {
    base();
    render(true, { counter: "tickets", guard: "added", place: null });
    expect(screen.queryByRole("checkbox", { name: /Only orders you added/ })).toBeNull();
  });
});
