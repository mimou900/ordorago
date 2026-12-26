# Adding a food

Restaurants tap what they sell: burgers, pizza and so on. Everything about a food is one entry in
`packages/shared/src/foods.ts`. Nothing else needs changing: no database change, no new words in
`messages/`, no list to copy.

1. Copy an entry in `FOODS` and put it where it belongs. The most common foods come first; owners
   see the first 11 and "Something else", then "See all" and a search once there are more than 12.
2. Fill it in:
   - `id`: one short English word, small letters. It is stored with each restaurant: never rename it.
   - `names`: what owners read, in every live language (en, fr, lt).
   - `card`, `ink`: the shop's colour and the words on it. They need a contrast of 4.5:1.
   - `plate`, `sign`: the circle behind the dish, and the shop front.
   - `art`: the dish as SVG shapes on a 190 by 170 canvas, no words in it. Keep the bottom near
     y = 160 so it stands on the shelf. Lime (`#C8F031`) is only for READY.
3. Run `pnpm --filter @ordorago/shared test`. It says what is missing, too pale or in the wrong form.
4. Look at it on `/owner/look`, in the light and in the dark.

The server refuses a food it does not know, so publish the server before the website.
