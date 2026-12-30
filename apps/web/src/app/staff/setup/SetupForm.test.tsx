import { fireEvent, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { mockApi, renderWithIntl } from "../../../../test/render";
import { draw } from "@/owner/look";
import { SetupForm } from "./SetupForm";

const assign = vi.fn();
afterEach(() => {
  vi.unstubAllGlobals();
  localStorage.clear();
  assign.mockClear();
});
const render = ({
  orderQr,
  ...props
}: { orderQr?: boolean; own?: boolean; thenOwner?: boolean } = {}) => {
  vi.stubGlobal("location", { assign });
  return renderWithIntl(
    <SetupForm
      email="owner@example.com"
      allowed
      locations={[{ id: "b1", name: "Užupis", look: draw(null), orderQr: orderQr ?? true }]}
      noLook={draw(null)}
      locales={["en"]}
      {...props}
    />,
  );
};
const made = { status: 201, body: { id: "d1", key: "k".repeat(43) } };
const start = () => fireEvent.click(document.querySelector("button[type=submit]") as Element);
const paths = (mock: ReturnType<typeof mockApi>) =>
  mock.mock.calls.map((call) => new URL(String((call as unknown[])[0])).pathname);

describe("setting up a tablet by signing in on it", () => {
  it("signs the owner out before the counter opens", async () => {
    const calls = mockApi(made, { status: 200, body: {} });
    render();
    start();
    await waitFor(() => expect(assign).toHaveBeenCalledWith("/staff"));
    expect(paths(calls)).toEqual(["/v1/devices", "/v1/auth/sign-out"]);
  });

  it("does not open while the owner is still signed in, and adds no second tablet", async () => {
    const calls = mockApi(made, { status: 500, body: {} }, { status: 200, body: {} });
    render();
    start();
    expect((await screen.findByRole("alert")).textContent).toContain("still signed in");
    expect(assign).not.toHaveBeenCalled();
    start();
    await waitFor(() => expect(assign).toHaveBeenCalledWith("/staff"));
    expect(paths(calls)).toEqual(["/v1/devices", "/v1/auth/sign-out", "/v1/auth/sign-out"]);
  });

  it("keeps owners signed in on their own device", async () => {
    const calls = mockApi(made);
    render();
    fireEvent.click(screen.getByRole("radio", { name: /Only mine/ }));
    start();
    await waitFor(() => expect(assign).toHaveBeenCalledWith("/staff"));
    expect(paths(calls)).toEqual(["/v1/devices"]);
  });

  it("brings an owner who is setting up back to the next step", async () => {
    const calls = mockApi(made);
    render({ own: true, thenOwner: true });
    // It may be the shared tablet: nothing is assumed, and nobody stays signed in by accident
    start();
    expect((await screen.findByRole("alert")).textContent).toContain("whose device");
    expect(paths(calls)).toEqual([]);
    fireEvent.click(screen.getByRole("radio", { name: /Only mine/ }));
    start();
    await waitFor(() => expect(assign).toHaveBeenCalledWith("/owner"));
    expect(paths(calls)).toEqual(["/v1/devices"]);
  });

  it("offers the order QR screen only where this location can use it", () => {
    render({ orderQr: false });
    expect(document.querySelectorAll("input[name=setup-use]")).toHaveLength(2);
  });
});
