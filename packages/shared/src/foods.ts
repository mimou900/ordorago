// What restaurants sell. ONE PLACE: a new food is one entry here, and nothing else to change.
// How to add one: docs/foods.md. The order is the order on the screen, the most common first.
// Fixed drawings of ours, with nothing an owner typed in them: safe to set as SVG markup.
import type { Locale } from "./locales.ts";

export interface Food {
  id: string;
  /** What owners read. Every live language needs one; the test says which is missing. */
  names: { en: string; fr: string; lt: string } & Partial<Record<Locale, string>>;
  /** The shop's colour and the words on it (4.5:1 or more). */
  card: string;
  ink: string;
  /** The circle behind the dish, and the shop front with its sign. */
  plate: string;
  sign: string;
  /** The dish, on a 190 by 170 canvas. */
  art: string;
}

export const FOODS = [
  {
    id: "burger",
    names: { en: "Burgers", fr: "Burgers", lt: "Burgeriai" },
    card: "#F7B32B",
    ink: "#2B1408",
    plate: "#FFF3D3",
    sign: "#7A2E12",
    art: '<path d="M30 132h130v6a22 22 0 0 1-22 22H52a22 22 0 0 1-22-22z" fill="#E08E3C"/><rect x="24" y="110" width="142" height="24" rx="12" fill="#6B2F18"/><path d="M28 100h134l-30 24-22-18z" fill="#FFC93C"/><g class="dish-place"><path d="M22 92q12 16 24 0 12 16 24 0 12 16 25 0 12 16 24 0 12 16 24 0 12 16 25 0v-8H22z" fill="#5DA63A"/><rect x="30" y="72" width="130" height="14" rx="7" fill="#D93A22"/><path d="M26 70C26 34 56 18 95 18s69 16 69 52z" fill="#E8993F"/><path d="M62 42l8-4M92 34h9M124 44l-8-5M80 54l8-2M108 54l8 2" stroke="#FFF3D3" stroke-width="5" stroke-linecap="round"/></g>',
  },
  {
    id: "kebab",
    names: { en: "Kebab", fr: "Kebab", lt: "Kebabai" },
    card: "#C22F1D",
    ink: "#FFFFFF",
    plate: "#FFF1DE",
    sign: "#A3230F",
    art: '<rect x="92" y="2" width="6" height="150" rx="3" fill="#5B2A17"/><g class="dish-turn"><path d="M46 24q49-16 98 0l-6 20q-43 14-86 0z" fill="#8A3B1C"/><path d="M52 46q43 13 86 0l-7 21q-36 12-72 0z" fill="#B4562A"/><path d="M59 69q36 11 72 0l-7 21q-29 10-58 0z" fill="#8A3B1C"/><path d="M66 92q29 9 58 0l-8 20q-21 8-42 0z" fill="#B4562A"/><path d="M62 30q14 5 30 5M70 53q12 4 24 4M74 76q9 3 18 3" fill="none" stroke="#F0A565" stroke-width="5" stroke-linecap="round"/></g><circle cx="95" cy="9" r="9" fill="#D93A22"/><g class="dish-lick"><path d="M62 158c-9-8-7-19 0-30 7 11 9 22 0 30z" fill="#F28C28"/></g><g class="dish-lick dish-d1"><path d="M84 158c-9-8-7-19 0-30 7 11 9 22 0 30z" fill="#F6B93B"/></g><g class="dish-lick dish-d2"><path d="M106 158c-9-8-7-19 0-30 7 11 9 22 0 30z" fill="#F28C28"/></g><g class="dish-lick dish-d1"><path d="M128 158c-9-8-7-19 0-30 7 11 9 22 0 30z" fill="#F6B93B"/></g><rect x="34" y="154" width="122" height="13" rx="6.5" fill="#5B2A17"/>',
  },
  {
    id: "pizza",
    names: { en: "Pizza", fr: "Pizza", lt: "Picos" },
    card: "#F47B3C",
    ink: "#2B1206",
    plate: "#FFF0E0",
    sign: "#9C2B12",
    art: '<g class="dish-place"><path d="M95 162 27 52q68-32 136 0z" fill="#FFC93C"/><path d="M52 60v26a7 7 0 0 0 14 0V66zM118 66v52a7 7 0 0 0 14 0V62z" fill="#FFC93C"/><path d="M20 54q75-46 150 0l-9 15q-66-34-132 0z" fill="#C9752E"/><g fill="#C7301C"><circle cx="72" cy="80" r="12"/><circle cx="112" cy="82" r="12"/><circle cx="94" cy="118" r="11"/></g><path d="M88 94q8-10 16 0-8 8-16 0zM56 98q6-6 12 1-7 6-12-1z" fill="#4C8B2B"/></g>',
  },
  {
    id: "chicken",
    names: { en: "Chicken", fr: "Poulet", lt: "Vištiena" },
    card: "#7A3B1D",
    ink: "#FFFFFF",
    plate: "#FFEFD2",
    sign: "#7A3B1D",
    art: '<g class="dish-place"><g fill="#fff" stroke="#DCCBA6" stroke-width="3"><circle cx="160" cy="132" r="14"/><circle cx="142" cy="150" r="14"/></g><path d="M112 102l38 38" stroke="#fff" stroke-width="20" stroke-linecap="round"/><path d="M30 60C30 26 66 12 94 28c26 14 36 40 36 62 0 14-2 20-6 24s-12 8-26 6C62 118 30 96 30 60z" fill="#D9822B"/><path d="M98 120c14 2 22-2 26-6s6-10 6-24c0 0-6 26-32 30z" fill="#A9591A"/><path d="M46 56c2-14 14-22 28-20" fill="none" stroke="#FFD08A" stroke-width="9" stroke-linecap="round"/><g fill="#A9591A"><circle cx="66" cy="66" r="4"/><circle cx="90" cy="58" r="4"/><circle cx="84" cy="86" r="4"/><circle cx="106" cy="82" r="4"/></g></g>',
  },
  {
    id: "sushi",
    names: { en: "Sushi", fr: "Sushi", lt: "Sušiai" },
    card: "#12604A",
    ink: "#FFFFFF",
    plate: "#F2F6E9",
    sign: "#0E4C3A",
    art: '<rect x="14" y="132" width="162" height="14" rx="5" fill="#8A5A34"/><rect x="34" y="146" width="16" height="16" rx="3" fill="#6B4325"/><rect x="140" y="146" width="16" height="16" rx="3" fill="#6B4325"/><g><rect x="22" y="104" width="38" height="28" rx="8" fill="#163D30"/><ellipse cx="41" cy="106" rx="17" ry="7" fill="#fff"/><ellipse cx="41" cy="106" rx="7" ry="3.500" fill="#F07B4F"/></g><g><rect x="130" y="104" width="38" height="28" rx="8" fill="#163D30"/><ellipse cx="149" cy="106" rx="17" ry="7" fill="#fff"/><ellipse cx="149" cy="106" rx="7" ry="3.500" fill="#7DB249"/></g><g class="dish-place"><rect x="66" y="108" width="58" height="24" rx="12" fill="#fff" stroke="#CFD8C3" stroke-width="2"/><path d="M60 110q4-20 36-20t34 18q-10 8-35 6-24-1-35-4z" fill="#F07B4F"/><path d="M78 94l-5 15M94 91l-4 20M110 93l-3 18" stroke="#FFC7AE" stroke-width="4" stroke-linecap="round"/><path d="M70 98L128 6M122 100L146 10" stroke="#B3261E" stroke-width="6" stroke-linecap="round"/></g>',
  },
  {
    id: "noodles",
    names: { en: "Noodles", fr: "Nouilles", lt: "Makaronai" },
    card: "#1F4E8C",
    ink: "#FFFFFF",
    plate: "#FFF4E0",
    sign: "#1F4E8C",
    art: '<path class="dish-rise" d="M70 56c-9-9 9-14 0-26" fill="none" stroke="#C9B892" stroke-width="6" stroke-linecap="round"/><path class="dish-rise dish-d2" d="M95 56c-9-9 9-14 0-26" fill="none" stroke="#C9B892" stroke-width="6" stroke-linecap="round"/><path class="dish-rise dish-d3" d="M120 56c-9-9 9-14 0-26" fill="none" stroke="#C9B892" stroke-width="6" stroke-linecap="round"/><path d="m118 84 44-60M130 88l46-54" stroke="#B3261E" stroke-width="6" stroke-linecap="round"/><ellipse cx="95" cy="92" rx="70" ry="18" fill="#F2B84B"/><path d="M40 92q10-12 20 0t20 0 20 0 20 0 20 0M50 100q10-10 20 0t20 0 20 0 20 0" fill="none" stroke="#FFE3A3" stroke-width="5" stroke-linecap="round"/><circle cx="66" cy="90" r="13" fill="#fff"/><circle cx="66" cy="90" r="6" fill="#F28C28"/><path d="M22 94h146c0 40-30 64-52 64H74c-22 0-52-24-52-64z" fill="#C22F1D"/><path d="M34 116h122" stroke="#fff" stroke-width="5" opacity=".8"/>',
  },
  {
    id: "tacos",
    names: { en: "Tacos", fr: "Tacos", lt: "Takai" },
    card: "#7CC6A4",
    ink: "#0E3B2A",
    plate: "#FFF6DD",
    sign: "#0F5A3F",
    art: '<g class="dish-place"><path d="M30 92q10-34 24-22 8-26 26-14 14-20 30 0 20-10 26 14 16-8 24 22z" fill="#5DA63A"/><g fill="#D93A22"><circle cx="66" cy="76" r="10"/><circle cx="104" cy="66" r="11"/><circle cx="138" cy="80" r="9"/></g><circle cx="84" cy="68" r="8" fill="#FFF3D3"/></g><path d="M18 146a77 77 0 0 1 154 0 8 8 0 0 1-8 8H26a8 8 0 0 1-8-8z" fill="#F2B134"/><path d="M50 128l8 5M84 104l9 3M124 112l-8 5M106 136l9 2M72 140l8-3" stroke="#C98618" stroke-width="5" stroke-linecap="round"/>',
  },
  {
    id: "bakery",
    names: { en: "Bakery", fr: "Boulangerie", lt: "Kepykla" },
    card: "#E9C28B",
    ink: "#3B2008",
    plate: "#FFF6E6",
    sign: "#7A4716",
    art: '<path class="dish-rise" d="M65 56c-9-9 9-14 0-26" fill="none" stroke="#D9B98A" stroke-width="6" stroke-linecap="round"/><path class="dish-rise dish-d2" d="M95 56c-9-9 9-14 0-26" fill="none" stroke="#D9B98A" stroke-width="6" stroke-linecap="round"/><path class="dish-rise dish-d3" d="M125 56c-9-9 9-14 0-26" fill="none" stroke="#D9B98A" stroke-width="6" stroke-linecap="round"/><path d="M36 152V108c-16-4-18-36 14-40h90c32 4 30 36 14 40v44a8 8 0 0 1-8 8H44a8 8 0 0 1-8-8z" fill="#C9752E"/><path d="M48 150v-46c-16-4-14-24 6-26h82c20 2 22 22 6 26v46z" fill="#F3C98B"/><path d="M72 98l14 18M94 98l14 18M116 98l14 18" stroke="#C9752E" stroke-width="7" stroke-linecap="round"/>',
  },
  {
    id: "donut",
    names: { en: "Donuts", fr: "Donuts", lt: "Spurgos" },
    card: "#B82F78",
    ink: "#FFFFFF",
    plate: "#FFEAF4",
    sign: "#A32468",
    art: '<g class="dish-spin"><g fill="none"><circle cx="95" cy="88" r="46" stroke="#D9944A" stroke-width="46"/><circle cx="95" cy="88" r="46" stroke="#F27DB0" stroke-width="32"/></g><g stroke-width="6" stroke-linecap="round"><path d="M95 40l9 4M140 76l5 8M58 60l-6 7M112 132l-9 4" stroke="#fff"/><path d="M126 54l7 6M50 98l2 9M134 112l-6 7" stroke="#FFE14D"/><path d="M74 44l-8 4M70 126l8 5M146 98v8" stroke="#6CC5E8"/></g></g>',
  },
  {
    id: "cafe",
    names: { en: "Coffee", fr: "Café", lt: "Kava" },
    card: "#F6B9C6",
    ink: "#3D1A33",
    plate: "#3D1A33",
    sign: "#FBD3DB",
    art: '<path class="dish-rise" d="M66 56c-9-9 9-14 0-26" fill="none" stroke="#FBD3DB" stroke-width="6" stroke-linecap="round"/><path class="dish-rise dish-d2" d="M92 56c-9-9 9-14 0-26" fill="none" stroke="#FBD3DB" stroke-width="6" stroke-linecap="round"/><path class="dish-rise dish-d3" d="M118 56c-9-9 9-14 0-26" fill="none" stroke="#FBD3DB" stroke-width="6" stroke-linecap="round"/><path d="M136 84h12a19 19 0 0 1 0 38h-18" fill="none" stroke="#F6B9C6" stroke-width="11"/><path d="M40 72h104v30a46 46 0 0 1-46 46H86a46 46 0 0 1-46-46z" fill="#F6B9C6"/><ellipse cx="92" cy="73" rx="52" ry="13" fill="#FFE9EE"/><ellipse cx="92" cy="74" rx="43" ry="9" fill="#8B4A2B"/><path d="M92 81c-13-5-14-11-7-12 4 0 6 2 7 4 1-2 3-4 7-4 7 1 6 7-7 12z" fill="#FFE9EE"/><rect x="26" y="152" width="132" height="11" rx="5.5" fill="#FBD3DB"/>',
  },
  {
    id: "ice",
    names: { en: "Ice cream", fr: "Glaces", lt: "Ledai" },
    card: "#9AD3EC",
    ink: "#0D3350",
    plate: "#FFF7E8",
    sign: "#1B5577",
    art: '<path d="M58 88h74l-37 76z" fill="#E0A458"/><path d="M70 92l38 44M96 92l20 24M120 92l-38 44M94 92l-20 24" stroke="#B9783A" stroke-width="4"/><circle cx="72" cy="74" r="26" fill="#F6A8C4"/><circle cx="118" cy="74" r="26" fill="#8A5A34"/><g class="dish-place"><circle cx="95" cy="44" r="27" fill="#FFFDF5" stroke="#EADFC4" stroke-width="2"/><circle cx="95" cy="16" r="9" fill="#D9231C"/></g><rect x="50" y="84" width="90" height="13" rx="6.500" fill="#C98618"/>',
  },
  {
    id: "other",
    names: { en: "Something else", fr: "Autre chose", lt: "Kažkas kita" },
    card: "#5B3FA0",
    ink: "#FFFFFF",
    plate: "#F3EDFF",
    sign: "#4A3190",
    art: '<path class="dish-rise" d="M75 56c-9-9 9-14 0-26" fill="none" stroke="#BBA9E6" stroke-width="6" stroke-linecap="round"/><path class="dish-rise dish-d2" d="M95 56c-9-9 9-14 0-26" fill="none" stroke="#BBA9E6" stroke-width="6" stroke-linecap="round"/><path class="dish-rise dish-d3" d="M115 56c-9-9 9-14 0-26" fill="none" stroke="#BBA9E6" stroke-width="6" stroke-linecap="round"/><g class="dish-place"><circle cx="95" cy="66" r="9" fill="#F2B64D"/><path d="M28 136a67 62 0 0 1 134 0z" fill="#8E97A8"/><path d="M50 122a48 44 0 0 1 30-32" fill="none" stroke="#fff" stroke-width="8" stroke-linecap="round" opacity=".7"/></g><rect x="14" y="138" width="162" height="14" rx="7" fill="#F2B64D"/>',
  },
] as const satisfies readonly Food[];

export type FoodKind = (typeof FOODS)[number]["id"];
export const FOOD_KINDS = FOODS.map((f) => f.id) as [FoodKind, ...FoodKind[]];

const byId = new Map<string, Food>(FOODS.map((f) => [f.id, f]));
export const foodOf = (id: FoodKind) => byId.get(id) as Food;
export const foodName = (food: Food, locale: string) =>
  food.names[locale as Locale] ?? food.names.en;
