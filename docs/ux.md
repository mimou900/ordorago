# UX deep-dive

> Rebuilt by hand from `UX deep-dive.pdf` (14 pages). Tables were reconstructed from
> mangled text extraction: check them against the PDF. Source links were not carried over.

ORDORAGO wins if three people feel it on day one: the customer stops worrying, the staff
member stops shouting, and the owner sees calmer service. This doc looks at each of them
in their real situation and turns that into design rules.

## 1. Who we design for

Nobody chooses ORDORAGO to have fun with software. Customers want food, staff want a
calmer shift, owners want fewer problems. Each persona below is a hypothesis to confirm
in the pilot.

| Persona | Real situation | Biggest fear | What makes it easy | What makes them love it |
| --- | --- | --- | --- | --- |
| Office worker on a 30-minute lunch | Phone in hand, checking the time, wants to sit down | "Did they forget my order?" | Status visible in 5 seconds; queue position | Sitting down without watching the counter |
| Parent with kids | Hands full, distracted, noisy table | Missing the call and the food going cold | Loud chime, big READY screen, "I'm coming" | Not having to stand at the counter with the kids |
| Tourist | Foreign language, maybe no mobile data | Not understanding anything | Page in their language, works on restaurant Wi-Fi | Feeling looked after in a foreign place |
| Student group | Shares one table, several orders | Someone else grabbing the wrong order | Each phone tracks its own number; share link | Chatting instead of queueing |
| Older customer | Low trust in tech, larger text settings | Doing something wrong in front of others | One field, one button, nothing to install | "That was easy" |
| Low battery or no phone | 5% battery, or no smartphone | Being forgotten | Counter screen shows READY numbers | Never treated as a lesser customer |
| Cashier, 19, part-time | Rush hour, gloves or wet hands, noise, new in the job | Pressing the wrong order in front of a queue | Keypad, huge buttons, 5-second undo | No more shouting numbers |
| Shift manager | Covers three roles at peak | The system breaking mid-service | Clear connection status, manual fallback | Calm counter, fewer complaints |
| Owner | Watches costs, not the screen | Paying for something staff won't use | Setup in 15 minutes, no training needed | Proof that pickup got faster |

## 2. Customer journey

Waiting feels longer when it is uncertain, unexplained and empty, a long-standing
finding from David Maister's work on the psychology of waiting lines. Every step below
removes one of those three.

| Step | What the customer thinks | Pain with pagers or shouting | ORDORAGO design answer |
| --- | --- | --- | --- |
| Sees the QR | "Is this another app to download?" | Takes a buzzer they don't trust | Stand says "No app" in the local language |
| Scans and connects | "Will this work for me?" | — | Branded page in their language, one field, under 10 seconds |
| First seconds | "Did they really get my order?" | Silence | Instant "Order received" with their number, big |
| Waiting | "How long? Am I forgotten?" | Staring at the counter | Queue position ("2 orders before yours") and the restaurant's typical wait from real data |
| Middle of the wait | "I'm bored" | Nothing to do | Optional waiting experience (section 5) |
| Leaves the table or locks the phone | "Will I miss it?" | Buzzer range, or nothing | Alerts on, or pager mode with screen on and chime |
| READY | "Finally!" | Number shouted into noise | Full lime screen, chime, vibration where possible |
| READY recalled by staff | "Wait, is it ready or not?" | Walks up to the counter for nothing | The READY screen calmly gives way to Preparing: "Sorry, it isn't ready yet. Your order needs a little more time. We'll alert you again when it's ready." No sound. A short correction alert only on channels that already got the READY alert |
| Walking to the counter | "Do they know I'm coming?" | Staff calling again | "I'm coming" shows on the staff screen |
| Collected | "Done." | Hand back a buzzer | One calm thank-you, page closes itself |
| Next visit | "Oh, this again, easy." | — | Page remembers their language on this phone, no account |

**Queue position and typical wait use only real data.** Count orders still waiting ahead
of theirs, and compute the typical wait from the branch's last weeks. Never show a
countdown the kitchen didn't promise: a wrong estimate is worse than none.

**Shared and mistyped numbers** (decided 2026-11-02). Everyone who enters the same
number at the same branch on the same day follows one shared order, so friends at one
table can all track it. The connected number stays big at the top with a "Change number"
link. If an order waits much longer than the branch's typical wait, the page asks "Still
waiting? Check the number on your receipt." Numbers outside the branch's format are
rejected on Connect.

**The peak and the end decide the memory.** The READY moment and the handoff get the
most design care; everything else just has to be calm and clear.

