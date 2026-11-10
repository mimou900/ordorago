// The iPhone lab (decision 35) loads and runs in every engine without a script error.
import { expect, test } from "@playwright/test";

test("every lab button runs without an error", async ({ page }) => {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto("/lab/iphone.html");
  await page.getByRole("button", { name: "Beep now" }).click();
  // "3: beeps …", or "3: no Web Audio …" in a browser without it; never a script error
  await expect(page.locator("#log")).toContainText(/3: (beeps|no Web Audio)/);
  await page.getByRole("button", { name: "Haptic taps now" }).click();
  await expect(page.locator("#log")).toContainText("2: 6 taps sent");
  await page.getByRole("button", { name: "Keep screen on" }).click();
  await expect(page.locator("#log")).toContainText("4: ");
  await page.getByRole("button", { name: "Start counting" }).click();
  await expect(page.locator("#log")).toContainText("5: counting");
  // 6 · the five alarm candidates
  for (const name of ["A", "B", "C", "D", "E"]) {
    await page.getByRole("button", { name: new RegExp(`^${name} ·`) }).click();
    await expect(page.locator("#log")).toContainText(`6: played ${name}`);
  }
  await page.getByRole("button", { name: /^Loop the last one/ }).click();
  await expect(page.locator("#log")).toContainText("6: looping E");
  // 7 · vibration: the log reports what the browser answered (iPhone: not supported)
  await page.getByRole("button", { name: "Vibrate now" }).click();
  await expect(page.locator("#log")).toContainText(
    /7: (vibrate inside a tap: accepted=|vibration not supported)/,
  );
  expect(errors).toEqual([]);
});

test("the pager stream's playlist answers with a live playlist", async ({ page }) => {
  const now = Date.now();
  const res = await page.request.get(`/lab/pager.m3u8?start=${now - 10_000}&ringAt=${now - 5_000}`);
  expect(res.status()).toBe(200);
  expect(await res.text()).toContain("/lab/beep.m2t");
});
