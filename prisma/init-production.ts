// One-off, idempotent production initialization. NOT the dev seed (prisma/seed.ts).
//
// - Creates the "Fenway Neighbors" community only if its slug is missing (never updates it).
// - Optionally makes an EXISTING user (one who already signed in with Google) an ADMIN of it.
//   It never creates users, and never deletes or resets anything.
//
// Safety gates, all required:
//   1. DATABASE_URL must be set in the shell. This script does NOT load .env files.
//   2. CONFIRM_DB_HOST must equal the host in DATABASE_URL, so you have to name the target.
//   3. Nothing is written unless you pass --apply. Without it, it only reports what it would do.
//
// Usage: see the commands in the task report.
import { createPrismaClient } from "../src/lib/prisma";

const COMMUNITY = {
  slug: "fenway-neighbors",
  name: "Fenway Neighbors",
  description: "Borrow and lend with people around the Fenway.",
};

function fail(message: string): never {
  console.error(`ABORTED: ${message}`);
  process.exit(1);
}

const url = process.env.DATABASE_URL;
if (!url) fail("DATABASE_URL is not set in this shell.");

let target: URL;
try {
  target = new URL(url);
} catch {
  fail("DATABASE_URL is not a valid URL.");
}

const host = target.hostname;
const dbName = target.pathname.replace(/^\//, "");
if (process.env.CONFIRM_DB_HOST !== host) {
  fail(
    `CONFIRM_DB_HOST must be exactly "${host}" (the host of DATABASE_URL). Got "${process.env.CONFIRM_DB_HOST ?? ""}".`,
  );
}

const apply = process.argv.includes("--apply");
const adminEmail = process.env.ADMIN_EMAIL?.trim().toLowerCase() || null;
if (adminEmail && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(adminEmail)) fail("ADMIN_EMAIL is not a valid email address.");

const db = createPrismaClient(url);

async function main() {
  console.log(`Target: host=${host} database=${dbName}  mode=${apply ? "APPLY" : "DRY RUN (no writes)"}`);

  const community = await db.community.findUnique({ where: { slug: COMMUNITY.slug } });
  let communityId = community?.id ?? null;
  if (community) {
    console.log(`Community "${community.name}" already exists (${community.id}); leaving it unchanged.`);
  } else if (apply) {
    // upsert with an empty update: a concurrent run can't create a duplicate or overwrite anything.
    const created = await db.community.upsert({ where: { slug: COMMUNITY.slug }, update: {}, create: COMMUNITY });
    communityId = created.id;
    console.log(`Created community "${created.name}" (${created.id}).`);
  } else {
    console.log(`Would create community "${COMMUNITY.name}".`);
  }

  if (!adminEmail) {
    console.log("No ADMIN_EMAIL given; no admin assigned.");
    return;
  }

  const user = await db.user.findUnique({ where: { email: adminEmail }, select: { id: true } });
  if (!user) {
    fail(
      `No existing user with that email. Sign in to the app with Google first, then re-run. Nothing was created for the admin.`,
    );
  }

  if (!communityId) {
    console.log("Would make the user an ADMIN once the community exists.");
    return;
  }

  const membership = await db.membership.findUnique({
    where: { userId_communityId: { userId: user.id, communityId } },
    select: { role: true },
  });
  if (membership?.role === "ADMIN") {
    console.log("User is already an ADMIN of this community; nothing to do.");
  } else if (!apply) {
    console.log(`Would ${membership ? "promote existing MEMBER to ADMIN" : "add user as ADMIN"}.`);
  } else {
    await db.membership.upsert({
      where: { userId_communityId: { userId: user.id, communityId } },
      update: { role: "ADMIN" },
      create: { userId: user.id, communityId, role: "ADMIN" },
    });
    console.log(`User is now an ADMIN of "${COMMUNITY.name}".`);
  }
}

main()
  .catch((error) => {
    console.error("Failed:", error instanceof Error ? error.message : "unknown error");
    process.exitCode = 1;
  })
  .finally(() => db.$disconnect());