## 3. Staff: the rush-hour reality

Staff use ORDORAGO with one eye, one hand and no patience, often in their first week on
the job. If it ever slows them down at peak, they will stop using it and the whole
product fails.

Their real conditions:

- Noise, steam and a queue watching them.
- Gloves, wet or greasy fingers, a tablet a metre away.
- High turnover: new staff get 30 seconds of training, if any.
- Mixed languages within one team.
- Weak Wi-Fi behind the counter.

Design rules for staff screens:

1. **One action per number** (decision 64). The whole tile is the button: READY while it is
   being prepared, Undo in the same place for 3 seconds, Collected once it is ready. The rare
   things are behind words, not pictures (decision 85): "Other number" opens big keys and says
   what can be done with that number, and "Problem?" (decision 87) asks what happened, then
   which number: the food isn't ready yet, the customer never came, or cancel an order (with a
   PIN).
2. **Targets of 64 px or more** on every tile and button, not the 44 px minimum.
3. **No number moves under a finger.** An order that leaves keeps its place empty until nobody
   has touched the screen for 1.5 seconds; new ones go to the end. The four oldest orders
   waiting 10 minutes or more are amber. Numbers are as big as the space allows and change size
   only in a few steps.
4. **Confirm by sound and colour,** never a pop-up that needs another tap. One line, always in
   the same place, says what just happened, what waits for staff, or what to do.
5. **Undo instead of "Are you sure?"** READY waits 3 seconds, with Undo on the number itself,
   before anyone is alerted, and a bar shows the time that is left; Collected can be undone in
   the line for 10 seconds and in History for 2 minutes; "Not ready
   yet" takes a READY order back to Waiting, with no dialog, because
   the next READY simply alerts again. Cancel is the only action with a confirmation
   dialog, because the customer is told at once.
6. **Taps never get lost.** Offline taps queue on the device and sync when the connection
   returns, with "No internet. Keep working (2)" in the header and "Saved" on
   each number.
7. **No per-person login during service.** A PIN switch only for actions that need a
   name, like cancellations.
8. **Staff choose their own interface language** on a shared tablet, independent of the
   branch default.
9. **Nobody reads a manual.** The first time on a device, four practice taps with made-up
   numbers teach the screen; "How it works" starts them again (decision 85).

**What makes staff love it:** customers stop crowding the counter and stop asking "Is
mine ready?". A walking figure on a ready number tells them who to expect. An end-of-shift card
shows the team's total orders and average pickup time, framed as a team result.

**What to avoid:** per-employee speed rankings. They create stress, invite gaming the
numbers, and can raise employee-monitoring concerns in some EU countries. Keep stats at
team and branch level.

## 4. Owners: love it and keep opening it

Owners don't watch dashboards; they watch costs and complaints. ORDORAGO earns their
attention by bringing proof to them, not by asking them to log in.

**Setup must feel like magic:** sign up, upload a logo, print the QR stand, done in about
15 minutes. The first test order on their own phone is the moment they decide to keep it.

What keeps them coming back:

- **Weekly report by email,** in their language: orders handled, average
  READY-to-collected time, acknowledgment rate, busiest hour, and the change versus last
  week. Short enough to read in a minute.
- **A before-and-after number** from the pilot pinned to their dashboard: "Pickup time
  before ORDORAGO" vs now. That is the reason they keep paying.
- **Busiest-hour insight:** when queues peak, so they can plan staff.
- **Quiet when things work, loud when they don't:** an instant alert if the counter tablet
  goes offline during opening hours.

**What makes owners recommend it:** customers mentioning it, a calmer counter, and the
restaurant's own logo on the customer screen. ORDORAGO stays in the background and
makes the restaurant look modern.

## 5. The waiting experience (later phase)

An occupied wait feels shorter than an empty one, so the tracking page can give people
something light to do. The rule above everything: the wait entertainment must never
make anyone miss READY.

Ideas, in the order to build them:

