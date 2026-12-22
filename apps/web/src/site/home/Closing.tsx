"use client";

// The last ask of the home page: the film's evening, one beat later. The phone on the table
// rings as the panel scrolls into view, once, and the alert drops in above it.
import { useTranslations } from "next-intl";
import { useEffect, useRef, useState } from "react";
import { useSiteLinks } from "../links";
import { Banner } from "./Devices";

export function Closing() {
  const t = useTranslations("site.nav");
  const links = useSiteLinks();
  const th = useTranslations("site.home");
  const photo = useRef<HTMLDivElement>(null);
  const [rings, setRings] = useState(false);

  useEffect(() => {
    const el = photo.current;
    if (!el) return;
    if (typeof IntersectionObserver === "undefined") return setRings(true);
    const observer = new IntersectionObserver(
      ([entry]) => {
        if (!entry?.isIntersecting) return;
        setRings(true);
        observer.disconnect();
      },
      { threshold: 0.6 },
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  return (
    <div className="overflow-hidden rounded-[32px] bg-surface lg:grid lg:grid-cols-2 lg:rounded-[48px]">
      <div className="flex flex-col items-start justify-center px-6 pt-10 pb-9 sm:px-10 lg:py-12 lg:ps-14 lg:pe-4">
        <p className="site-offer-fill m-0 rounded-pill px-4 py-2 text-[15px] font-bold sm:text-[17px]">
          {t("closingOffer")}
        </p>
        <h2 className="mt-6 mb-0 max-w-[8em] font-display text-[clamp(46px,13.5vw,68px)] leading-[0.95] font-bold tracking-[-0.04em] text-balance lg:text-[clamp(56px,5.8vw,82px)]">
          {t("footerTitle")}
        </h2>
        <p className="mt-5 mb-0 text-[18px] text-text-secondary sm:text-[21px]">
          {t("closingLine")}
        </p>
        <a
          href={links.start}
          className="mt-8 inline-flex min-h-[64px] w-full items-center justify-center rounded-pill bg-pearl px-5 text-center text-[19px] font-semibold text-ink transition-transform duration-150 ease-out active:scale-[0.97] sm:w-auto sm:px-10"
        >
          {t("footerStart")}
        </a>
        <a
          href={links.section("book")}
          className="mt-3 inline-flex min-h-11 items-center self-center text-[17px] font-semibold text-pearl underline-offset-4 hover:underline sm:self-start"
        >
          {t("footerDemo")}
        </a>
      </div>
      <div ref={photo} aria-hidden="true" className="relative aspect-[4/5] self-end">
        <img
          src="/site/closing.webp"
          width={1080}
          height={1350}
          alt=""
          loading="lazy"
          decoding="async"
          className="absolute inset-0 size-full object-cover [mask-image:linear-gradient(transparent,black_30%)]"
        />
        {rings ? (
          <>
            <span className="site-ring" />
            <span className="site-ring [animation-delay:450ms]" />
            <div className="absolute inset-x-[6%] bottom-[17%]">
              <Banner now={th("demo.now")} animate />
            </div>
          </>
        ) : null}
      </div>
    </div>
  );
}
