"use client";

// The top of the staff screen (docs/design/staff-rush.html, decision 85): the location, the
// connection only when something is wrong with it, and what is needed now and then, in words.
// Where there is no room for the words, they are behind one Menu button.
import type { Locale } from "@ordorago/shared/locales";
import { useTranslations } from "next-intl";
import { useEffect, useState, type ReactNode } from "react";
import { LanguageSelect } from "./LanguageSelect";
import { Sheet } from "./Sheet";

export function TopBar({
  name,
  status,
  children,
}: {
  name: string | undefined;
  status?: ReactNode;
  children: ReactNode;
}) {
  return (
    <header className="staff-top">
      <p>{name}</p>
      {status}
      {children}
    </header>
  );
}

/** Full screen, where the browser has it (an iPhone doesn't). */
function useFullScreen() {
  const [can, setCan] = useState(false);
  const [on, setOn] = useState(false);
  useEffect(() => {
    setCan(document.fullscreenEnabled === true);
    const changed = () => setOn(document.fullscreenElement !== null);
    changed();
    document.addEventListener("fullscreenchange", changed);
    return () => document.removeEventListener("fullscreenchange", changed);
  }, []);
  const toggle = () => {
    const done = document.fullscreenElement
      ? document.exitFullscreen()
      : document.documentElement.requestFullscreen();
    // Refused by the browser: the screen simply stays as it is
    void done.catch(() => undefined);
  };
  return { can, on, toggle };
}

export function StaffTools({
  muted,
  offline,
  locales,
  onHow,
  onHistory,
  onSound,
  onCancel,
}: {
  muted: boolean;
  offline: boolean;
  locales: readonly Locale[];
  onHow(): void;
  onHistory(): void;
  onSound(): void;
  /** Only in the Menu: on a wide screen it is in the bar below. */
  onCancel(): void;
}) {
  const t = useTranslations("staff");
  const full = useFullScreen();
  const [menu, setMenu] = useState(false);
  const tools: { label: string; run(): void; className?: string }[] = [
    { label: t("header.how"), run: onHow, className: "staff-how" },
    { label: t("phone.history"), run: onHistory },
    { label: t(muted ? "sound.off" : "sound.on"), run: onSound },
    ...(full.can
      ? [{ label: t(full.on ? "header.exitFull" : "header.full"), run: full.toggle }]
      : []),
  ];
  const closeAnd = (run: () => void) => () => {
    setMenu(false);
    run();
  };
  return (
    <>
      <div className="staff-tools">
        {tools.map((tool) => (
          <button key={tool.label} type="button" className={tool.className} onClick={tool.run}>
            {tool.label}
          </button>
        ))}
        <LanguageSelect locales={locales} />
      </div>
      <button
        type="button"
        className="staff-menu"
        aria-haspopup="dialog"
        onClick={() => setMenu(true)}
      >
        {t("header.menu")}
      </button>
      {menu ? (
        <Sheet label={t("header.menu")} onClose={() => setMenu(false)}>
          <div className="staff-menu-list">
            {tools.map((tool) => (
              <button key={tool.label} type="button" onClick={closeAnd(tool.run)}>
                {tool.label}
              </button>
            ))}
            <button type="button" disabled={offline} onClick={closeAnd(onCancel)}>
              {t("bar.cancel")}
            </button>
            <LanguageSelect locales={locales} />
            <button type="button" className="staff-menu-close" onClick={() => setMenu(false)}>
              {t("cancel.close")}
            </button>
          </div>
        </Sheet>
      ) : null}
    </>
  );
}

/** Nothing to see while all is well; screen readers still hear that it is live. */
export function Connection({
  live,
  offline,
  savedTaps,
}: {
  live: boolean;
  offline: boolean;
  savedTaps: number;
}) {
  const t = useTranslations("staff");
  const well = live && !offline;
  return (
    <span role="status" className={well ? "sr-only" : "staff-net"}>
      {offline ? t("offline.pill", { count: savedTaps }) : live ? t("live") : t("reconnecting")}
    </span>
  );
}