| Order | Idea | What the customer sees | Why it works |
| --- | --- | --- | --- |
| 1 | Live queue position | "2 orders before yours", updating live | Removes the biggest anxiety with real data, almost free to build |
| 2 | Restaurant's useful info | Wi-Fi password, where the napkins and sauces are, toilets | Answers the questions people otherwise ask the counter |
| 3 | "Catch the dot" mini-game | 30-second one-thumb game with the lime dot from the logo | Pure fun, on-brand, fills the dead minutes |
| 4 | Today's leaderboard per restaurant | Top scores of the day with auto-generated nicknames | Social buzz at the table; groups compete |
| 5 | Owner-offered reward | Optional: the day's top score wins a free drink, set by the owner | Turns a game into loyalty; the restaurant controls the cost |
| 6 | Food trivia in their language | Three quick questions about food, the city or the restaurant | Light, cultural, works for every age |
| 7 | Share with the table | Send the tracking link to friends, so whoever is free collects | Groups stop asking "is it ready?" |
| 8 | Restaurant story | The chef, the recipe, upcoming events, written by the owner | Builds attachment to the restaurant, not to ORDORAGO |

Hard rules:

- READY interrupts everything instantly: the game pauses, saves the score and the lime
  screen takes over.
- Optional and closed by default. The order status stays visible at the top while playing.
- No third-party ads, ever, and no promotions shown at the READY moment.
- No accounts and no personal data: nicknames are generated, scores expire at closing time.
- Lightweight: loads only when opened, small in size, low battery use, respects
  reduced-motion settings.
- Fully translated, and every game playable without reading much text.
- No gambling mechanics: rewards come from skill, never from chance or payment.

**Why this also helps sales:** a restaurant leaderboard with a free-drink prize is
something owners can talk about, and customers show it to friends. It gives the Pro plan
a fun, visible feature beyond notifications.

## 6. UX rules for every screen

1. **One screen, one message, one action.** If a screen needs two buttons of equal
   weight, it is two screens.
2. **Real information only.** No fake progress bars or invented countdowns; show what
   the system actually knows.
3. **Never trap anyone.** Notifications optional, games optional, no account, no app required.
4. **Lime means ready.** Never use it for decoration, so customers learn its meaning in one visit.
5. **The restaurant leads.** Its name and logo come first; ORDORAGO signs small.
6. **Readable at arm's length and in sunlight:** big numbers, strong contrast, never
   meaning carried by colour alone.
7. **Works with one thumb and bad signal.** Fast first load, survives a locked phone,
   recovers silently.
8. **Speak like a friendly person:** "Go sit down, we'll buzz you", not "Notification
   permission required".
9. **Mistakes are cheap.** Undo over confirmation dialogs; clear recovery from every error.
10. **Every language is first-class.** Layouts tested with the longest translation and
    with right-to-left Arabic.
11. **Respect attention.** Alert once for READY, remind at most as the branch allows,
    never promote at the peak moment.
12. **Accessible by default:** WCAG 2.2 AA, screen reader announcements, large-text
    settings that don't break layouts.

## 7. What to test first

Each persona above is a guess until real people use it. Test these in the pilot
restaurants, by watching, not by asking whether they like it.

| Hypothesis | How to test | Passes if |
| --- | --- | --- |
| Customers connect without help | Give 10 first-time customers only the QR stand | Most connect without asking staff |
| Queue position reduces "Is mine ready?" questions | Count counter questions for a week without it, then a week with it | Clearly fewer questions |
| Staff mark READY without thinking | Watch staff at peak hour | No hesitation, no wrong orders left uncorrected |
| "I'm coming" is useful to staff | Ask staff to point at who is coming during service | They use the column unprompted |
| Customers use the mini-game | Track opens and plays per waiting order | A meaningful share plays at least once, and READY is never missed |
| Owners read the weekly report | Email open rate and replies | Most owners open it every week |

Set the exact pass numbers with the first pilot restaurants once you see their volumes.

## 8. Motion and sound signature

The logo already tells a motion story: three O's that fill as the order moves forward.
Every animation and sound in ORDORAGO grows from that story, appears only at a few
meaningful moments, and then goes quiet. That restraint is what makes them memorable.

### Signature moments (customer)

| Moment | Animation | Sound | Haptic |
| --- | --- | --- | --- |
| Connected | The three O's draw in left to right; the first fills | Soft single tick | Light tap |
| Preparing | One of three waiting scenes, picked per order and kept for the whole wait: a pan tossing the logo's O's, the amber O bouncing, or a simmering pot (docs/design/waiting-animation.html). The only loop in the product; each loop ends where it began, so it never reads as progress | None | None |
| Queue moves up | "2 before you" rolls to "1" like a counter | None | None |
| READY | The lime O grows from its place to fill the whole screen; the check draws; the number lands with a small bounce; then everything is still | The sonic logo: a short rising two-note chime | Pager-style pattern: buzz-buzz ... buzz |
| Reminder | One lime ring pulses around the screen | The second note of the chime only | Single buzz |
| I'm coming | The button folds into the confirmation card | Soft upward tick | Light tap |
| Recalled ("Not ready yet") | The lime screen fades out and Preparing fades in, opacity only; the message appears with it | None | None |
| Collected | The dots settle and fade to calm | The two notes reversed, falling: "done" | None |

