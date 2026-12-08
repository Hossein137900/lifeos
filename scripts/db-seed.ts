import "./env";
import { auth } from "../src/core/auth/auth";
import { connectDb, getMongoClient } from "../src/core/db/client";
import { authIndexesReady } from "../src/core/db/indexes";
import { createGoalWithTask } from "../src/modules/goals/service";

async function main() {
  const name = process.env.MONGODB_DB || "lifeos_dev";
  if (!/(_dev|_test)$/.test(name)) throw new Error("Seed requires a database name ending in _dev or _test");
  if (!process.env.SEED_PASSWORD || process.env.SEED_PASSWORD.length < 12) throw new Error("Set SEED_PASSWORD to at least 12 characters in local environment");
  const db = await connectDb();
  if (!await authIndexesReady(db)) throw new Error("Run db:setup first");
  const identities = [
    { email: "seed-a@lifeos.local", name: "Seed A" },
    { email: "seed-b@lifeos.local", name: "Seed B" },
  ];
  for (const identity of identities) {
    let user = await db.collection("user").findOne({ email: identity.email });
    if (!user) {
      await auth.api.signUpEmail({ body: { ...identity, password: process.env.SEED_PASSWORD } });
      user = await db.collection("user").findOne({ email: identity.email });
      if (!user) throw new Error("Seed signup did not create an account");
      await db.collection("user").updateOne({ _id: user._id }, { $set: { emailVerified: true } });
    }
  }
  const first = await db.collection("user").findOne({ email: identities[0].email });
  if (!first) throw new Error("Seed account missing");
  await createGoalWithTask(String(first._id), { title: "First goal", description: "Local demonstration", taskTitle: "Take the first step", operationId: "77f9608a-8fd3-48bf-bb7f-d397fb0af001" });
  console.log("Two separate development accounts are ready. Password was not printed.");
}

main().catch((error) => { console.error(error instanceof Error ? error.message : "Seed failed"); process.exitCode = 1; })
  .finally(async () => { await getMongoClient().close(); });
