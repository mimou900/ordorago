// Photographs of the real product screens, in the visitor's language. They are made by
// `pnpm --filter @ordorago/web site:screens` from the production pages with sample orders.
// The phone is shorter and wider than a real one on purpose: its words stay readable.

/** Languages the screens were photographed in; a draft language shows the English ones. */
const SHOT_LOCALES = ["en", "fr", "lt"] as const;
export type ShotLocale = (typeof SHOT_LOCALES)[number];
export const shotLocale = (locale: string): ShotLocale =>
  SHOT_LOCALES.find((l) => l === locale) ?? "en";

export type PhoneScreen = "number" | "preparing" | "ready" | "coming";
export const PHONE_SCREENS: readonly PhoneScreen[] = ["number", "preparing", "ready", "coming"];
export type StaffScreen = "queue" | "undo" | "coming" | "counter";

const src = (locale: ShotLocale, name: string) => `/site/screens/${locale}/${name}.webp`;

/** The phone, with one of `screens` on it; changing `active` cross-fades. */
export function PhoneShot({
  locale,
  screens,
  active,
  alt = "",
  eager,
  className = "",
}: {
  locale: ShotLocale;
  screens: readonly PhoneScreen[];
  active: PhoneScreen;
  /** Empty when the words next to the phone already say it. */
  alt?: string;
  eager?: boolean;
  className?: string;
}) {
  return (
    <div
      className={`relative aspect-[446/706] rounded-[13%/8.2%] bg-[#07080b] p-[1.8%] shadow-[0_0_0_1.5px_#3a3e50,0_50px_70px_-30px_rgb(0_0_0/0.55)] ${className}`}
    >
      <div className="relative h-full overflow-hidden rounded-[11.5%/7.2%] bg-[#14161f]">
        {screens.map((screen) => (
          <img
            key={screen}
            src={src(locale, `phone-${screen}`)}
            width={860}
            height={1380}
            alt={screen === active ? alt : ""}
            loading={eager ? "eager" : "lazy"}
            decoding="async"
            className={`absolute inset-0 size-full object-cover transition-opacity duration-300 ease-out ${screen === active ? "opacity-100" : "opacity-0"}`}
          />
        ))}
      </div>
    </div>
  );
}

/** The staff tablet. On a phone it shows the product's own narrow layout, not a tiny tablet. */
export function TabletShot({
  locale,
  screens,
  active,
}: {
  locale: ShotLocale;
  screens: readonly StaffScreen[];
  active: StaffScreen;
}) {
  return (
    <div className="relative aspect-[480/470] w-full rounded-[26px] bg-[#07080b] p-2 shadow-[0_0_0_1.5px_#3a3e50,0_50px_70px_-30px_rgb(0_0_0/0.5)] md:aspect-[1180/740] md:rounded-[32px] md:p-3">
      <div className="relative h-full overflow-hidden rounded-[19px] bg-[#14161f] md:rounded-[21px]">
        {screens.map((screen) => {
          const name = screen === "counter" ? "counter" : `staff-${screen}`;
          return (
            <picture key={screen}>
              <source media="(max-width: 767px)" srcSet={src(locale, `${name}-narrow`)} />
              <img
                src={src(locale, name)}
                alt=""
                loading="lazy"
                decoding="async"
                className={`absolute inset-0 size-full object-cover transition-opacity duration-300 ease-out ${screen === active ? "opacity-100" : "opacity-0"}`}
              />
            </picture>
          );
        })}
      </div>
    </div>
  );
}

const RING_FILL: Record<PhoneScreen, string> = {
  number: "scale-0",
  preparing: "scale-[0.3] bg-amber",
  ready: "scale-100 site-ready-dot",
  coming: "scale-100 site-ready-dot",
};

/**
 * The logo's last O, behind the phone. It tells the order's status like the one in the
 * wordmark: a ring, amber while preparing, lime only once the order is READY (rule 8).
 */
export function StatusO({ screen, className = "" }: { screen: PhoneScreen; className?: string }) {
  return (
    <span
      aria-hidden="true"
      className={`absolute aspect-square rounded-full border-[clamp(14px,2.4vw,26px)] border-surface ${className}`}
    >
      <span
        className={`absolute -inset-[clamp(14px,2.4vw,26px)] rounded-full transition-transform duration-500 ease-[cubic-bezier(0.23,1,0.32,1)] ${RING_FILL[screen]}`}
      />
    </span>
  );
}
