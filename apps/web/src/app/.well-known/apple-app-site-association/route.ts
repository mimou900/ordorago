// The App Clip link file (Blueprint §8, Task 20a). iOS fetches it from ordorago.com to learn
// that a counter QR (/r/<code>) may open our App Clip instead of Safari. It must be served
// as JSON at this exact path, with no redirect and no file extension.
import { APP_BUNDLE_ID, APP_CLIP_BUNDLE_ID, APPLE_TEAM_ID } from "@ordorago/shared/apple";

export const dynamic = "force-static";

export function GET() {
  return Response.json({
    appclips: { apps: [`${APPLE_TEAM_ID}.${APP_CLIP_BUNDLE_ID}`] },
    // Once installed, the full app (Task 21a) opens counter links itself, as Apple asks: the
    // App Clip's job moves to the app. Only /r/ links; the rest of the site stays in Safari.
    applinks: {
      details: [{ appIDs: [`${APPLE_TEAM_ID}.${APP_BUNDLE_ID}`], components: [{ "/": "/r/*" }] }],
    },
  });
}
