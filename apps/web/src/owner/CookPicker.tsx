"use client";

// "What do you cook?" (docs/design/restaurant-area.html): one tap gives the whole area its
// look. "Something else" asks for the dish and a colour.
import { DISH_MAX, FOOD_KINDS, TINTS, type Look, type Tint } from "@ordorago/shared/looks";
import { useTranslations } from "next-intl";
import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { PrimaryButton, SecondaryButton } from "@/components/ui";
import { DISHES, PALETTES } from "./dishes";
import { draw, paletteStyle } from "./look";
import { Dish } from "./Shop";
import { ShopPage } from "./ShopPage";

export function CookPicker({
  chosen,
  name = "",
  busy = false,
  onChoose,
  back,
  stage,
  error,
}: {
  chosen: Look | null;
  /** The restaurant's name, once it has one. */
  name?: string;
  busy?: boolean;
  onChoose: (look: Look) => void;
  back?: ReactNode;
  stage?: ReactNode;
  error?: ReactNode;
}) {
  const t = useTranslations("shop");
  const [making, setMaking] = useState(false);
  const [dish, setDish] = useState(chosen?.dish ?? "");
  const [tint, setTint] = useState<Tint>(chosen?.tint ?? "other");
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    if (making) heading.current?.focus();
  }, [making]);

  if (making) {
    return (
      <ShopPage
        look={draw({ foodKind: "other", dish: dish.trim() || null, tint })}
        name={name || t("yourName")}
        stage={stage}
      >
        <h1 ref={heading} tabIndex={-1} className="outline-none">
          {t("make")}
        </h1>
        <form
          className="flex flex-col gap-5"
          onSubmit={(e) => {
            e.preventDefault();
            onChoose({ foodKind: "other", dish: dish.trim() || null, tint });
          }}
        >
          <label className="shop-field">
            <span>{t("dish")}</span>
            <input
              value={dish}
              maxLength={DISH_MAX}
              autoComplete="off"
              dir="auto"
              onChange={(e) => setDish(e.target.value)}
            />
          </label>
          <fieldset className="shop-tints">
            <legend className="mb-3 p-0 font-display text-2xl font-bold">{t("colour")}</legend>
            <div>
              {TINTS.map((c) => (
                <span key={c} className="shop-tint" style={paletteStyle(PALETTES[c])}>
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
          <div className="flex flex-col gap-2.5">
            <PrimaryButton type="submit" disabled={busy}>
              {t("next")}
            </PrimaryButton>
            <SecondaryButton type="button" onClick={() => setMaking(false)}>
              {t("allKinds")}
            </SecondaryButton>
          </div>
          {error}
        </form>
      </ShopPage>
    );
  }

  return (
    <div className="shop-page">
      <main id="main" className="mx-auto flex min-h-dvh max-w-[1240px] flex-col">
        <div className="flex flex-col gap-2 px-5 pt-6 pb-4 min-[800px]:pt-10">
          {back}
          <h1 className="shop-title">{t("cook")}</h1>
          {error}
        </div>
        <ul className="shop-kinds">
          {FOOD_KINDS.map((kind, i) => (
            <li key={kind}>
              <button
                type="button"
                className="shop-kind"
                style={{ ...paletteStyle(PALETTES[kind]), "--turn": i } as CSSProperties}
                aria-pressed={chosen ? chosen.foodKind === kind : undefined}
                disabled={busy}
                onClick={() =>
                  kind === "other"
                    ? setMaking(true)
                    : onChoose({ foodKind: kind, dish: null, tint: null })
                }
              >
                <span className="shop-plate">
                  <Dish art={DISHES[kind]} />
                </span>
                {t(`kinds.${kind}`)}
              </button>
            </li>
          ))}
        </ul>
      </main>
    </div>
  );
}
