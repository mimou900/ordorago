// The box someone types in stays in sight while the phone's keyboard is up. Browsers mostly do
// this themselves, but not under a bar pinned to the bottom, at the end of a page with no room
// left to scroll, or for a box focused before the keyboard came. Used by every page: the
// customer page inlines it (scripts/build-customer-client.mjs), the others through
// components/TypingInSight.tsx.

/** Less than this is the browser's own bars moving, not a keyboard. */
const KEYBOARD_MIN_PX = 120;
/** The keyboard slides in; the box moves once, after it. */
const KEYBOARD_SETTLE_MS = 120;
/** Air kept around the box, enough for a pinned button under it or its label above it. */
const ABOVE_PX = 72;
const BELOW_PX = 96;

const NOT_TYPED = /^(button|checkbox|color|file|hidden|image|radio|range|reset|submit)$/;

function typedIn(element: Element | null): element is HTMLElement {
  if (!element) return false;
  if (element.tagName === "INPUT") return !NOT_TYPED.test((element as HTMLInputElement).type);
  return element.tagName === "TEXTAREA" || (element as HTMLElement).isContentEditable === true;
}

/** Starts watching; returns the way to stop. */
export function keepTypingInSight(win: Window): () => void {
  const view = win.visualViewport;
  const doc = win.document;
  const page = doc.documentElement;
  if (!view) return () => undefined;
  let timer: number | null = null;
  /** The window's height without a keyboard, for phones that shrink the whole page instead. */
  let tallest = win.innerHeight;
  let width = win.innerWidth;

  function settle() {
    timer = null;
    if (!view) return;
    if (win.innerWidth !== width) {
      width = win.innerWidth;
      tallest = win.innerHeight;
    }
    tallest = Math.max(tallest, win.innerHeight);
    const field = doc.activeElement;
    // Zoomed in with two fingers: the person decides what they look at
    const typing = typedIn(field) && view.scale < 1.1;
    const covered = typing ? Math.max(0, Math.round(win.innerHeight - view.height)) : 0;
    const keyboard = covered >= KEYBOARD_MIN_PX;
    // Room to scroll the last box of a page above the keyboard
    if (keyboard) page.style.setProperty("--keyboard", `${covered}px`);
    else page.style.removeProperty("--keyboard");
    if (!typing || (!keyboard && tallest - win.innerHeight < KEYBOARD_MIN_PX)) return;

    const box = field.getBoundingClientRect();
    const top = view.offsetTop;
    const bottom = top + view.height;
    if (box.top >= top + ABOVE_PX && box.bottom <= bottom - BELOW_PX) return;
    // A third of the way down what is still visible: its label above, the button below
    let by = box.top - (top + Math.max(ABOVE_PX, (view.height - box.height) / 3));
    // Whatever scrolls around the box (a list, a sheet) goes first, the page last
    for (let e = field.parentElement; e && e !== doc.body && e !== page; e = e.parentElement) {
      if (e.scrollHeight <= e.clientHeight) continue;
      if (!/auto|scroll/.test(win.getComputedStyle(e).overflowY)) continue;
      const before = e.scrollTop;
      e.scrollTop += by;
      by -= e.scrollTop - before;
    }
    if (Math.abs(by) > 1) win.scrollBy({ top: by, behavior: "instant" });
  }

  function soon() {
    if (timer !== null) win.clearTimeout(timer);
    timer = win.setTimeout(settle, KEYBOARD_SETTLE_MS);
  }

  view.addEventListener("resize", soon);
  doc.addEventListener("focusin", soon);
  doc.addEventListener("focusout", soon);
  return () => {
    if (timer !== null) win.clearTimeout(timer);
    page.style.removeProperty("--keyboard");
    view.removeEventListener("resize", soon);
    doc.removeEventListener("focusin", soon);
    doc.removeEventListener("focusout", soon);
  };
}
