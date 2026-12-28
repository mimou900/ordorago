// Restaurant review from the command line (decision 49), for ORDORAGO staff only: it needs
// the database URL, so only someone with server access can run it.
//   pnpm --filter @ordorago/api review list
//   pnpm --filter @ordorago/api review approve <organization id> <sent> [--new-owner]
//   pnpm --filter @ordorago/api review reject <organization id>
// <sent> is the time `list` shows. An approval is for the details someone looked at, and the owner
// may have corrected them since (decision 88): then it is refused, and they are looked at again.
import { existsSync } from "node:fs";
import { connect } from "@ordorago/db";
import { createBilling } from "../billing.ts";
import { parseEnv } from "../env.ts";
import { createMailer, oneLine } from "../mailer.ts";
import { decideReview, listPending } from "../review.ts";

const envFile = new URL("../../../../.env", import.meta.url);
if (existsSync(envFile)) process.loadEnvFile(envFile);

const usage =
  "Usage: review list | review approve <organization id> <sent, as listed> [--new-owner] | review reject <organization id>";
const [command, orgId, ...rest] = process.argv.slice(2);
const [sent, flag] = rest;
// A mistyped flag or a missing time must not quietly decide something else
const known =
  command === "approve"
    ? sent !== undefined &&
      !Number.isNaN(Date.parse(sent)) &&
      (flag === undefined || flag === "--new-owner") &&
      rest.length <= 2
    : rest.length === 0;
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const env = parseEnv(process.env);
const { db, close } = connect(env.DATABASE_URL);
try {
  if (command === "list") {
    const pending = await listPending(db);
    if (pending.length === 0) console.log("No restaurant is waiting.");
    for (const r of pending) {
      console.log(
        [
          // oneLine: typed text can't send escape codes to the reviewer's terminal
          `${r.id}  ${oneLine(r.name)} (${r.country}), sent ${r.submittedAt?.toISOString() ?? "?"}`,
          `  address: ${oneLine(r.address ?? "-")}`,
          `  link:    ${oneLine(r.websiteUrl ?? "-")}`,
          `  phone:   ${oneLine(r.phone ?? "-")}`,
          `  company: ${oneLine(r.companyNumber ?? "none given")}`,
          ...(r.earlierOrgId
            ? [
                `  RETURNING: had its free days as ${r.earlierOrgId}` +
                  (r.newOwnerAt
                    ? "; says it has a new owner. Checked? Approve with --new-owner for new free days"
                    : ""),
              ]
            : []),
          ...(r.similarOrgId
            ? [`  LOOK: the same company number, in another country, as ${r.similarOrgId}`]
            : []),
          `  owners:  ${r.owners.join(", ")}`,
        ].join("\n"),
      );
    }
  } else if (
    (command === "approve" || command === "reject") &&
    orgId &&
    uuid.test(orgId) &&
    known
  ) {
    const mailer = createMailer(env, { warn: (...args: unknown[]) => console.warn(...args) });
    const billing = createBilling({
      env,
      db,
      log: { error: (_object, message) => console.error(message) },
    });
    const result = await decideReview({
      db,
      mailer,
      webUrl: env.WEB_URL,
      orgId,
      decision: command === "approve" ? "approved" : "rejected",
      newOwner: flag === "--new-owner",
      seenAt: command === "approve" ? sent : undefined,
      settle: billing.settle,
    });
    if (!result) {
      console.error(`No organization ${orgId}.`);
      process.exitCode = 1;
    } else {
      console.log(
        `${result.org.name} is now ${result.org.reviewStatus} (plan: ${result.org.plan}); emailed ${result.emailed} owner(s).`,
      );
      if (!result.settled) {
        console.error("NOT finished at Stripe (no answer, or no key here): run this again.");
        process.exitCode = 1;
      }
    }
  } else {
    console.error(usage);
    process.exitCode = 1;
  }
} finally {
  await close();
}
