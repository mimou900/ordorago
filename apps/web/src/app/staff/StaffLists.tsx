"use client";

// The two lists of the staff screen: what is being prepared, and what is ready. The numbers are
// as big as the space allows (staff/fit.ts).
import { useTranslations } from "next-intl";
import { useEffect, useState, type CSSProperties, type ReactNode } from "react";
import { ARRIVAL_STEPS, fitTiles, READY_STEPS, stepFor, WAITING_STEPS } from "@/staff/fit";

export interface TileList {
  /** Orders in it, for the heading. */
  count: number;
  /** Places it takes, empty ones too. */
  places: number;
  tiles: ReactNode;
}

function Tiles({
  places,
  steps,
  narrowest,
  characters,
  children,
}: {
  places: number;
  steps: readonly number[];
  narrowest: number;
  characters: number;
  children: ReactNode;
}) {
  const [list, setList] = useState<HTMLUListElement | null>(null);
  const [size, setSize] = useState({ width: 0, height: 0 });
  useEffect(() => {
    if (!list || typeof ResizeObserver === "undefined") return;
    // Without its padding, 4 px on each side (staff.css)
    const measure = () => setSize({ width: list.offsetWidth - 8, height: list.offsetHeight - 8 });
    const observer = new ResizeObserver(measure);
    observer.observe(list);
    return () => observer.disconnect();
  }, [list]);
  const fit = fitTiles(size.width, size.height, stepFor(places, steps), narrowest, characters);
  const style = fit
    ? ({
        "--columns": fit.columns,
        "--row": `${fit.row}px`,
        "--number": `${fit.number}px`,
        "--words": `${fit.words}px`,
      } as CSSProperties)
    : undefined;
  return (
    <ul ref={setList} style={style}>
      {children}
    </ul>
  );
}

export function StaffLists({
  arrivals,
  waiting,
  ready,
  characters = 3,
  empty,
  children,
}: {
  /** Where customers scan first: the phones to accept (decision 91). */
  arrivals?: TileList | undefined;
  waiting: TileList;
  ready: TileList;
  /** The longest number shown. */
  characters?: number;
  /** Said instead of the first list when there is no order at all. */
  empty?: ReactNode;
  /** Over the ready list: the practice's phone. */
  children?: ReactNode;
}) {
  const t = useTranslations("staff.lists");
  return (
    <div className="staff-lists" data-first={arrivals ? "" : undefined}>
      {arrivals ? (
        <section aria-labelledby="col-new">
          <h2 id="col-new">
            {t("new")} <span>{arrivals.count}</span>
          </h2>
          <p>{t("newHint")}</p>
          <Tiles
            places={arrivals.places}
            steps={ARRIVAL_STEPS}
            narrowest={96}
            characters={characters}
          >
            {arrivals.tiles}
          </Tiles>
        </section>
      ) : null}
      <section aria-labelledby="col-waiting">
        <h2 id="col-waiting">
          {t("preparing")} <span>{waiting.count}</span>
        </h2>
        <p>{t("preparingHint")}</p>
        {empty ?? (
          <Tiles
            places={waiting.places}
            steps={WAITING_STEPS}
            narrowest={78}
            characters={characters}
          >
            {waiting.tiles}
          </Tiles>
        )}
      </section>
      <section aria-labelledby="col-ready">
        <h2 id="col-ready">
          {t("ready")} <span>{ready.count}</span>
        </h2>
        <p>{t("readyHint")}</p>
        <Tiles places={ready.places} steps={READY_STEPS} narrowest={112} characters={characters}>
          {ready.tiles}
        </Tiles>
        {children}
      </section>
    </div>
  );
}
