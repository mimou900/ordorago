// A restaurant's own logo (decision 73): part of the Personalised plan. Kept in the database, so
// no new service; every new picture gets a new address, so phones can keep the old one for ever.
import { randomUUID } from "node:crypto";
import { eq, schema, sql, type Database } from "@ordorago/db";
import { stillThere } from "./delete-restaurant.ts";
import { LOGO_SIZE, plainLogo } from "@ordorago/shared/logo";

/**
 * May the restaurant whose id is `org` show its logo? On Personalised, or while setting up and
 * in the free days once it has chosen Personalised. Decided when read: a plan that ends takes
 * the logo away by itself and one that starts again brings it back.
 */
const allowed = sql`(
  o.plan = 'own' or (
    b.plan = 'own' and b.cancelled_at is null
    and (o.plan = 'new' or (o.plan = 'trial' and o.trial_ends_at > now()))
  )
)`;

/** For a query on "branches": its restaurant's logo, or what the branch had by hand. */
export const logoUrlOfBranch = sql<string | null>`coalesce((
  select l.url from logos l
  join organizations o on o.id = l.org_id
  left join billing b on b.org_id = l.org_id
  where l.org_id = "branches"."org_id" and ${allowed}
), "branches"."logo_url")`;

/** The logo customers see at this branch. */
export async function logoUrlFor(db: Database, branchId: string) {
  const [row] = await db
    .select({ url: logoUrlOfBranch })
    .from(schema.branches)
    .where(eq(schema.branches.id, branchId));
  return row?.url ?? null;
}

export interface OwnLogo {
  url: string | null;
  /** They have the plan for it. */
  allowed: boolean;
}

export function createLogos({ db, apiUrl }: { db: Database; apiUrl: string }) {
  return {
    /** For the owner: the picture itself, so it can be seen before we approve them. */
    async of(orgId: string): Promise<OwnLogo> {
      const [row] = await db.execute<{ allowed: boolean | null }>(sql`
        select ${allowed} as allowed from organizations o
        left join billing b on b.org_id = o.id
        where o.id = ${orgId}`);
      const [logo] = await db
        .select({ png: schema.logos.png })
        .from(schema.logos)
        .where(eq(schema.logos.orgId, orgId));
      return {
        url: logo ? `data:image/png;base64,${logo.png.toString("base64")}` : null,
        allowed: row?.allowed === true,
      };
    },

    async save(orgId: string, png: Buffer) {
      const id = randomUUID();
      const url = new URL(`/v1/public/logos/${id}.png`, apiUrl).href;
      const row = { id, url, png, updatedAt: new Date() };
      await db.transaction(async (tx) => {
        await stillThere(tx, orgId);
        await tx
          .insert(schema.logos)
          .values({ orgId, ...row })
          .onConflictDoUpdate({ target: schema.logos.orgId, set: row });
      });
    },

    async remove(orgId: string) {
      await db.delete(schema.logos).where(eq(schema.logos.orgId, orgId));
    },

    /** For everybody: only of a restaurant we approved, and only while its plan has it. */
    async read(id: string): Promise<Buffer | null> {
      const [open] = await db.execute<{ one: number }>(sql`
        select 1 as one from logos l
        join organizations o on o.id = l.org_id
        left join billing b on b.org_id = l.org_id
        where l.id = ${id} and o.review_status = 'approved' and ${allowed}`);
      if (!open) return null;
      const [row] = await db
        .select({ png: schema.logos.png })
        .from(schema.logos)
        .where(eq(schema.logos.id, id));
      return row?.png ?? null;
    },
  };
}

/** Bytes for each pixel's colours, by the PNG's colour type. */
const CHANNELS: Record<number, number> = { 0: 1, 2: 3, 3: 1, 4: 2, 6: 4 };

/** Adler-32 (RFC 1950), the check at the end of packed data. */
const ADLER = 65521;

/** Packed data goes in this much at a time: a kilobyte can't unpack to more than a megabyte. */
const PIECE = 1024;

/**
 * How long this unpacks to, or null when it is broken, goes past `max` or has more after its
 * end. The web's own unpacker, because Supabase's runtime ignores the options of node:zlib
 * (`info`, `maxOutputLength`; measured 2026-12-26). It also takes data whose check at the end
 * is missing, so that is done here.
 */
async function unpackedLength(packed: Buffer, max: number): Promise<number | null> {
  let at = 0;
  const pieces = new ReadableStream<Uint8Array<ArrayBuffer>>({
    pull(controller) {
      if (at >= packed.length) return controller.close();
      controller.enqueue(new Uint8Array(packed.subarray(at, (at += PIECE))));
    },
  });
  let length = 0;
  let a = 1;
  let b = 0;
  try {
    for await (const chunk of pieces.pipeThrough(new DecompressionStream("deflate"))) {
      const bytes = chunk as Uint8Array;
      length += bytes.length;
      if (length > max) return null;
      for (const byte of bytes) {
        a = (a + byte) % ADLER;
        b = (b + a) % ADLER;
      }
    }
    return packed.length > 4 && packed.readUInt32BE(packed.length - 4) === b * 65536 + a
      ? length
      : null;
  } catch {
    return null;
  }
}

/**
 * The plain picture (packages/shared/src/logo.ts), and really one: what is inside unpacks to
 * exactly its pixels, so no other file can hide in it.
 */
export async function checkedLogo(bytes: Uint8Array): Promise<Buffer | null> {
  const plain = plainLogo(bytes);
  if (!plain) return null;
  const png = Buffer.from(plain);
  const channels = CHANNELS[png.readUInt8(25)];
  // The last byte: not woven, as every canvas draws it
  if (!channels || png.readUInt8(28) !== 0) return null;
  const size = LOGO_SIZE * (1 + Math.ceil((LOGO_SIZE * channels * png.readUInt8(24)) / 8));
  const parts: Buffer[] = [];
  for (let at = 8; at + 12 <= png.length; at += 12 + png.readUInt32BE(at)) {
    const data = at + 8;
    if (png.toString("latin1", at + 4, data) === "IDAT") {
      parts.push(png.subarray(data, data + png.readUInt32BE(at)));
    }
  }
  return (await unpackedLength(Buffer.concat(parts), size)) === size ? png : null;
}
