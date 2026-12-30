// Styles of the customer page (docs/design.md "Customer screens"), inlined in the page. Colours
// come from the shared tokens as CSS variables. Lime appears only on the READY screen, the
// "I'm coming" button and the logo's last O (CLAUDE.md rule 8). Logical properties only, so
// Arabic works (rule 5). Motion: transform and opacity only, off with reduced motion (rule 7).
import {
  darkTheme,
  fonts,
  lightTheme,
  motion,
  waitingLoopsMs,
  type ThemeToken,
} from "@ordorago/shared/tokens";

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
#app{min-height:100dvh}
.screen{min-height:100dvh;max-width:480px;margin-inline:auto;padding:32px 24px 28px;display:flex;flex-direction:column;gap:20px}
.top{display:flex;align-items:center;justify-content:space-between;gap:12px;min-height:44px}
.top.has-back{justify-content:flex-start}
.has-back .logo{display:none}
.has-back .rest+*{margin-inline-start:auto}
.flip:dir(rtl){transform:scaleX(-1)}
.ends{display:flex;align-items:center;gap:8px;flex:none}
.rest{display:flex;align-items:center;gap:12px;min-width:0}
.rest b{font:700 18px/1.2 var(--display);overflow-wrap:anywhere}
.logo{flex:none;width:44px;height:44px;border-radius:50%;background:var(--raised);display:grid;place-items:center;font:700 17px var(--display);object-fit:cover}
.icon-btn{flex:none;display:grid;place-items:center;width:44px;height:44px;border-radius:50%;border:0;background:var(--surface);color:var(--pearl);cursor:pointer}
.langs{display:flex;align-items:center;gap:6px;color:var(--text-2)}
.lang{display:grid;place-items:center;min-width:44px;height:44px;padding-inline:10px;border-radius:var(--r-pill);border:1.5px solid var(--control);color:var(--pearl);text-decoration:none;font:600 13px/1 var(--ui);letter-spacing:.04em}
.lang[aria-current]{background:var(--pearl);color:var(--ink);border-color:var(--pearl)}
details.langs{position:relative;display:block}
.langs summary{display:flex;align-items:center;gap:6px;height:44px;padding-inline:12px;border-radius:var(--r-pill);border:1.5px solid var(--control);color:var(--pearl);font:600 13px/1 var(--ui);letter-spacing:.04em;cursor:pointer;list-style:none}
.langs summary::-webkit-details-marker{display:none}
.langs-menu{position:absolute;z-index:5;inset-inline-end:0;top:52px;display:grid;gap:2px;width:220px;max-height:min(340px,60dvh);overflow-y:auto;overscroll-behavior:contain;padding:6px;border-radius:20px;background:var(--surface)}
.langs-menu a{display:flex;align-items:center;min-height:48px;padding-inline:14px;border-radius:14px;color:var(--pearl);text-decoration:none;font-weight:500}
.langs-menu a[aria-current]{background:var(--ink)}
.body{flex:1;display:flex;flex-direction:column;gap:20px;justify-content:center}
.body.spread{justify-content:space-between}
.body.center{align-items:center;text-align:center}
.foot{display:flex;flex-direction:column;gap:12px}
.title{margin:0;font:700 38px/1.08 var(--display);letter-spacing:-.01em;overflow-wrap:anywhere}
.lede{margin:0;color:var(--text-2);font-size:17px}
.connect{display:flex;flex-direction:column;gap:12px;margin-top:8px}
.connect label{font-weight:600;font-size:15px}
.number-input{width:100%;height:76px;border-radius:18px;border:1.5px solid var(--control);background:var(--surface);text-align:center;font:700 38px/1 var(--display);letter-spacing:.02em}
.number-input::placeholder{color:var(--text-3);font-weight:500}
.number-input[aria-invalid=true]{border-color:var(--coral)}
.error{margin:0;display:flex;gap:8px;align-items:flex-start;color:var(--coral);font-weight:500;font-size:15px}
.error svg{flex:none;margin-top:2px}
.primary{width:100%;min-height:58px;border:0;border-radius:var(--r-pill);background:var(--pearl);color:var(--ink);font-weight:600;font-size:18px;cursor:pointer}
.primary:disabled{background:var(--muted);color:var(--text-2);cursor:progress}
.link{align-self:center;min-height:44px;border:0;background:none;padding:0 8px;color:var(--pearl);font-weight:600;text-decoration:underline;text-underline-offset:3px;cursor:pointer}
.numblock{text-align:center;display:flex;flex-direction:column;align-items:center}
.numblock small{color:var(--text-2);font-size:15px}
.big{font:700 clamp(64px,26vw,96px)/1 var(--display);letter-spacing:.01em;margin:4px 0;overflow-wrap:anywhere}
.status{margin:0;display:flex;align-items:center;justify-content:center;gap:12px;font:700 26px/1.2 var(--display);color:var(--amber-text)}
.scene{display:grid;place-items:center;margin-block:-8px}
.scene svg{width:auto;height:clamp(88px,19vh,160px);overflow:visible}
.scene *{transform-box:fill-box;transform-origin:center}
.scene .ln{fill:none;stroke:var(--pearl);stroke-width:7;stroke-linecap:round;stroke-linejoin:round}
.scene .am{fill:var(--amber)}
.scene .so{fill:var(--pearl)}
.scene .rg{fill:none;stroke:var(--pearl);stroke-width:7}
.scene .sh{fill:#000;opacity:.22}
.scene .st path{fill:none;stroke:var(--amber-text);stroke-width:7;stroke-linecap:round}
.scene .st{opacity:.9}
.scene .pan{transform-origin:15% 50%}
.scene .ball{transform-origin:50% 100%}
.scene .lid{transform-origin:50% 100%}
.queue{margin:6px 0 0;text-align:center;font-weight:600;font-size:18px}
.steps{list-style:none;margin:0;padding:0;display:flex;flex-direction:column;gap:10px}
.steps li{display:flex;align-items:center;gap:12px;font-size:15px;color:var(--text-2)}
.steps i{width:14px;height:14px;border-radius:50%;border:2.5px solid var(--muted);flex:none}
.steps .done{color:var(--pearl)}
.steps .done i{background:var(--pearl);border-color:var(--pearl)}
.steps .now{color:var(--pearl);font-weight:600}
.steps .now i{background:var(--amber);border-color:var(--amber)}
.steps em{font-style:normal;margin-inline-start:auto;font-size:13px;color:var(--amber-text);font-weight:600}
.card{background:var(--surface);border-radius:var(--r-card);padding:18px 20px;display:flex;gap:14px;align-items:flex-start}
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
.banner{display:flex;align-items:center;gap:10px;padding:12px 16px;border-radius:16px;background:var(--surface);border:1.5px solid var(--control);font-weight:600;font-size:15px}
.banner small{display:block;font-weight:400;color:var(--text-2);font-size:13.5px}
.banner svg{flex:none}
/* Visibly older but still readable: every dimmed text stays >= 4.5:1 on Ink (WCAG 1.4.3) */
.dim{opacity:.75}
.loading{margin:0;display:flex;align-items:center;gap:12px;color:var(--text-2);font:400 17px/1.4 var(--ui)}
.loading .dot{width:12px;height:12px;border-radius:50%;background:var(--text-2)}
.end{justify-content:center}
.badge{width:72px;height:72px;border-radius:50%;background:var(--surface);display:grid;place-items:center}
.end-title{margin:0;font:700 34px/1.1 var(--display);overflow-wrap:anywhere}
.end .lede{margin-top:10px}
.reason{background:var(--surface);border-radius:var(--r-card);padding:16px 20px}
.reason small{display:block;color:var(--text-3);font-size:13px}
.reason b{font-weight:600;font-size:18px}
/* After collecting (docs/design/app-first-screen.html): one question under the food, then thank
   you. Pearl on Ink only: lime means READY (rule 8). */
.past{position:relative;isolation:isolate}
.photo{position:absolute;z-index:-1;inset:0 0 auto;height:min(52%,460px);background:var(--surface) url(/customer/table.webp) 50%/cover;-webkit-mask-image:linear-gradient(#000 45%,transparent);mask-image:linear-gradient(#000 45%,transparent)}
@media (min-width:481px){.photo{top:20px;border-radius:28px}}
.after .photo{height:min(66%,560px)}
.past .rest,.past .icon-btn{background:color-mix(in srgb,var(--ink) 84%,transparent)}
.past .rest{border-radius:var(--r-pill);padding:6px;padding-inline-end:18px}
.past .has-back .rest{padding:10px 18px}
.past .body{justify-content:flex-end;gap:14px;padding-block-start:150px}
.past .end-title{font-size:38px}
.got{margin:0;display:flex;align-items:center;gap:9px;font-weight:600;font-size:17px}
.got i{width:28px;height:28px;border-radius:50%;background:var(--pearl);color:var(--ink);display:grid;place-items:center}
.got svg{stroke-width:3.4}
.thanks{display:flex;flex-direction:column;gap:12px;margin-block-start:4px;padding:20px 20px 8px;border-radius:28px;background:var(--surface)}
.quiet{color:var(--text-2);text-decoration:none}
.others{width:100%;min-height:60px;display:flex;align-items:center;gap:8px;padding:8px 14px 8px 18px;border:1.5px solid var(--control);border-radius:20px;background:none;font-weight:600;font-size:15px;text-align:start;cursor:pointer}
.others span{flex:1}
.others svg{flex:none}
.others b{font:700 17px/1 var(--display);padding:7px 9px;border-radius:10px;background:var(--raised);color:var(--amber-text)}
.others .on{background:var(--signal-lime);color:#14161f}
.others .off{color:var(--coral)}
/* Several orders */
.list{justify-content:flex-start;gap:18px}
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
.duo{display:grid;grid-auto-flow:column;grid-auto-columns:1fr;gap:8px}
.duo .tile{border:0;font:600 14px/1.2 var(--ui);cursor:pointer}
.duo .tile:only-child{flex-direction:row;gap:10px;font-size:16px}
.thanks h2,.stars legend{margin:0;padding:0;font:700 22px/1.2 var(--display)}
.thanks>p{margin:0;color:var(--text-2);font-size:15px}
.mine{margin:0;font-weight:400}
.mine small{display:block}
.mine .big{display:block;letter-spacing:-.02em;font-size:clamp(76px,31vw,124px)}
.show{text-align:center}
.show .big{font-size:clamp(72px,min(46vw,26vh),200px);line-height:1}
.show .title{display:block;margin-top:min(16px,2vh)}
.show+.lede{text-align:center}
.sound-line{margin:0;display:flex;align-items:center;justify-content:center;gap:10px;min-height:52px;color:var(--text-2);text-align:start}
.sound-line svg{flex:none;width:22px;height:22px}
.picks{list-style:none;margin:0;padding:0;display:grid;gap:12px}
.pick{width:100%;min-height:96px;border:0;border-radius:26px;background:var(--raised);color:var(--pearl);font:700 64px/1 var(--display);letter-spacing:-.03em;padding:14px;cursor:pointer}
.picks li:first-child .pick{background:var(--pearl);color:var(--ink)}
.share-code{width:min(240px,62vw,38vh);height:auto;border-radius:20px}
a.primary{display:flex;align-items:center;justify-content:center;gap:10px;padding:8px 20px;text-align:center;text-decoration:none}
a.primary svg{flex:none}
.follow{margin:6px 0 0;font-weight:600;font-size:15px}
.social{list-style:none;margin:0;padding:0;display:grid;grid-template-columns:repeat(auto-fit,minmax(72px,1fr));gap:8px}
.tile{min-height:64px;border-radius:16px;background:var(--surface);color:var(--pearl);text-decoration:none;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:4px;padding:8px 4px;font-weight:500;font-size:13px;line-height:1.2;text-align:center;overflow-wrap:anywhere}
.tile svg{flex:none}
.stars{border:0;margin:0;padding:0;min-width:0}
.stars legend{margin-block-end:10px}
.stars .row{display:flex;gap:4px}
.stars label{position:relative;width:52px;height:52px;display:grid;place-items:center;color:var(--text-3);border-radius:12px;cursor:pointer}
.stars label svg{width:38px;height:38px}
.stars label.on{color:var(--pearl)}
/* Unchosen stars are outlines (>= 3:1 on Ink, WCAG 1.4.11); chosen ones are filled */
.stars label.on path,a.primary path{fill:currentColor}
.stars input{position:absolute;inset:0;width:100%;height:100%;margin:0;opacity:0;cursor:pointer}
.stars label:has(input:focus-visible){outline:3px solid var(--pearl);outline-offset:2px}
.scale{display:flex;justify-content:space-between;max-width:276px;margin:6px 0 0;color:var(--text-3);font-size:13px}
.saved{margin:10px 0 0;color:var(--text-2);font-size:15px}
.stars .error{margin-block-start:10px}
.powered{margin:0;display:flex;align-items:center;justify-content:center;gap:6px;color:var(--text-3);font-size:13px}
.mark{display:inline-flex;align-items:baseline;font:700 15px/1 var(--display);letter-spacing:-.01em;color:var(--text-2)}
.mark .o{display:inline-block;width:.72em;height:.72em;border-radius:50%;border:.115em solid var(--text-2);margin:0 .035em}
.mark .o:first-child{margin-inline-start:0}
.mark .o.ready{background:var(--signal-lime);border-color:var(--signal-lime)}
/* READY: the whole screen is lime (the only meaning lime ever has) */
.screen.ready{background:var(--signal-lime);color:var(--ink);max-width:none}
.screen.ready>*{width:100%;max-width:432px;margin-inline:auto}
.ready .icon-btn{background:rgb(20 22 31/.1);color:var(--ink)}
.ready .logo{background:rgb(20 22 31/.12);color:var(--ink)}
.ready .banner{background:var(--ink);color:var(--pearl)}
.check-circle{width:112px;height:112px;border-radius:50%;background:var(--ink);color:var(--signal-lime);display:grid;place-items:center}
.ready-title{margin:0;font:700 40px/1.1 var(--display);overflow-wrap:anywhere}
.ready-number{font:700 clamp(72px,29vw,112px)/1 var(--display);letter-spacing:.01em;overflow-wrap:anywhere}
.ready-number.long{font-size:clamp(56px,23vw,96px)}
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
.card:not(.recalled),.reason,.tile,.badge,.thanks,.line,.screen:not(.ready) .icon-btn{box-shadow:inset 0 0 0 1.5px var(--divider)}
.scene .am{stroke:var(--pearl);stroke-width:4}
.steps .now i,.mark .o.ready{border-color:var(--pearl)}
/* Faded text still has to reach 4.5:1 on Pearl */
.dim{opacity:.92}
}
/* Short phones: the button people need stays within reach (docs/ux.md §6) */
@media (max-height:760px){
.screen{padding-block:16px 20px;gap:12px}
.body.spread{gap:12px}
.spread .big{font-size:clamp(56px,19vw,76px);margin:0}
.spread .scene svg{height:clamp(72px,12vh,88px)}
.spread .steps{gap:6px}
.spread .card{padding:14px 16px}
.past .body{padding-block-start:90px;gap:10px}
.past .end-title{font-size:32px}
.thanks{padding:15px 18px 4px;gap:9px}
}
[data-resume] .when-new,:root:not([data-resume]) .when-resume{display:none}
@media (prefers-reduced-motion:no-preference){
button{transition:transform ${motion.micro.durationMs}ms ${motion.micro.easing}}
button:active:not(:disabled){transform:scale(.97)}
.scene *{animation-delay:var(--wait-phase,0ms);animation-iteration-count:infinite}
[data-scene=pan] .pan{animation-name:pan;animation-duration:${waitingLoopsMs.pan}ms;animation-timing-function:cubic-bezier(.45,0,.3,1)}
[data-scene=pan] :is(.t1,.t2,.t3){animation-duration:${waitingLoopsMs.pan}ms;animation-timing-function:cubic-bezier(.3,0,.4,1)}
[data-scene=pan] .t1{animation-name:toss}
[data-scene=pan] .t2{animation-name:toss-high}
[data-scene=pan] .t3{animation-name:toss;animation-delay:calc(var(--wait-phase,0ms) + 80ms)}
[data-scene=bounce] .ball{animation-name:ball;animation-duration:${waitingLoopsMs.bounce}ms}
[data-scene=bounce] .bs{animation-name:ball-shadow;animation-duration:${waitingLoopsMs.bounce}ms}
[data-scene=pot] .lid{animation-name:lid;animation-duration:${waitingLoopsMs.pot}ms}
[data-scene=pot] .st{opacity:0;animation-name:steam;animation-duration:${waitingLoopsMs.pot}ms;animation-timing-function:ease-out}
[data-scene=pot] .s2{animation-delay:calc(var(--wait-phase,0ms) + ${waitingLoopsMs.pot / 3}ms)}
[data-scene=pot] .s3{animation-delay:calc(var(--wait-phase,0ms) + ${(waitingLoopsMs.pot * 2) / 3}ms)}
.thanks.rise{animation:rise ${motion.reveal.durationMs}ms ${motion.reveal.easing} 500ms both}
.ready-number.land{animation:land ${motion.bounce.durationMs}ms ${motion.bounce.easing} 120ms both}
}
@keyframes pan{0%,28%,100%{transform:none}10%{transform:rotate(7deg)}18%{transform:rotate(-9deg)}}
@keyframes toss{0%,14%{transform:none}38%{transform:translateY(-92px) rotate(180deg)}62%,100%{transform:rotate(360deg)}}
@keyframes toss-high{0%,14%{transform:none}40%{transform:translateY(-118px) rotate(-200deg) scale(1.08)}64%,100%{transform:rotate(-360deg)}}
@keyframes ball{0%,100%{transform:scale(1.18,.8);animation-timing-function:cubic-bezier(.2,.7,.4,1)}8%{transform:translateY(-10px) scale(.88,1.12);animation-timing-function:cubic-bezier(.2,.7,.4,1)}48%{transform:translateY(-96px);animation-timing-function:cubic-bezier(.6,0,.8,.3)}92%{transform:translateY(-6px) scale(.92,1.08);animation-timing-function:linear}}
@keyframes ball-shadow{0%,100%{transform:scale(1.15);opacity:.25}48%{transform:scale(.45);opacity:.06}}
@keyframes lid{0%,24%,100%{transform:none}6%{transform:translateY(-9px) rotate(-6deg)}12%{transform:none}18%{transform:translateY(-6px) rotate(5deg)}}
@keyframes steam{0%{transform:translateY(10px) scale(.8);opacity:0}25%{opacity:.95}100%{transform:translateY(-46px) scale(1.15);opacity:0}}
@keyframes rise{from{opacity:0;transform:translateY(8px)}to{opacity:1;transform:none}}
@keyframes land{from{transform:scale(.85);opacity:0}to{transform:none;opacity:1}}
`;
