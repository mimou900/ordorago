// Styles of the customer page (docs/design.md "Customer screens"), inlined in the page. Colours
// come from the shared tokens as CSS variables. Lime appears only on the READY screen, the
// "I'm coming" button and the logo's last O (CLAUDE.md rule 8). Logical properties only, so
// Arabic works (rule 5). Motion: transform and opacity only, off with reduced motion (rule 7).
import { darkTheme, fonts, lightTheme, motion, type ThemeToken } from "@ordorago/shared/tokens";

const stack = (list: readonly string[]) =>
  list.map((f) => (f.includes(" ") ? `"${f}"` : f)).join(", ");

const fontFaces = [
  [
    "Inter",
    "inter-latin",
    "100 900",
    "U+0000-00FF, U+0131, U+0152-0153, U+02BB-02BC, U+02C6, U+02DA, U+02DC, U+0304, U+0308, U+0329, U+2000-206F, U+20AC, U+2122, U+2191, U+2193, U+2212, U+2215, U+FEFF, U+FFFD",
  ],
  [
    "Inter",
    "inter-latin-ext",
    "100 900",
    "U+0100-02BA, U+02BD-02C5, U+02C7-02CC, U+02CE-02D7, U+02DD-02FF, U+0304, U+0308, U+0329, U+1D00-1DBF, U+1E00-1E9F, U+1EF2-1EFF, U+2020, U+20A0-20AB, U+20AD-20C4, U+2113, U+2C60-2C7F, U+A720-A7FF",
  ],
  ["Inter", "inter-cyrillic", "100 900", "U+0301, U+0400-045F, U+0490-0491, U+04B0-04B1, U+2116"],
  [
    "Inter",
    "inter-cyrillic-ext",
    "100 900",
    "U+0460-052F, U+1C80-1C8A, U+20B4, U+2DE0-2DFF, U+A640-A69F, U+FE2E-FE2F",
  ],
  [
    "Inter",
    "inter-greek",
    "100 900",
    "U+0370-0377, U+037A-037F, U+0384-038A, U+038C, U+038E-03A1, U+03A3-03FF",
  ],
  [
    "Outfit",
    "outfit-latin",
    "500 700",
    "U+0000-00FF, U+0131, U+0152-0153, U+02BB-02BC, U+02C6, U+02DA, U+02DC, U+0304, U+0308, U+0329, U+2000-206F, U+20AC, U+2122, U+2191, U+2193, U+2212, U+2215, U+FEFF, U+FFFD",
  ],
  [
    "Outfit",
    "outfit-latin-ext",
    "500 700",
    "U+0100-02BA, U+02BD-02C5, U+02C7-02CC, U+02CE-02D7, U+02DD-02FF, U+0304, U+0308, U+0329, U+1D00-1DBF, U+1E00-1E9F, U+1EF2-1EFF, U+2020, U+20A0-20AB, U+20AD-20C4, U+2113, U+2C60-2C7F, U+A720-A7FF",
  ],
]
  .map(
    ([family, file, weight, range]) =>
      `@font-face{font-family:${family};font-style:normal;font-weight:${weight};font-display:swap;src:url(/fonts/${file}.woff2) format("woff2");unicode-range:${range}}`,
  )
  .join("\n");

/** The fonts preloaded on every customer page: the ones Latin-script languages need first. */
export const PRELOAD_FONTS = ["/fonts/inter-latin.woff2", "/fonts/outfit-latin.woff2"];

const themeVars = (c: Record<ThemeToken, string>) =>
  `--ink:${c.ink};--pearl:${c.pearl};--surface:${c.surface};--raised:${c.raised};--control:${c.controlBorder};--muted:${c.mutedLine};--divider:${c.divider};--text-2:${c.textSecondary};--text-3:${c.textTertiary};--text-card:${c.textOnInkCard};--amber-text:${c.amberText};--coral:${c.coralText}`;

/**
 * The dish moves while the kitchen works: one loop for each kind of drawing (foods.ts), in ms.
 * Each ends where it began, so nothing reads as progress. WAIT_CYCLE_MS holds whole loops of all.
 */
export const dishLoopsMs = { turn: 1800, lick: 900, place: 2800, rise: 2400, spin: 7000 } as const;

