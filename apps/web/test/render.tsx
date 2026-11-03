import { render } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import type { ReactElement } from "react";
import { vi } from "vitest";
import en from "../messages/en.json";

export const push = vi.fn();
export const replace = vi.fn();
export const refresh = vi.fn();

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push, replace, refresh }),
}));
vi.mock("@/i18n/actions", () => ({ setLocale: vi.fn(async () => undefined) }));

export function renderWithIntl(ui: ReactElement, locale = "en") {
  return render(
    <NextIntlClientProvider locale={locale} messages={en}>
      {ui}
    </NextIntlClientProvider>,
  );
}

/** Replaces fetch with a queue of API answers; returns the mock to inspect calls. */
export function mockApi(...answers: { status: number; body?: unknown }[]) {
  const fetchMock = vi.fn(async () => {
    const next = answers.shift() ?? { status: 200, body: {} };
    return new Response(next.body === undefined ? null : JSON.stringify(next.body), {
      status: next.status,
      headers: { "content-type": "application/json" },
    });
  });
  vi.stubGlobal("fetch", fetchMock);
  return fetchMock;
}

export const bodyOf = (call: unknown[]) => JSON.parse(String((call[1] as RequestInit).body));
