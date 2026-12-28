"use client";

import { useTranslations } from "next-intl";
import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type CSSProperties,
  type ReactNode,
} from "react";
import { ErrorText } from "@/components/ui";
import type { Drawn } from "@/owner/look";
import { BackButton } from "@/owner/BackButton";
import { GoButton, ShopPage } from "@/owner/ShopPage";
import { posterPdf } from "./pdf";
import { taken } from "./taken";
import {
  BLEED,
  DESIGNS,
  drawPoster,
  SIZES,
  type Design,
  type PosterText,
  type QrDots,
  type Size,
} from "./poster";

const MM = 25.4;
/** What an office printer has in it is A4: how many fit, and which way round the sheet goes. */
const SHEETS: Record<Size, { page: "A4" | "A3"; across: number; copies: number; wide?: boolean }> =
  {
    a6: { page: "A4", across: 2, copies: 4 },
    a5: { page: "A4", across: 2, copies: 2, wide: true },
    a4: { page: "A4", across: 1, copies: 1 },
    a3: { page: "A3", across: 1, copies: 1 },
    sticker: { page: "A4", across: 2, copies: 4 },
  };
type Getting = "print" | "png" | "pdf" | "shop";

const fontsOf = () => {
  const style = getComputedStyle(document.documentElement);
  const family = (name: string) => style.getPropertyValue(name).trim() || "sans-serif";
  const ui = `${family("--font-inter")}, sans-serif`;
  return { display: `${family("--font-outfit")}, ${ui}`, ui };
};

const dishPicture = (art: string) =>
  new Promise<HTMLImageElement | null>((done) => {
    const picture = new Image();
    picture.onload = () => done(picture);
    // The paper is still right without the dish
    picture.onerror = () => done(null);
    picture.src = `data:image/svg+xml,${encodeURIComponent(
      `<svg xmlns="http://www.w3.org/2000/svg" width="1140" height="1020" viewBox="0 0 190 170">${art}</svg>`,
    )}`;
  });

const DOWN = "M12 4v11m-5-5 5 5 5-5M5 20h14";
const PRINTER = "M7 8V3h10v5M7 17H4v-7a2 2 0 0 1 2-2h12a2 2 0 0 1 2 2v7h-3M7 14h10v7H7z";

/**
 * Pick a design and a size, then take the file; few owners have a printer at hand (decision 79).
 * Printing now is one of the other ways.
 */