export const CUSTOMER_CSS = `${fontFaces}
:root{
--signal-lime:${darkTheme.signalLime};--amber:${darkTheme.amber};${themeVars(darkTheme)};
--display:${stack(fonts.display)};--ui:${stack(fonts.ui)};
--r-card:22px;--r-pill:999px;color-scheme:dark}
*,*::before,*::after{box-sizing:border-box}
html{background:var(--ink);color:var(--pearl);font:16px/1.45 var(--ui);-webkit-text-size-adjust:100%}
html[lang=ar]{--ui:${stack(fonts.arabic)};--display:${stack(fonts.arabic)}}
body{margin:0;min-height:100dvh;padding-bottom:var(--keyboard,0)}
button,input{font:inherit;color:inherit}
:where(a,button,input,[tabindex]):focus-visible{outline:3px solid var(--pearl);outline-offset:3px}
h1:focus{outline:none}
h1:focus-visible{outline:3px solid currentColor;outline-offset:3px}
.sr-only{position:absolute;width:1px;height:1px;padding:0;margin:-1px;overflow:hidden;clip-path:inset(50%);white-space:nowrap;border:0}
/* One drawing for every phone (decision 92): --s is one pixel of the 393 x 660 the screens were
   drawn on, and everything grows and shrinks with it together. Text keeps a size people can read
   and what they touch never gets under 44px. */
:root{--s:clamp(.8px,min(100vw/393,100dvh/660),1.2px)}
/* Their own shop fills the top of the phone, right under its clock; the panel under it says one
   thing. The shop takes what the words leave, never less than a third of the room. */
#app,.screen{min-height:100dvh}
.screen{max-width:480px;margin-inline:auto;display:flex;flex-direction:column}
.stage{position:relative;flex:1 0 calc(138*var(--s));background:var(--shop-card,var(--surface))}
.art{position:absolute;inset:0;overflow:hidden}
.art>svg{position:absolute;display:block}
.street{inset:0;width:100%;height:100%}
.shop{inset-inline:3%;bottom:calc(28*var(--s));width:94%;height:calc(max(min(100% - 34*var(--s),130*var(--s)),100% - 84*var(--s)) - env(safe-area-inset-top,0px));overflow:visible}
.art text{font-family:var(--display);font-weight:700}
.dish{overflow:visible}
.dish *{transform-box:fill-box}
.dish-turn,.dish-spin{transform-origin:50% 50%}
.dish-lick{transform-origin:50% 100%}
.panel{position:relative;margin-top:calc(-28*var(--s));padding:calc(24*var(--s)) calc(24*var(--s)) max(calc(20*var(--s)),env(safe-area-inset-bottom,0px));border-radius:32px 32px 0 0;background:var(--ink);display:flex;flex-direction:column;gap:calc(14*var(--s));text-align:center}
.top{position:relative;z-index:2;display:flex;align-items:center;gap:calc(12*var(--s));min-height:44px;padding:max(calc(16*var(--s)),env(safe-area-inset-top,0px)) calc(16*var(--s)) 0}
.flip:dir(rtl){transform:scaleX(-1)}
.ends{display:flex;align-items:center;gap:calc(8*var(--s));flex:none;margin-inline-start:auto}
.rest{display:flex;align-items:center;gap:12px;min-width:0}
.rest b{font:700 18px/1.2 var(--display);overflow-wrap:anywhere;display:-webkit-box;-webkit-box-orient:vertical;-webkit-line-clamp:2;overflow:hidden}
.logo{flex:none;width:44px;height:44px;border-radius:50%;background:#fff;color:#14161f;display:grid;place-items:center;font:700 17px var(--display);object-fit:cover}
/* The sign of their shop says the name; here it is said in words */
.stage .rest b{position:absolute;width:1px;height:1px;overflow:hidden;clip-path:inset(50%);white-space:nowrap}
.stage span.logo{display:none}
.icon-btn{flex:none;display:grid;place-items:center;width:44px;height:44px;border-radius:50%;border:0;background:#fff;color:#14161f;cursor:pointer}
.langs{position:relative;display:block}
.langs summary{display:flex;align-items:center;gap:6px;height:44px;padding-inline:14px;border-radius:var(--r-pill);background:#fff;color:#14161f;font:600 14px/1 var(--ui);letter-spacing:.04em;cursor:pointer;list-style:none}
.langs summary::-webkit-details-marker{display:none}
.langs-menu{position:absolute;z-index:5;inset-inline-end:0;top:52px;display:grid;gap:2px;width:220px;max-height:min(340px,60dvh);overflow-y:auto;overscroll-behavior:contain;padding:6px;border-radius:20px;background:var(--surface)}
.top>.langs .langs-menu{inset-inline:0 auto}
.langs-menu a{display:flex;align-items:center;min-height:48px;padding-inline:14px;border-radius:14px;color:var(--pearl);text-decoration:none;font-weight:500}
.langs-menu a[aria-current]{background:var(--ink)}
.foot{display:flex;flex-direction:column;gap:calc(8*var(--s))}
.title{margin:0;font:700 calc(32*var(--s))/1.08 var(--display);letter-spacing:-.02em;overflow-wrap:anywhere;text-wrap:balance}
.lede{margin:calc(-6*var(--s)) 0 0;color:var(--text-2);font-size:max(14px,calc(17*var(--s)))}
.connect{display:flex;flex-direction:column;gap:calc(12*var(--s))}
.connect label{font-weight:600;font-size:max(14px,calc(15*var(--s)))}
.number-input{width:100%;height:calc(76*var(--s));border-radius:18px;border:1.5px solid var(--control);background:var(--surface);text-align:center;font:700 calc(38*var(--s))/1 var(--display);letter-spacing:.02em}
.number-input::placeholder{color:var(--text-3);font-weight:500}
.number-input[aria-invalid=true]{border-color:var(--coral)}
.error{margin:0;display:flex;gap:calc(8*var(--s));align-items:flex-start;justify-content:center;text-align:start;color:var(--coral);font-weight:500;font-size:max(14px,calc(15*var(--s)))}
.error svg{flex:none;margin-top:2px}
.primary{width:100%;min-height:calc(58*var(--s));border:0;border-radius:var(--r-pill);background:var(--pearl);color:var(--ink);font-weight:600;font-size:max(14px,calc(18*var(--s)));cursor:pointer}
.primary:disabled{background:var(--muted);color:var(--text-2);cursor:progress}
/* The bell to touch: the biggest thing they can press, right under what they just read */
.ring{display:flex;align-items:center;justify-content:center;gap:calc(14*var(--s));min-height:calc(76*var(--s));padding:calc(10*var(--s)) calc(20*var(--s));border-radius:calc(28*var(--s));text-align:start}
.ring svg{flex:none;width:calc(30*var(--s));height:calc(30*var(--s));transform-origin:50% 12%}
.ring b{display:block;font:700 max(15px,calc(20*var(--s)))/1.15 var(--display)}
.ring small{display:block;margin-top:2px;font-weight:500;font-size:max(14px,calc(15*var(--s)))}
.link{align-self:center;min-height:44px;border:0;background:none;padding:0 calc(8*var(--s));color:var(--pearl);font-weight:600;text-decoration:underline;text-underline-offset:3px;cursor:pointer}
.pair{display:flex;flex-wrap:wrap;gap:calc(8*var(--s))}
.second{flex:1 1 40%;min-height:max(44px,calc(50*var(--s)));display:flex;align-items:center;justify-content:center;gap:calc(8*var(--s));padding:calc(4*var(--s)) calc(12*var(--s));border:1.5px solid var(--control);border-radius:var(--r-pill);background:none;color:var(--pearl);font-weight:600;font-size:max(14px,calc(16*var(--s)));cursor:pointer}
.second svg{flex:none;width:20px;height:20px}
.links{display:flex;flex-wrap:wrap;justify-content:center;gap:0 calc(10*var(--s))}
.links .link{padding-inline:4px;font-size:max(14px,calc(15*var(--s)))}
.big{margin:0;font:700 calc(88*var(--s))/.9 var(--display);letter-spacing:-.03em;overflow-wrap:anywhere}
.big.long{font-size:calc(58*var(--s))}
.status{margin:0;font:700 calc(30*var(--s))/1.1 var(--display);color:var(--amber-text)}
.queue{margin:calc(6*var(--s)) 0 0;font-weight:600;font-size:max(14px,calc(18*var(--s)))}
.steps{list-style:none;margin:2px 0;padding:0;display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:calc(8*var(--s))}
.steps li{display:grid;gap:calc(8*var(--s));align-content:start;font-size:max(14px,calc(14*var(--s)));line-height:1.25;color:var(--text-2);overflow-wrap:anywhere}
.steps li::before{content:"";height:calc(7*var(--s));border-radius:9px;background:var(--surface);box-shadow:inset 0 0 0 1.5px var(--control)}
.steps .done,.steps .now{color:var(--pearl);font-weight:600}
.steps .done::before{background:var(--pearl);box-shadow:none}
.steps .now::before{background:var(--amber);box-shadow:none}
.card{text-align:start;background:var(--surface);border-radius:var(--r-card);padding:calc(14*var(--s)) calc(16*var(--s));display:flex;gap:calc(14*var(--s));align-items:flex-start}
.card p{margin:0}
.card b{display:block;font:700 max(14px,calc(19*var(--s)))/1.25 var(--display);margin-bottom:4px}
.card span{color:var(--text-2);font-size:max(14px,calc(15*var(--s)))}
.card.recalled{border:1.5px solid var(--amber-text)}
/* Reserved for a future "I'm bored" feature on Preparing (open question 1); empty for now */
.extras[hidden]{display:none}
.ic{flex:none;width:calc(40*var(--s));height:calc(40*var(--s));border-radius:50%;background:var(--raised);display:grid;place-items:center}
.ic.amber{color:var(--amber-text)}
.ic span,.card .ic svg{color:inherit}
.live{margin:0;text-align:center;color:var(--text-3);font-size:max(13.5px,calc(13.5*var(--s)))}
.banner{text-align:start;display:flex;align-items:center;gap:calc(10*var(--s));padding:calc(12*var(--s)) calc(16*var(--s));border-radius:16px;background:var(--surface);border:1.5px solid var(--control);font-weight:600;font-size:max(14px,calc(15*var(--s)))}
.banner small{display:block;font-weight:400;color:var(--text-2);font-size:max(13.5px,calc(13.5*var(--s)))}
.banner svg{flex:none}
/* Visibly older but still readable: every dimmed text stays >= 4.5:1 on Ink (WCAG 1.4.3) */
.dim{opacity:.75}
.loading{margin:0;padding-block:calc(20*var(--s));justify-content:center;display:flex;align-items:center;gap:calc(12*var(--s));color:var(--text-2);font:400 max(14px,calc(17*var(--s)))/1.4 var(--ui)}
.loading .dot{width:calc(12*var(--s));height:calc(12*var(--s));border-radius:50%;background:var(--text-2)}
.badge{align-self:center;width:calc(60*var(--s));height:calc(60*var(--s));border-radius:50%;background:var(--surface);display:grid;place-items:center}
.got{margin:0 0 calc(-8*var(--s));display:flex;align-items:center;justify-content:center;gap:calc(6*var(--s));font-weight:600;font-size:max(14px,calc(15*var(--s)))}
.got svg{stroke-width:3}
.reason{background:var(--surface);border-radius:var(--r-card);padding:calc(14*var(--s)) calc(20*var(--s))}
.reason small{display:block;color:var(--text-3);font-size:max(13px,calc(13*var(--s)))}
.reason b{font-weight:600;font-size:max(14px,calc(18*var(--s)))}
.others{width:100%;min-height:calc(60*var(--s));display:flex;align-items:center;gap:calc(8*var(--s));padding:calc(8*var(--s)) calc(14*var(--s)) calc(8*var(--s)) calc(18*var(--s));border:1.5px solid var(--control);border-radius:20px;background:none;font-weight:600;font-size:max(14px,calc(15*var(--s)));text-align:start;cursor:pointer}
.others span{flex:1}
.others svg{flex:none}
.others b{font:700 max(14px,calc(17*var(--s)))/1 var(--display);padding:calc(7*var(--s)) calc(9*var(--s));border-radius:10px;background:var(--raised);color:var(--amber-text)}
.others .on{background:var(--signal-lime);color:#14161f}
.others .off{color:var(--coral)}
/* Several orders */
.list{display:flex;flex-direction:column;gap:calc(18*var(--s));text-align:start}
.group h2{margin:0 0 calc(10*var(--s));font-weight:600;font-size:max(14px,calc(15*var(--s)));color:var(--text-2)}
.group ul{list-style:none;margin:0;padding:0;display:grid;gap:calc(8*var(--s))}
.group button{width:100%;border:0;text-align:start;cursor:pointer}
.group .ready-tiles{grid-template-columns:1fr 1fr}
.ready-tiles li:only-child{grid-column:1/-1}
.ready-tile{min-height:calc(124*var(--s));padding:calc(14*var(--s)) calc(18*var(--s)) calc(16*var(--s));border-radius:24px;background:var(--signal-lime);color:#14161f}
.ready-tile strong{display:block;font:700 calc(54*var(--s))/1 var(--display);letter-spacing:-.03em;overflow-wrap:anywhere}
.ready-tile span{margin-top:calc(8*var(--s));display:flex;justify-content:space-between;align-items:center;gap:calc(6*var(--s));font-weight:600;font-size:max(14px,calc(15*var(--s)))}
.ready-tiles li:only-child strong{font-size:calc(82*var(--s))}
.line{min-height:calc(64*var(--s));display:flex;align-items:center;gap:calc(14*var(--s));padding:calc(8*var(--s)) calc(16*var(--s)) calc(8*var(--s)) calc(20*var(--s));border-radius:20px;background:var(--surface);color:var(--pearl)}
.line strong{flex:1;font:700 calc(30*var(--s))/1 var(--display);color:var(--amber-text)}
.line em{font-style:normal;font-weight:600;font-size:max(14px,calc(15*var(--s)));color:var(--coral)}
.mine{margin:0;font-weight:400}
.mine small{display:block;color:var(--text-2);font-size:max(14px,calc(15*var(--s)))}
.mine .big{display:block;font-size:calc(116*var(--s))}
.show .big{font-size:calc(138*var(--s));line-height:.86}
.show .title{display:block;margin-top:calc(14*var(--s))}
.sound-line{margin:calc(4*var(--s)) 0 0;display:flex;align-items:center;justify-content:center;gap:calc(10*var(--s));min-height:calc(56*var(--s));padding:calc(8*var(--s)) calc(14*var(--s));border-radius:20px;background:var(--surface);font-weight:600;font-size:max(14px,calc(15*var(--s)));text-align:start}
.sound-line svg{flex:none;width:calc(22*var(--s));height:calc(22*var(--s))}
.picks{list-style:none;margin:0;padding:0;display:grid;gap:calc(12*var(--s))}
.pick{width:100%;min-height:calc(96*var(--s));border:0;border-radius:26px;background:var(--raised);color:var(--pearl);font:700 calc(64*var(--s))/1 var(--display);letter-spacing:-.03em;padding:calc(14*var(--s));cursor:pointer}
.picks li:first-child .pick{background:var(--pearl);color:var(--ink)}
.share-code{align-self:center;width:calc(220*var(--s));height:auto;border-radius:20px}
a.primary{display:flex;align-items:center;justify-content:center;gap:calc(10*var(--s));padding:calc(8*var(--s)) calc(20*var(--s));text-align:center;text-decoration:none}
a.primary svg{flex:none}
.follow{margin:calc(4*var(--s)) 0 calc(-6*var(--s));font-weight:600;font-size:max(14px,calc(15*var(--s)))}
.social{list-style:none;margin:0;padding:0;display:grid;grid-template-columns:repeat(auto-fit,minmax(60px,1fr));gap:calc(8*var(--s))}
.tile{min-height:calc(64*var(--s));border-radius:16px;background:var(--surface);color:var(--pearl);text-decoration:none;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:calc(4*var(--s));padding:calc(8*var(--s)) 2px;font-weight:500;font-size:max(12px,calc(12*var(--s)));line-height:1.2;text-align:center;overflow-wrap:anywhere}
.tile svg{flex:none}
.stars{border:0;margin:0;padding:0;min-width:0}
.stars legend{width:100%;margin:calc(-8*var(--s)) 0 calc(8*var(--s));padding:0;color:var(--text-2);font-size:max(14px,calc(17*var(--s)))}
.stars .row{display:flex;justify-content:center;gap:calc(4*var(--s))}
.stars label{position:relative;width:max(44px,calc(52*var(--s)));height:max(44px,calc(52*var(--s)));display:grid;place-items:center;color:var(--text-3);border-radius:12px;cursor:pointer}
.stars label svg{width:calc(38*var(--s));height:calc(38*var(--s))}
.stars label.on{color:var(--pearl)}
/* Unchosen stars are outlines (>= 3:1 on Ink, WCAG 1.4.11); chosen ones are filled */
.stars label.on path,a.primary path{fill:currentColor}
.stars input{position:absolute;inset:0;width:100%;height:100%;margin:0;opacity:0;cursor:pointer}
.stars label:has(input:focus-visible){outline:3px solid var(--pearl);outline-offset:2px}
.scale{display:flex;justify-content:space-between;max-width:276px;margin:2px auto 0;color:var(--text-3);font-size:max(13px,calc(13*var(--s)))}
.saved{margin:calc(10*var(--s)) 0 0;color:var(--text-2);font-size:max(14px,calc(15*var(--s)))}
.stars .error{margin-block-start:calc(10*var(--s))}
.powered{margin:0;display:flex;align-items:center;justify-content:center;gap:6px;color:var(--text-3);font-size:13px}
.mark{display:inline-flex;align-items:baseline;font:700 15px/1 var(--display);letter-spacing:-.01em;color:var(--text-2)}
.mark .o{display:inline-block;width:.72em;height:.72em;border-radius:50%;border:.115em solid var(--text-2);margin:0 .035em}
.mark .o:first-child{margin-inline-start:0}
.mark .o.ready{background:var(--signal-lime);border-color:var(--signal-lime)}
/* READY: the whole screen is lime (the only meaning lime ever has) */
.screen.ready{background:var(--signal-lime);color:var(--ink);max-width:none;padding:0 calc(24*var(--s)) max(calc(24*var(--s)),env(safe-area-inset-bottom,0px));gap:calc(12*var(--s))}
.screen.ready>*{width:100%;max-width:432px;margin-inline:auto}
.ready .top{padding-inline:0}
.ready .icon-btn{background:var(--ink);color:var(--signal-lime)}
.ready .logo{background:rgb(20 22 31/.12);color:var(--ink)}
.ready .banner{background:var(--ink);color:var(--pearl)}
.ready .body{flex:1;display:flex;flex-direction:column;align-items:center;justify-content:space-evenly;gap:calc(8*var(--s));text-align:center}
.check-circle{flex:none;width:calc(112*var(--s));height:calc(112*var(--s));border-radius:50%;background:var(--ink);color:var(--signal-lime);display:grid;place-items:center}
.ready-title{margin:0;font:700 calc(36*var(--s))/1.04 var(--display);letter-spacing:-.02em;overflow-wrap:anywhere;text-wrap:balance}
.ready-number{margin:0;font:700 calc(140*var(--s))/.86 var(--display);letter-spacing:-.03em;overflow-wrap:anywhere}
.ready-number.long{font-size:calc(76*var(--s))}
.pickup{margin:0;display:flex;align-items:center;justify-content:center;gap:calc(8*var(--s));font-weight:600;font-size:max(14px,calc(18*var(--s)))}
.pickup svg{flex:none}
.coming{width:100%;min-height:calc(64*var(--s));border:0;border-radius:var(--r-pill);background:var(--ink);color:var(--signal-lime);font:700 max(14px,calc(20*var(--s))) var(--display);cursor:pointer}
.coming:disabled{opacity:.7;cursor:progress}
.ready :where(button):focus-visible{outline-color:var(--ink)}
.error.on-lime{color:var(--ink);justify-content:center}
.ink-card{display:flex;gap:calc(14*var(--s));align-items:center;background:var(--ink);color:var(--pearl);border-radius:var(--r-card);padding:calc(18*var(--s)) calc(20*var(--s))}
.ink-card svg{flex:none;color:var(--signal-lime)}
.ink-card p{margin:0}
.ink-card b{display:block;font:700 max(14px,calc(19*var(--s)))/1.25 var(--display)}
.ink-card span{color:var(--text-card);font-size:max(14px,calc(15*var(--s)))}
.takeover{position:fixed;top:50%;inset-inline-start:50%;width:300vmax;height:300vmax;border-radius:50%;background:var(--signal-lime);z-index:10;pointer-events:none}
/* Light mode follows the phone (docs/design/light-mode.html): Ink and Pearl trade places. READY
   keeps the dark theme's colours, so that screen is the same in both modes. */
@media (prefers-color-scheme:light){
:root{${themeVars(lightTheme)};color-scheme:light}
.screen.ready{${themeVars(darkTheme)}}
.card:not(.recalled),.reason,.tile,.badge,.line,.sound-line{box-shadow:inset 0 0 0 1.5px var(--divider)}
.mark .o.ready{border-color:var(--pearl)}
.steps .now::before{box-shadow:inset 0 0 0 1.5px var(--pearl)}
/* Faded text still has to reach 4.5:1 on Pearl */
.dim{opacity:.92}
}
/* A phone on its side: the shop beside the words, not above them */
@media (orientation:landscape) and (max-height:500px){
:root{--s:clamp(.8px,100dvh/520,1px)}
.screen:not(.ready){flex-direction:row;max-width:none}
.stage{flex:1 1 42%}
.art{position:sticky;top:0;height:100dvh;margin-top:-60px}
.panel{flex:1 1 58%;margin:0;margin-inline-start:-28px;border-radius:0;border-start-start-radius:32px;border-end-start-radius:32px;justify-content:center}
.stage .top{padding-inline-end:44px}
.pick{min-height:64px;font-size:44px;padding:8px}
.check-circle{display:none}
}
[data-resume] .when-new,:root:not([data-resume]) .when-resume{display:none}
@media (prefers-reduced-motion:no-preference){
button{transition:transform ${motion.micro.durationMs}ms ${motion.micro.easing}}
button:active:not(:disabled){transform:scale(.97)}
/* It rings for under five seconds, then keeps still (WCAG 2.2.2); on Preparing the dish moves */
.screen:not(.going) .ring svg{animation:ring 1.5s ease-in-out 600ms 3}
/* The kitchen is at work: the dish in the window moves, on every phone alike */
.going .dish-moving *{animation-delay:calc(var(--wait-phase,0ms) + var(--late,0ms));animation-iteration-count:infinite;animation-timing-function:ease-in-out}
.dish-d1{--late:150ms}.dish-d2{--late:300ms}.dish-d3{--late:450ms}
.going .dish-moving .dish-turn{animation-name:dish-turn;animation-duration:${dishLoopsMs.turn}ms}
.going .dish-moving .dish-lick{animation-name:dish-lick;animation-duration:${dishLoopsMs.lick}ms}
.going .dish-moving .dish-place{animation-name:dish-place;animation-duration:${dishLoopsMs.place}ms;animation-timing-function:cubic-bezier(.5,0,.2,1)}
.going .dish-moving .dish-rise{animation-name:dish-rise;animation-duration:${dishLoopsMs.rise}ms;animation-timing-function:ease-out}
.going .dish-moving .dish-spin{animation-name:dish-spin;animation-duration:${dishLoopsMs.spin}ms;animation-timing-function:linear}
.thanks.rise{animation:rise ${motion.reveal.durationMs}ms ${motion.reveal.easing} 500ms both}
.ready-number.land{animation:land ${motion.bounce.durationMs}ms ${motion.bounce.easing} 120ms both}
}
@keyframes dish-turn{50%{transform:scaleX(.86) skewY(-2deg)}}
@keyframes dish-lick{50%{transform:scaleY(.72)}}
@keyframes dish-place{35%{transform:translateY(-22px)}75%{transform:none}}
@keyframes dish-rise{50%{transform:translateY(-14px);opacity:0}51%{transform:translateY(8px);opacity:0}}
@keyframes dish-spin{to{transform:rotate(360deg)}}
@keyframes ring{0%,60%,to{transform:none}10%{transform:rotate(16deg)}20%{transform:rotate(-14deg)}30%{transform:rotate(10deg)}40%{transform:rotate(-7deg)}50%{transform:rotate(3deg)}}
@keyframes rise{from{opacity:0;transform:translateY(8px)}to{opacity:1;transform:none}}
@keyframes land{from{transform:scale(.85);opacity:0}to{transform:none;opacity:1}}
`;
