# Growing: countries, cities, and being found

Decision 89. Two directions, one list: `apps/web/src/site/markets.ts`.

## A new country

1. Add a line to `MARKETS`: the country's code and the word for its address.
2. Write its texts in `site.restaurants.countries.<code>` for every live language: title, two
   sentences, a paragraph, and its questions.
3. If its language is not live yet, see `docs/languages.md`.

The page `/<language>/restaurants/<country>`, the list of countries, the sitemap, the language links
and `llms.txt` follow by themselves. Restaurants in any country of Europe can already sign up;
the page says that we are really starting there.

## A city inside a country

Add its name to the country's `cities`, and its texts in
`site.restaurants.countries.<code>.cities.<city>`.

**Only when there is something true to say about that city**: a restaurant that uses ORDORAGO there
and agreed to be named, a visit, a local partner. The same text with another city's name is a doorway
page: Google removes such pages and can lower the whole site. No city is open yet for that reason. The first restaurant in
Vilnius or Paris that agrees is the first city page.

## Being found by Google

- Every page has one address per language, its own title and description, and links to its
  translations. `/sitemap.xml` lists them all.
- `/restaurant-pager` answers what an owner types before knowing us: "restaurant pager",
  "bipeur restaurant", "restorano pultelis".
- Links shared on WhatsApp or Facebook show a picture (`pnpm --filter @ordorago/web site:share`).
- Pages of the app (orders, staff, owner) stay out of search.

## Being quoted by AI assistants

Google says its AI answers need no special file or markup: a page that is indexed, clear and
useful is enough. So the work is in the texts: the answer comes first, prices are real, and the guide
says when buzzers are the better choice. On top, at no cost:

- schema.org data (`apps/web/src/site/structured.tsx`): who we are, the price, the questions. Only
  what the page says. Never a rating or a review we don't have.
- `/llms.txt`: the same facts in plain text, made from the website's own texts.
- No AI crawler is blocked.

## What code cannot do

- Google Search Console and Bing Webmaster Tools: an account of the founder's, then send them
  `https://ordorago.com/sitemap.xml`. ChatGPT and Copilot use Bing's index.
- Other websites that mention us: restaurant federations, local press, software directories. This
  weighs more than anything on our own pages.
- Real stories from the pilot restaurants.
