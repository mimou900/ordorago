"use client";

// "What do you cook?" (docs/design/restaurant-area.html): one tap for each food they sell. The
// first gives the area its colour (decisions 62 and 70). "Something else" then asks for the dish.
import { FOODS, foodName, foodOf, type Food, type FoodKind } from "@ordorago/shared/foods";
import { DISH_MAX, FOODS_MAX, TINTS, type Look, type Tint } from "@ordorago/shared/looks";
import { useLocale, useTranslations } from "next-intl";
import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { BackButton } from "./BackButton";
import { draw, paletteStyle } from "./look";
import { Dish } from "./Shop";
import { GoButton, ShopPage } from "./ShopPage";

/** A list this long is still read at a glance; a longer one gets "See all" and a search. */
export const AT_A_GLANCE = 12;

const plain = (s: string) => s.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();

export function CookPicker({
  chosen,
  name = "",
  busy = false,
  onChoose,
  back,
  stage,
  error,
  foods = FOODS,
}: {
  chosen: Look | null;
  /** The restaurant's name, once it has one. */
  name?: string;
  busy?: boolean;
  onChoose: (look: Look) => void;
  back?: ReactNode;
  stage?: ReactNode;
  error?: ReactNode;
  foods?: readonly Food[];
}) {
  const t = useTranslations("shop");
  const locale = useLocale();
  /** In the order they were tapped; the first is the main one. */
  const [picked, setPicked] = useState<FoodKind[]>(
    chosen ? [chosen.foodKind, ...(chosen.also ?? [])] : [],
  );
  const [making, setMaking] = useState(false);
  const [dish, setDish] = useState(chosen?.dish ?? "");
  const [tint, setTint] = useState<Tint>(chosen?.tint ?? "other");
  const [all, setAll] = useState(false);
  const [search, setSearch] = useState("");
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    if (making) heading.current?.focus();
  }, [making]);

  const [main, ...also] = picked;
  const nameOf = (id: FoodKind) => foodName(foodOf(id), locale);
  const lookNow = (): Look | null =>
    main
      ? {
          foodKind: main,
          also,
          dish: (picked.includes("other") && dish.trim()) || null,
          tint: main === "other" ? tint : null,
        }
      : null;
  const look = lookNow();
  const send = () => look && onChoose(look);

  if (making && look) {
    return (
      <ShopPage
        look={draw(look)}
        name={name || t("yourName")}
        openWord={t("open")}
        stage={stage}
        back={<BackButton label={t("allKinds")} onClick={() => setMaking(false)} />}
      >
        <h1 ref={heading} tabIndex={-1} className="outline-none">
          {t("make")}
        </h1>
        <form
          className="flex flex-col gap-5"
          onSubmit={(e) => {
            e.preventDefault();
            send();
          }}
        >
          <label className="shop-field">
            <span>{t("make")}</span>
            <input
              value={dish}
              maxLength={DISH_MAX}
              autoComplete="off"
              dir="auto"
              onChange={(e) => setDish(e.target.value)}
            />
          </label>
          {main === "other" ? (
            <fieldset className="shop-tints">
              <legend className="mb-3.5 p-0 font-display text-[28px] leading-[1.1] font-bold">
                {t("colour")}
              </legend>
              <div>
                {TINTS.map((c) => (
                  <span key={c} className="shop-tint" style={paletteStyle(foodOf(c))}>
                    <input
                      type="radio"
                      name="tint"
                      checked={tint === c}
                      onChange={() => setTint(c)}
                      aria-label={t(`tints.${c}`)}
                    />
                  </span>
                ))}
              </div>
            </fieldset>
          ) : null}
          <div className="shop-end">
            <GoButton type="submit" disabled={busy}>
              {t("next")}
            </GoButton>
          </div>
          {error}
        </form>
      </ShopPage>
    );
  }

  const long = foods.length > AT_A_GLANCE;
  const wanted = plain(search.trim());
  const other = foods.filter((f) => f.id === "other");
  // "Something else" stays last and in sight, whatever they look for
  const listed = foods.filter((f) => f.id !== "other");
  const found = wanted
    ? listed.filter((f) => plain(`${foodName(f, locale)} ${f.names.en}`).includes(wanted))
    : long && !all
      ? listed.filter((f, i) => i < AT_A_GLANCE - 1 || picked.includes(f.id as FoodKind))
      : listed;
  const full = picked.length >= FOODS_MAX;
  const toggle = (id: FoodKind) =>
    setPicked((now) =>
      now.includes(id) ? now.filter((k) => k !== id) : now.length < FOODS_MAX ? [...now, id] : now,
    );

  return (
    <div className="shop-page">
      {back}
      <main id="main" className="mx-auto flex min-h-dvh max-w-[1240px] flex-col">
        <div className="shop-cook">
          <h1 className="shop-title">{t("cook")}</h1>
          <p className="m-0 text-[17px] text-text-secondary" role="status">
            {full ? t("foodsMax", { count: FOODS_MAX }) : t("cookHint")}
          </p>
          {long ? (
            <label className="shop-field">
              <span>{t("search")}</span>
              <input
                type="search"
                enterKeyHint="search"
                autoComplete="off"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
              />
            </label>
          ) : null}
          {error}
        </div>
        <ul className="shop-kinds">
          {[...found, ...other].map((food, i) => {
            const id = food.id as FoodKind;
            const on = picked.includes(id);
            return (
              <li key={id}>
                <button
                  type="button"
                  className="shop-kind"
                  style={{ ...paletteStyle(food), "--turn": Math.min(i, 12) } as CSSProperties}
                  aria-pressed={on}
                  aria-disabled={(full && !on) || undefined}
                  disabled={busy}
                  onClick={() => toggle(id)}
                >
                  <span className="shop-plate">
                    <Dish art={food.art} />
                  </span>
                  {foodName(food, locale)}
                  {on ? (
                    <svg className="shop-tick" viewBox="0 0 24 24" aria-hidden="true">
                      <circle cx="12" cy="12" r="12" />
                      <path d="m7 12.5 3.5 3.5L17.5 8.5" />
                    </svg>
                  ) : null}
                </button>
              </li>
            );
          })}
        </ul>
        {wanted && found.length === 0 ? (
          <p className="m-0 px-5 pb-5 text-center font-semibold">{t("noFood")}</p>
        ) : null}
        {long && !all && !wanted ? (
          <div className="px-5 pb-5">
            <button type="button" className="shop-second" onClick={() => setAll(true)}>
              {t("seeAll", { count: foods.length })}
            </button>
          </div>
        ) : null}
        {main ? (
          <div className="shop-picked" style={paletteStyle(draw(look))}>
            {also.length > 0 ? (
              <>
                <p>{t("mainHint", { food: nameOf(main) })}</p>
                <ul aria-label={t("chosen")}>
                  {picked.map((id) => (
                    <li key={id}>
                      <button
                        type="button"
                        style={paletteStyle(foodOf(id))}
                        aria-pressed={id === main}
                        aria-label={t("makeMain", { food: nameOf(id) })}
                        disabled={busy}
                        onClick={() => setPicked([id, ...picked.filter((k) => k !== id)])}
                      >
                        <span className="shop-plate">
                          <Dish art={foodOf(id).art} />
                        </span>
                      </button>
                    </li>
                  ))}
                </ul>
              </>
            ) : null}
            <GoButton
              type="button"
              disabled={busy}
              onClick={() => (picked.includes("other") ? setMaking(true) : send())}
            >
              {t("next")}
            </GoButton>
          </div>
        ) : null}
      </main>
    </div>
  );
}