### Signature moments (staff and counter screen)

| Moment | Animation | Sound |
| --- | --- | --- |
| Tap READY | The card slides into the Ready column | Short confirm click, different from the customer chime |
| Customer says "I'm coming" | Card moves to On the way with a small lime walking dot | Optional soft ding, off by default |
| Undo | The same movement, reversed | None |
| Not ready yet | The card slides back to Waiting and shows a "Recalled" tag; the number fades off the counter screen | None |
| New READY on the counter screen | The number pops in, lime | The sonic logo, so the whole room learns the sound |
| Offline | An amber banner slides down | None |

### The sonic logo

- One short rising two-note motif, under 1 second, on a warm bell or marimba-like tone.
- Every other sound comes from it: the reminder is its second note, "collected" is the
  two notes falling.
- Built to cut through a noisy restaurant: a bright attack and energy in the middle-high
  range where hearing is most sensitive, above the low rumble of kitchens and crowds.
- Original and owned: commission it from a sound designer rather than using stock
  sounds. The EU trademark office accepts sound marks, so it can be protected later like
  the logo.
- Heard in the restaurant too: the counter screen plays the same chime, so customers
  connect the sound to "my food is ready" even before they use their phone.

### Motion tokens

| Token | Duration | Easing | Used for |
| --- | --- | --- | --- |
| micro | 150 ms | ease-out | Button presses, toggles |
| move | 250 ms | ease-in-out | Cards changing column, sheets opening |
| reveal | 450 ms | ease-out | The READY takeover |
| bounce | 350 ms | spring, light overshoot | Only the order number at READY |
| breathe | 3 s loop | sine | Only the preparing dot |

### Rules

1. **One animation per moment, then stillness.** Nothing moves just to look alive.
2. **Sound always has a visual twin.** No information is carried by sound alone.
3. **Reduced motion respected:** movement becomes simple fades, the breathing dot stops,
   READY still switches to lime instantly.
4. **Sound only after a tap:** browsers block audio until the customer taps once, so the
   Connect or pager-mode tap unlocks it. A visible mute button sits on every customer screen.
5. **Haptics where supported:** vibration patterns on Android; on iPhone only inside the
   App Clip, through the system haptics.
6. **Light and fast:** animate only transform and opacity with CSS and the Web Animations
   API, no animation library in the customer page. Sounds are a few small compressed
   files, preloaded after Connect and played through the Web Audio API.
7. **Staff screens stay quiet by default:** only the READY confirm click, with a volume
   setting per tablet.

**Build order:** READY takeover and sonic logo in the MVP, since that moment is the
product. The other moments come in the pilot phase, once the core flow is solid.

## 9. Research foundations

Nine bodies of research shape ORDORAGO. Together they say: make the wait certain,
explained and occupied, show the work, design the peak and the end, and stay calm the
rest of the time.

### The psychology of waiting (Maister, 1985)

| Proposition | ORDORAGO answer |
| --- | --- |
| Occupied time feels shorter than unoccupied time | Optional waiting experience: mini-game, trivia, restaurant info |
| Pre-process waits feel longer than in-process waits | Connect gives an instant "Order received": the customer feels the service has started |
| Anxiety makes waits seem longer | Live status and "I'm coming" remove the fear of being forgotten |
| Uncertain waits are longer than known, finite waits | Queue position and the branch's typical wait, from real data |
| Unexplained waits are longer than explained waits | New: staff can send a one-tap "Kitchen is busy, a few more minutes" message |
| Unfair waits are longer than equitable waits | Explain when a later order is ready first (different dishes take different times) |
| The more valuable the service, the longer people will wait | Restaurant story and branding raise perceived value |
| Solo waits feel longer than group waits | Share with the table, daily leaderboard |

### Showing the work (Buell and Norton, 2011)

In the labor illusion experiments, people sometimes preferred a slower website that
showed the work being done over an instant one with identical results. The effect
depends on specifics: a blind progress bar does not create it, real visible steps do.
→ Show real kitchen steps when a POS or kitchen display provides them. Never animate fake steps.

### Reciprocal transparency (Buell, Kim and Tsay)