export function PrintStudio({
  branchId,
  way,
  look,
  name,
  text,
  qr,
  qrLabel,
}: {
  branchId: string;
  /** How customers join, under what they download. */
  way?: ReactNode;
  look: Drawn;
  name: string;
  text: PosterText;
  qr: QrDots;
  qrLabel: string;
}) {
  const t = useTranslations("stand");
  const ts = useTranslations("shop");
  const [design, setDesign] = useState<Design>("colour");
  const [size, setSize] = useState<Size>("a6");
  const [busy, setBusy] = useState<Getting | null>(null);
  const [failed, setFailed] = useState(false);
  const [paper, setPaper] = useState<string | null>(null);
  const big = useRef<HTMLCanvasElement>(null);
  const small = useRef(new Map<Design, HTMLCanvasElement>());
  const dish = useRef<Promise<HTMLImageElement | null>>(null);

  const draw = useCallback(
    async (
      canvas: HTMLCanvasElement,
      which: Design,
      what: Size,
      /** Dots to a millimetre. */
      scale: number,
      { bleed = 0, code = true }: { bleed?: number; code?: boolean } = {},
    ) => {
      const fonts = fontsOf();
      const words = Object.values(text).join("");
      dish.current ??= dishPicture(look.art);
      const art = await dish.current;
      // Settled, not all: a phone without Arial (Android) reports our stand-in font as failed,
      // and the paper must be drawn all the same
      await Promise.allSettled([
        document.fonts.load(`700 40px ${fonts.display}`, words),
        document.fonts.load(`600 40px ${fonts.ui}`, words),
      ]);
      const { w, h } = SIZES[what];
      canvas.width = Math.round((w + bleed * 2) * scale);
      canvas.height = Math.round((h + bleed * 2) * scale);
      const ctx = canvas.getContext("2d");
      if (!ctx) throw new Error("this browser cannot draw");
      ctx.scale(scale, scale);
      ctx.translate(bleed, bleed);
      return drawPoster(ctx, which, what, look, text, art, fonts, code ? qr : null);
    },
    [look, text, qr],
  );

  useEffect(() => {
    if (big.current) void draw(big.current, design, size, 1100 / SIZES[size].h);
  }, [draw, design, size]);
  useEffect(() => {
    for (const [id, canvas] of small.current) void draw(canvas, id, "a6", 2.2);
  }, [draw]);

  // Printed from a picture on the page: only it comes out (print.css)
  useEffect(() => {
    if (!paper) return;
    const done = () => setPaper(null);
    window.addEventListener("afterprint", done);
    return () => {
      window.removeEventListener("afterprint", done);
      URL.revokeObjectURL(paper);
    };
  }, [paper]);

  const { w, h, dpi } = SIZES[size];
  const toBlob = (canvas: HTMLCanvasElement, type: string) =>
    new Promise<Blob>((done, fail) =>
      canvas.toBlob((b) => (b ? done(b) : fail(new Error("no picture"))), type, 0.93),
    );
  const save = (blob: Blob, file: string) => {
    const link = document.createElement("a");
    link.href = URL.createObjectURL(blob);
    link.download = file;
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 60_000);
  };

  async function get(what: Getting) {
    if (busy) return;
    setBusy(what);
    setFailed(false);
    const canvas = document.createElement("canvas");
    try {
      const bleed = what === "shop" ? BLEED : 0;
      const vector = what === "pdf" || what === "shop";
      const placed = await draw(canvas, design, size, dpi / MM, { bleed, code: !vector });
      const file = `ordorago-qr-${size}-${design}`;
      if (what === "print") {
        setPaper(URL.createObjectURL(await toBlob(canvas, "image/png")));
      } else if (what === "png") {
        save(await toBlob(canvas, "image/png"), `${file}.png`);
      } else {
        const pdf = posterPdf({
          jpeg: new Uint8Array(await (await toBlob(canvas, "image/jpeg")).arrayBuffer()),
          pixels: { w: canvas.width, h: canvas.height },
          trim: { w, h },
          bleed: bleed > 0,
          qr: { ...qr, ...placed.qr },
          title: name,
        });
        save(
          new Blob([pdf], { type: "application/pdf" }),
          `${file}${bleed ? "-print-shop" : ""}.pdf`,
        );
      }
      taken(branchId);
    } catch {
      setFailed(true);
    } finally {
      // Phones keep little memory for pictures: give it back at once
      canvas.width = 0;
      setBusy(null);
    }
  }

  const sheet = SHEETS[size];
  return (
    <div className="print-page">
      {paper ? (
        <div className="sheet" style={{ "--across": sheet.across } as CSSProperties}>
          <style>{`@page{size:${sheet.page} ${sheet.wide ? "landscape" : "portrait"};margin:0}`}</style>
          {Array.from({ length: sheet.copies }, (_, i) => (
            <img
              key={i}
              src={paper}
              alt=""
              style={{ width: `${w * 0.95}mm`, height: `${h * 0.95}mm` }}
              // The dialog opens once the last copy is really there
              onLoad={i === sheet.copies - 1 ? () => window.print() : undefined}
            />
          ))}
        </div>
      ) : null}
      <ShopPage
        look={look}
        name={name}
        back={<BackButton href="/owner" label={ts("back")} />}
        scene={
          <canvas ref={big} className="poster" data-size={size} role="img" aria-label={qrLabel} />
        }
      >
        <h1>{ts("qr")}</h1>
        <fieldset className="print-designs">
          <legend>{t("design")}</legend>
          {DESIGNS.map((id) => (
            <label key={id}>
              <input
                type="radio"
                name="design"
                className="sr-only"
                checked={design === id}
                onChange={() => setDesign(id)}
              />
              <canvas
                aria-hidden="true"
                ref={(canvas) => {
                  if (canvas) small.current.set(id, canvas);
                  else small.current.delete(id);
                }}
              />
              <span>{t(`designs.${id}`)}</span>
            </label>
          ))}
        </fieldset>
        <fieldset className="print-sizes">
          <legend>{t("size")}</legend>
          {(Object.keys(SIZES) as Size[]).map((id) => (
            <label key={id}>
              <input
                type="radio"
                name="size"
                className="sr-only"
                checked={size === id}
                onChange={() => setSize(id)}
              />
              <i
                aria-hidden="true"
                style={{ width: SIZES[id].w / 8.5, height: SIZES[id].h / 8.5 }}
              />
              <b>{t(`sizes.${id}`)}</b>
              <small>{t(`places.${id}`)}</small>
            </label>
          ))}
        </fieldset>
        <div className="shop-end">
          <GoButton type="button" disabled={busy !== null} onClick={() => void get("pdf")}>
            {t("download")}
          </GoButton>
          <p className="m-0 text-center text-text-secondary">{t("downloadHint")}</p>
          <div className="print-files">
            <h2>{t("otherWays")}</h2>
            {(
              [
                ["shop", t("forShop"), t("forShopHint"), DOWN],
                ["png", t("picture"), t("pictureHint"), DOWN],
                [
                  "print",
                  t("printNow"),
                  sheet.page === "A3" ? t("needsA3") : t("copies", { count: sheet.copies }),
                  PRINTER,
                ],
              ] as const
            ).map(([id, label, hint, icon]) => (
              <button key={id} type="button" disabled={busy !== null} onClick={() => void get(id)}>
                <span>
                  <b>{label}</b>
                  <small>{hint}</small>
                </span>
                <svg
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2.4"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  aria-hidden="true"
                >
                  <path d={icon} />
                </svg>
              </button>
            ))}
          </div>
          {failed ? <ErrorText alert>{t("failed")}</ErrorText> : null}
        </div>
        {way}
      </ShopPage>
    </div>
  );
}
