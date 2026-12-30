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
/* Their own shop fills the top of the phone, right under its clock; the panel under it says one
   thing. The shop takes what the words leave, never less than a third of the room. */
#app,.screen{min-height:100dvh}
.screen{max-width:480px;margin-inline:auto;display:flex;flex-direction:column}
.stage{position:relative;flex:1 0 212px;background:var(--shop-card,var(--surface))}
.art{position:absolute;inset:0;overflow:hidden}
.art>svg{position:absolute;display:block}
.street{inset:0;width:100%;height:100%}
.shop{inset-inline:3%;bottom:28px;width:94%;height:calc(100% - 84px - env(safe-area-inset-top,0px));overflow:visible}
.art text{font-family:var(--display);font-weight:700}
.dish{overflow:visible}
.dish *{transform-box:fill-box}
.dish-turn,.dish-spin{transform-origin:50% 50%}
.dish-lick{transform-origin:50% 100%}
.panel{position:relative;margin-top:-28px;padding:24px 24px max(20px,env(safe-area-inset-bottom,0px));border-radius:32px 32px 0 0;background:var(--ink);display:flex;flex-direction:column;gap:14px;text-align:center}
.top{position:relative;z-index:2;display:flex;align-items:center;gap:12px;min-height:44px;padding:max(16px,env(safe-area-inset-top,0px)) 16px 0}
.flip:dir(rtl){transform:scaleX(-1)}
.ends{display:flex;align-items:center;gap:8px;flex:none;margin-inline-start:auto}
.rest{display:flex;align-items:center;gap:12px;min-width:0}
.rest b{font:700 18px/1.2 var(--display);overflow-wrap:anywhere}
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
.foot{display:flex;flex-direction:column;gap:8px}
.title{margin:0;font:700 32px/1.08 var(--display);letter-spacing:-.02em;overflow-wrap:anywhere;text-wrap:balance}
.lede{margin:-6px 0 0;color:var(--text-2);font-size:17px}
.connect{display:flex;flex-direction:column;gap:12px}
.connect label{font-weight:600;font-size:15px}
.number-input{width:100%;height:76px;border-radius:18px;border:1.5px solid var(--control);background:var(--surface);text-align:center;font:700 38px/1 var(--display);letter-spacing:.02em}
.number-input::placeholder{color:var(--text-3);font-weight:500}
.number-input[aria-invalid=true]{border-color:var(--coral)}
.error{margin:0;display:flex;gap:8px;align-items:flex-start;justify-content:center;text-align:start;color:var(--coral);font-weight:500;font-size:15px}
.error svg{flex:none;margin-top:2px}
.primary{width:100%;min-height:58px;border:0;border-radius:var(--r-pill);background:var(--pearl);color:var(--ink);font-weight:600;font-size:18px;cursor:pointer}
.primary:disabled{background:var(--muted);color:var(--text-2);cursor:progress}
.link{align-self:center;min-height:44px;border:0;background:none;padding:0 8px;color:var(--pearl);font-weight:600;text-decoration:underline;text-underline-offset:3px;cursor:pointer}
.links{display:flex;flex-wrap:wrap;justify-content:center;gap:0 14px}
.big{margin:0;font:700 clamp(72px,24vw,96px)/.9 var(--display);letter-spacing:-.03em;overflow-wrap:anywhere}
.big.long{font-size:clamp(48px,16vw,64px)}
.status{margin:0;font:700 30px/1.1 var(--display);color:var(--amber-text)}
.queue{margin:6px 0 0;font-weight:600;font-size:18px}
.steps{list-style:none;margin:2px 0;padding:0;display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:8px}
.steps li{display:grid;gap:8px;align-content:start;font-size:14px;line-height:1.25;color:var(--text-2);overflow-wrap:anywhere}
.steps li::before{content:"";height:7px;border-radius:9px;background:var(--surface);box-shadow:inset 0 0 0 1.5px var(--control)}
.steps .done,.steps .now{color:var(--pearl);font-weight:600}
.steps .done::before{background:var(--pearl);box-shadow:none}
.steps .now::before{background:var(--amber);box-shadow:none}
.card{text-align:start;background:var(--surface);border-radius:var(--r-card);padding:14px 16px;display:flex;gap:14px;align-items:flex-start}
.card p{margin:0}
.card b{display:block;font:700 19px/1.25 var(--display);margin-bottom:4px}
.card span{color:var(--text-2);font-size:15px}
.card.recalled{border:1.5px solid var(--amber-text)}
/* Reserved for a future "I'm bored" feature on Preparing (open question 1); empty for now */
.extras[hidden]{display:none}
.ic{flex:none;width:40px;height:40px;border-radius:50%;background:var(--raised);display:grid;place-items:center}
.ic.amber{color:var(--amber-text)}
.ic span,.card .ic svg{color:inherit}
.live{margin:0;text-align:center;color:var(--text-3);font-size:13.5px}
.banner{text-align:start;display:flex;align-items:center;gap:10px;padding:12px 16px;border-radius:16px;background:var(--surface);border:1.5px solid var(--control);font-weight:600;font-size:15px}
.banner small{display:block;font-weight:400;color:var(--text-2);font-size:13.5px}
.banner svg{flex:none}
/* Visibly older but still readable: every dimmed text stays >= 4.5:1 on Ink (WCAG 1.4.3) */
.dim{opacity:.75}
.loading{margin:0;padding-block:20px;justify-content:center;display:flex;align-items:center;gap:12px;color:var(--text-2);font:400 17px/1.4 var(--ui)}
.loading .dot{width:12px;height:12px;border-radius:50%;background:var(--text-2)}
.badge{align-self:center;width:60px;height:60px;border-radius:50%;background:var(--surface);display:grid;place-items:center}
.got{margin:0 0 -8px;display:flex;align-items:center;justify-content:center;gap:6px;font-weight:600;font-size:15px}
.got svg{stroke-width:3}
.reason{background:var(--surface);border-radius:var(--r-card);padding:14px 20px}
.reason small{display:block;color:var(--text-3);font-size:13px}
.reason b{font-weight:600;font-size:18px}
.others{width:100%;min-height:60px;display:flex;align-items:center;gap:8px;padding:8px 14px 8px 18px;border:1.5px solid var(--control);border-radius:20px;background:none;font-weight:600;font-size:15px;text-align:start;cursor:pointer}
.others span{flex:1}
.others svg{flex:none}
.others b{font:700 17px/1 var(--display);padding:7px 9px;border-radius:10px;background:var(--raised);color:var(--amber-text)}
.others .on{background:var(--signal-lime);color:#14161f}
.others .off{color:var(--coral)}
/* Several orders */
.list{display:flex;flex-direction:column;gap:18px;text-align:start}
.group h2{margin:0 0 10px;font-weight:600;font-size:15px;color:var(--text-2)}
.group ul{list-style:none;margin:0;padding:0;display:grid;gap:8px}
.group button{width:100%;border:0;text-align:start;cursor:pointer}
.group .ready-tiles{grid-template-columns:1fr 1fr}
.ready-tiles li:only-child{grid-column:1/-1}
.ready-tile{min-height:124px;padding:14px 18px 16px;border-radius:24px;background:var(--signal-lime);color:#14161f}
.ready-tile strong{display:block;font:700 54px/1 var(--display);letter-spacing:-.03em;overflow-wrap:anywhere}
.ready-tile span{margin-top:8px;display:flex;justify-content:space-between;align-items:center;gap:6px;font-weight:600;font-size:15px}
.ready-tiles li:only-child strong{font-size:82px}
.line{min-height:64px;display:flex;align-items:center;gap:14px;padding:8px 16px 8px 20px;border-radius:20px;background:var(--surface);color:var(--pearl)}
.line strong{flex:1;font:700 30px/1 var(--display);color:var(--amber-text)}
.line em{font-style:normal;font-weight:600;font-size:15px;color:var(--coral)}
.mine{margin:0;font-weight:400}
.mine small{display:block;color:var(--text-2);font-size:15px}
.mine .big{display:block;font-size:clamp(76px,31vw,124px)}
.show .big{font-size:clamp(96px,min(35vw,22dvh),148px);line-height:.86}
.show .title{display:block;margin-top:14px}
.sound-line{margin:4px 0 0;display:flex;align-items:center;justify-content:center;gap:10px;min-height:56px;padding:8px 14px;border-radius:20px;background:var(--surface);font-weight:600;font-size:15px;text-align:start}
.sound-line svg{flex:none;width:22px;height:22px}
.picks{list-style:none;margin:0;padding:0;display:grid;gap:12px}
.pick{width:100%;min-height:96px;border:0;border-radius:26px;background:var(--raised);color:var(--pearl);font:700 64px/1 var(--display);letter-spacing:-.03em;padding:14px;cursor:pointer}
.picks li:first-child .pick{background:var(--pearl);color:var(--ink)}
.share-code{align-self:center;width:min(220px,56vw,32dvh);height:auto;border-radius:20px}
a.primary{display:flex;align-items:center;justify-content:center;gap:10px;padding:8px 20px;text-align:center;text-decoration:none}
a.primary svg{flex:none}
.follow{margin:4px 0 -6px;font-weight:600;font-size:15px}
.social{list-style:none;margin:0;padding:0;display:grid;grid-template-columns:repeat(auto-fit,minmax(60px,1fr));gap:8px}
.tile{min-height:64px;border-radius:16px;background:var(--surface);color:var(--pearl);text-decoration:none;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:4px;padding:8px 2px;font-weight:500;font-size:12px;line-height:1.2;text-align:center;overflow-wrap:anywhere}
.tile svg{flex:none}
.stars{border:0;margin:0;padding:0;min-width:0}
.stars legend{width:100%;margin:-8px 0 8px;padding:0;color:var(--text-2);font-size:17px}
.stars .row{display:flex;justify-content:center;gap:4px}
.stars label{position:relative;width:52px;height:52px;display:grid;place-items:center;color:var(--text-3);border-radius:12px;cursor:pointer}
.stars label svg{width:38px;height:38px}
.stars label.on{color:var(--pearl)}
/* Unchosen stars are outlines (>= 3:1 on Ink, WCAG 1.4.11); chosen ones are filled */
.stars label.on path,a.primary path{fill:currentColor}
.stars input{position:absolute;inset:0;width:100%;height:100%;margin:0;opacity:0;cursor:pointer}
.stars label:has(input:focus-visible){outline:3px solid var(--pearl);outline-offset:2px}
.scale{display:flex;justify-content:space-between;max-width:276px;margin:2px auto 0;color:var(--text-3);font-size:13px}
.saved{margin:10px 0 0;color:var(--text-2);font-size:15px}
.stars .error{margin-block-start:10px}
.powered{margin:0;display:flex;align-items:center;justify-content:center;gap:6px;color:var(--text-3);font-size:13px}
.mark{display:inline-flex;align-items:baseline;font:700 15px/1 var(--display);letter-spacing:-.01em;color:var(--text-2)}
.mark .o{display:inline-block;width:.72em;height:.72em;border-radius:50%;border:.115em solid var(--text-2);margin:0 .035em}
.mark .o:first-child{margin-inline-start:0}
.mark .o.ready{background:var(--signal-lime);border-color:var(--signal-lime)}
/* READY: the whole screen is lime (the only meaning lime ever has) */
.screen.ready{background:var(--signal-lime);color:var(--ink);max-width:none;padding:0 24px max(24px,env(safe-area-inset-bottom,0px));gap:12px}
.screen.ready>*{width:100%;max-width:432px;margin-inline:auto}
.ready .top{padding-inline:0}
.ready .icon-btn{background:var(--ink);color:var(--signal-lime)}
.ready .logo{background:rgb(20 22 31/.12);color:var(--ink)}
.ready .banner{background:var(--ink);color:var(--pearl)}
.ready .body{flex:1;display:flex;flex-direction:column;align-items:center;justify-content:space-evenly;gap:8px;text-align:center}
.plate{flex:none;width:clamp(104px,27dvh,230px);aspect-ratio:1;border-radius:50%;background:var(--shop-plate);display:grid;place-items:center}
.plate svg{width:73%;height:auto}
.ready-title{margin:0;font:700 36px/1.04 var(--display);letter-spacing:-.02em;overflow-wrap:anywhere;text-wrap:balance}
.ready-number{margin:0;font:700 clamp(96px,min(38vw,21dvh),150px)/.86 var(--display);letter-spacing:-.03em;overflow-wrap:anywhere}
.ready-number.long{font-size:clamp(56px,20vw,80px)}
.pickup{margin:0;display:flex;align-items:center;justify-content:center;gap:8px;font-weight:600;font-size:18px}
.pickup svg{flex:none}
.coming{width:100%;min-height:64px;border:0;border-radius:var(--r-pill);background:var(--ink);color:var(--signal-lime);font:700 20px var(--display);cursor:pointer}
.coming:disabled{opacity:.7;cursor:progress}
.ready :where(button):focus-visible{outline-color:var(--ink)}
.error.on-lime{color:var(--ink);justify-content:center}
.ink-card{display:flex;gap:14px;align-items:center;background:var(--ink);color:var(--pearl);border-radius:var(--r-card);padding:18px 20px}
.ink-card svg{flex:none;color:var(--signal-lime)}
.ink-card p{margin:0}
.ink-card b{display:block;font:700 19px/1.25 var(--display)}
.ink-card span{color:var(--text-card);font-size:15px}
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
/* Short phones: the button people need stays within reach (docs/ux.md §6) */
@media (max-height:760px){
.stage{flex-basis:182px}
.shop{height:calc(100% - 66px - env(safe-area-inset-top,0px))}
.panel{padding-block:18px 14px;gap:10px}
.panel>.big{font-size:clamp(56px,18vw,72px)}
.title{font-size:28px}
.status{font-size:26px}
}
@media (max-height:600px){
.stage{flex-basis:160px}
.show .big{font-size:88px}
.show .title{margin-top:8px}
.plate{width:112px}
}
/* A phone on its side: the shop beside the words, not above them */
@media (orientation:landscape) and (max-height:500px){
.screen:not(.ready){flex-direction:row;max-width:none}
.stage{flex:1 1 42%}
.art{position:sticky;top:0;height:100dvh;margin-top:-60px}
.panel{flex:1 1 58%;margin:0;margin-inline-start:-28px;border-radius:0;border-start-start-radius:32px;border-end-start-radius:32px;justify-content:center}
.stage .top{padding-inline-end:44px}
.show .big{font-size:96px}
.plate{display:none}
}
[data-resume] .when-new,:root:not([data-resume]) .when-resume{display:none}
@media (prefers-reduced-motion:no-preference){
button{transition:transform ${motion.micro.durationMs}ms ${motion.micro.easing}}
button:active:not(:disabled){transform:scale(.97)}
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
@keyframes rise{from{opacity:0;transform:translateY(8px)}to{opacity:1;transform:none}}
@keyframes land{from{transform:scale(.85);opacity:0}to{transform:none;opacity:1}}
`;
