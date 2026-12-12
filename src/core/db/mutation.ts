import { type ClientSession } from "mongodb";
import { getDb, getMongoClient } from "./client";

type Receipt<T> = {
  ownerId: string;
  operationId: string;
  kind: string;
  response: T;
  createdAt: Date;
};

/** The receipt and the domain write commit together. Retried requests return the original DTO. */
export async function withMutationReceipt<T>(
  ownerId: string,
  operationId: string,
  kind: string,
  perform: (session: ClientSession) => Promise<T>,
): Promise<{ value: T; replayed: boolean }> {
  const receipts = getDb().collection<Receipt<T>>("operationReceipts");
  const key = { ownerId, operationId, kind };
  const previous = await receipts.findOne(key);
  if (previous) return { value: previous.response, replayed: true };
  const session = getMongoClient().startSession();
  let value: T | undefined;
  let replayed = false;
  try {
    await session.withTransaction(async () => {
      const current = await receipts.findOne(key, { session });
      if (current) { value = current.response; replayed = true; return; }
      value = await perform(session);
      await receipts.insertOne({ ...key, response: value, createdAt: new Date() } as Receipt<T>, { session });
    });
    if (value === undefined) throw new Error("MUTATION_NO_RESULT");
    return { value, replayed };
  } catch (error) {
    const winner = await receipts.findOne(key);
    if (winner) return { value: winner.response, replayed: true };
    throw error;
  } finally {
    await session.endSession();
  }
}