In a field and lab study in food service, letting customers see the cooks and cooks see
the customers raised customer-reported quality by 22.2% and cut throughput times by
19.2%. Cooks felt their work was more appreciated when they could see who they served.
→ Staff should see customers too: the "On the way" signal, and a new "Thanks" tap after
collection that appears on the staff screen.

### Peak and end (Kahneman and colleagues)

People judge an experience mainly by its most intense moment and its end, with little
weight on duration. A 2022 meta-analysis supports the effect but shows it varies by setting.
→ The READY takeover is the peak; the Collected screen and the thank-you are the end.
They get the most design care.

### Progress motivates (Kivetz, Urminsky and Zheng, 2006)

In the goal-gradient study, people speed up as they near a reward, and even a head start
on a progress card made them finish faster.
→ The first O fills the moment the customer connects, a real head start. When they are
next in line, the screen says "You're next".

### Calm technology (Weiser and Brown; Amber Case)

Calm technology informs without demanding focus. Amber Case's principles say technology
should need the least attention possible, inform and create calm, and use the periphery.
→ One READY alert, a lock-screen Live Activity, a counter screen people glance at. No
promotional notifications.

### Response time limits (Miller, 1968; Nielsen)

About 0.1 s feels instantaneous, 1 s keeps the flow of thought, 10 s is the limit of attention.
→ Every tap answers within 0.1 s, every status change shows within 1 s, and connecting
takes well under 10 s.

### How people hold phones (Hoober, 2013)

In 1,333 street observations, 49% held their phone in one hand, and 75% of interactions
were thumb-driven. Hoober later stressed that people view and touch the center of the
screen most.
→ Primary buttons are full-width at the bottom; the order number and status sit in the center.

### Sound that people remember (Brewster; Cambridge sonic-logo study)

Earcons are short motives of pitch and rhythm, and musical timbres work better than plain
beeps; well-structured earcon families reached 97% recall. A study of 90 sonic logos with
1,860 participants found more complex melodies are more recognizable but harder to
recall. Evidence on brand recall is mixed: one experiment found no recall gain from sonic
logos in TV ads.
→ One simple motif with a distinctive timbre, and every other sound built from it.
Measure whether customers recognize it before treating it as a brand asset.

## 10. What the research changes

The research adds five features and changes four decisions. The new features are small
to build; together they turn ORDORAGO from a notifier into a waiting experience.

New features:

| Feature | Grounded in | Phase |
| --- | --- | --- |
| "Kitchen is busy" one-tap message from staff to all waiting customers | Unexplained waits feel longer | MVP |
| "You're next" state when queue position reaches 1 | Goal gradient | MVP |
| "Thanks" tap on the Collected screen, shown on the staff screen as "#034 says thanks" | Reciprocal transparency, peak-end | Pilot |
| Real kitchen steps on the customer page, only from POS or kitchen display data | Labor illusion | With POS integration |
| "Why this order went first" note when orders finish out of sequence | Unfair waits feel longer | Pilot |

Changed decisions:

- The first O fills on connect, not only on READY. It is true progress and starts the goal gradient.
- Primary buttons move to the bottom, full width, within easy thumb reach; status stays centered.
- The sonic logo is tested before it is trusted: in the pilot, play it to customers
  without the screen and ask what it means.
- Staff thanks are counted only for the team, never per person, keeping the motivation
  without surveillance.

**What the research does not support:** fake progress bars, invented countdowns, and
animated "cooking" steps with no real data behind them. They may feel good once, but the
labor illusion only works when the work is real, and a customer who catches one fake
step stops trusting the page.

## 11. Reading list for the team

These books cover the principles above in depth. Listed from general knowledge, not
from the sources linked in the PDF.

| Book | Author | Read it for |
| --- | --- | --- |
| The Design of Everyday Things | Don Norman | Feedback, mapping, error prevention: the staff screens |
| Emotional Design | Don Norman | Visceral, behavioral and reflective levels: the READY moment and the brand |
| Don't Make Me Think | Steve Krug | Self-evident screens and quick usability tests with 5 people |
| Microinteractions | Dan Saffer | Triggers, rules, feedback and loops: every tap, sound and animation |
| Calm Technology | Amber Case | Notifications that inform without demanding attention |
| Thinking, Fast and Slow | Daniel Kahneman | Peak-end, duration neglect, how memory judges an experience |
| 100 Things Every Designer Needs to Know About People | Susan Weinschenk | Short, practical summaries of perception and motivation research |
| Laws of UX | Jon Yablonski | Fitts, Hick, Doherty and goal-gradient as design rules |
| Designing Interface Animation | Val Head | Purposeful motion, timing and reduced-motion design |
