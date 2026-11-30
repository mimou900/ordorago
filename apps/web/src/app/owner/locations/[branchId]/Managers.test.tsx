import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { axe } from "vitest-axe";
import { afterEach, describe, expect, it, vi } from "vitest";
import { renderWithIntl } from "../../../../../test/render";
import { Managers } from "./Managers";

afterEach(() => vi.unstubAllGlobals());

const BRANCH = "b0000000-0000-4000-8000-000000000001";
const team = (canInvite: boolean) => ({
  canInvite,
  managers: [{ userId: "u1", name: "Tomas Petraitis", email: "tomas@kepykla.lt" }],
  invitations: [
    {
      id: "i1",
      email: "greta@kepykla.lt",
      createdAt: new Date(Date.now() - 2 * 86_400_000).toISOString(),
      expiresAt: new Date(Date.now() + 5 * 86_400_000).toISOString(),
    },
  ],
});

function fakeApi(canInvite: boolean, extra: Record<string, () => Response> = {}) {
  const calls: { method: string; path: string; body: unknown }[] = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init: RequestInit = {}) => {
      const path = new URL(url).pathname;
      const method = init.method ?? "GET";
      calls.push({ method, path, body: init.body ? JSON.parse(String(init.body)) : undefined });
      if (method === "GET" && path === `/v1/branches/${BRANCH}/managers`) {
        return Response.json(team(canInvite));
      }
      const answer = extra[`${method} ${path}`];
      return answer ? answer() : Response.json({ code: "not_found" }, { status: 404 });
    }),
  );
  return calls;
}

describe("managers (O4)", () => {
  it("owners see managers, waiting invitations and the invite form, with no accessibility violations", async () => {
    fakeApi(true);
    const { container } = renderWithIntl(<Managers branchId={BRANCH} />);
    expect(await screen.findByText("Tomas Petraitis")).toBeTruthy();
    expect(screen.getByText("greta@kepykla.lt")).toBeTruthy();
    expect(screen.getByText(/Invited 2 days ago · link works 5 more days/)).toBeTruthy();
    expect(screen.getByRole("button", { name: "Remove Tomas Petraitis as manager" })).toBeTruthy();
    expect(
      screen.getByRole("button", { name: "Cancel the invitation to greta@kepykla.lt" }),
    ).toBeTruthy();
    expect(screen.getByLabelText("Invite a manager")).toBeTruthy();
    expect((await axe(container)).violations).toEqual([]);
  });

  it("managers only see the list", async () => {
    fakeApi(false);
    renderWithIntl(<Managers branchId={BRANCH} />);
    expect(await screen.findByText("Tomas Petraitis")).toBeTruthy();
    expect(screen.queryByRole("button", { name: /Remove/ })).toBeNull();
    expect(screen.queryByRole("button", { name: /Cancel/ })).toBeNull();
    expect(screen.queryByLabelText("Invite a manager")).toBeNull();
  });

  it("checks the address, sends the invitation and lists it", async () => {
    const calls = fakeApi(true, {
      [`POST /v1/branches/${BRANCH}/invitations`]: () =>
        Response.json(
          {
            id: "i2",
            email: "ona@kepykla.lt",
            createdAt: new Date().toISOString(),
            expiresAt: new Date(Date.now() + 7 * 86_400_000).toISOString(),
          },
          { status: 201 },
        ),
    });
    renderWithIntl(<Managers branchId={BRANCH} />);
    await screen.findByText("Tomas Petraitis");
    const field = screen.getByLabelText("Invite a manager");
    fireEvent.change(field, { target: { value: "ona@" } });
    fireEvent.click(screen.getByRole("button", { name: "Send invitation" }));
    expect(await screen.findByText(/Enter a full email address/)).toBeTruthy();
    expect(field.getAttribute("aria-invalid")).toBe("true");
    expect(calls.some((c) => c.method === "POST")).toBe(false);
    fireEvent.change(field, { target: { value: " Ona@Kepykla.lt " } });
    fireEvent.click(screen.getByRole("button", { name: "Send invitation" }));
    expect(await screen.findByText("ona@kepykla.lt")).toBeTruthy();
    expect(calls.find((c) => c.method === "POST")?.body).toEqual({ email: "ona@kepykla.lt" });
    expect(screen.getByText("Invitation sent to ona@kepykla.lt.")).toBeTruthy();
    expect((field as HTMLInputElement).value).toBe("");
  });

  it("says in words when the person already manages the location", async () => {
    fakeApi(true, {
      [`POST /v1/branches/${BRANCH}/invitations`]: () =>
        Response.json({ code: "already_member", message: "" }, { status: 409 }),
    });
    renderWithIntl(<Managers branchId={BRANCH} />);
    await screen.findByText("Tomas Petraitis");
    fireEvent.change(screen.getByLabelText("Invite a manager"), {
      target: { value: "tomas@kepykla.lt" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Send invitation" }));
    expect(await screen.findByText("This person already manages this location.")).toBeTruthy();
  });

  it("cancel and remove need no dialog and say what happened", async () => {
    fakeApi(true, {
      "POST /v1/invitations/i1/cancel": () => new Response(null, { status: 204 }),
      [`POST /v1/branches/${BRANCH}/managers/u1/remove`]: () => new Response(null, { status: 204 }),
    });
    renderWithIntl(<Managers branchId={BRANCH} />);
    const invited = (await screen.findByText("greta@kepykla.lt")).closest("li") as HTMLElement;
    fireEvent.click(within(invited).getByRole("button", { name: /Cancel the invitation/ }));
    await waitFor(() =>
      expect(
        within(invited).getByText("The invitation to greta@kepykla.lt is cancelled."),
      ).toBeTruthy(),
    );
    const manager = screen.getByText("Tomas Petraitis").closest("li") as HTMLElement;
    fireEvent.click(within(manager).getByRole("button", { name: /Remove/ }));
    await waitFor(() =>
      expect(
        within(manager).getByText("Tomas Petraitis is no longer a manager here."),
      ).toBeTruthy(),
    );
  });
});
