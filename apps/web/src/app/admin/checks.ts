// What we can see from what the owner typed. Whether it is true, a person looks up with the
// link: the page never says "found" without anybody having looked (rule 10).
import { companyDigits } from "@ordorago/shared/plan";
import { callingCode, isPhoneCountry } from "@/lib/phone";
import type { ToCheck } from "./types";

/** A French number carries its own check digit (Luhn). */
function luhn(digits: string) {
  const sum = [...digits].reverse().reduce((total, d, i) => {
    const n = Number(d) * (i % 2 ? 2 : 1);
    return total + (n > 9 ? n - 9 : n);
  }, 0);
  return sum % 10 === 0;
}

/** Lithuanian codes have 9 digits and VAT numbers 9 or 12; French ones 9 or 14, or a VAT number. */
function companyLooksRight(country: string, companyNumber: string) {
  const digits = companyDigits(companyNumber);
  if (country === "LT") return digits.length === 9 || digits.length === 12;
  if (country === "FR") {
    return digits.length === 11
      ? luhn(digits.slice(2))
      : (digits.length === 9 || digits.length === 14) && luhn(digits);
  }
  return digits.length >= 5;
}

const phoneLooksRight = (country: string, phone: string) => {
  const plain = phone.replace(/[^\d+]/g, "").replace(/^00/, "+");
  return (
    !plain.startsWith("+") ||
    (isPhoneCountry(country) && plain.startsWith(`+${callingCode(country)}`))
  );
};

const MAPS = /(^|\.)(google\.[a-z.]+|goo\.gl|maps\.apple\.com)$/;
const isMap = (link: string) => URL.canParse(link) && MAPS.test(new URL(link).hostname);
const q = encodeURIComponent;

export interface Check {
  id: "company" | "address" | "website" | "phone" | "trial";
  good: boolean;
  /** The key of the sentence under it. */
  note: string;
  /** What the owner typed, or the earlier account's name. */
  value: string | null;
  href: string | null;
}

export function checksOf(r: ToCheck): Check[] {
  const { companyNumber: company, address, websiteUrl: site, phone } = r;
  const companyGood = company !== null && companyLooksRight(r.country, company);
  return [
    {
      id: "company",
      good: companyGood,
      note: company === null ? "none" : companyGood ? "right" : "odd",
      value: company,
      href:
        company === null
          ? null
          : r.country === "FR"
            ? `https://annuaire-entreprises.data.gouv.fr/rechercher?terme=${q(companyDigits(company))}`
            : `https://www.google.com/search?q=${q(`${company} ${r.name}`)}`,
    },
    {
      id: "address",
      good: address !== null,
      note: "look",
      value: address,
      href: address
        ? `https://www.google.com/maps/search/?api=1&query=${q(`${r.name}, ${address}`)}`
        : null,
    },
    {
      id: "website",
      good: site !== null && !isMap(site),
      note: site !== null && isMap(site) ? "map" : "open",
      value: site,
      // https only, as the API stores it
      href: site?.startsWith("https://") ? site : null,
    },
    {
      id: "phone",
      good: phone !== null && phoneLooksRight(r.country, phone),
      note: phone !== null && phoneLooksRight(r.country, phone) ? "call" : "abroad",
      value: phone,
      href: phone ? `tel:${phone.replace(/[^\d+]/g, "")}` : null,
    },
    {
      id: "trial",
      good: !r.earlier && !r.similar,
      note: r.earlier ? (r.newOwner ? "newOwner" : "earlier") : r.similar ? "similar" : "first",
      value: r.earlier ?? r.similar,
      href: null,
    },
  ];
}
