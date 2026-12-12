import { ObjectId, type ClientSession } from "mongodb";
import { z } from "zod";
import { getDb } from "@/src/core/db/client";
import { withMutationReceipt } from "@/src/core/db/mutation";

export const entityTypes = ["goal", "task", "project", "note", "bookmark", "file", "book", "audioTrack", "transaction", "obligation", "paymentOccurrence", "payment", "shoppingItem", "trade", "customRecord"] as const;
export const entityTypeSchema = z.enum(entityTypes);
export type EntityType = z.infer<typeof entityTypeSchema>;
export const entityRefSchema = z.object({ type: entityTypeSchema, id: z.string().regex(/^[0-9a-f]{24}$/i) });
export const linkInputSchema = z.object({
  source: entityRefSchema, target: entityRefSchema,
  relationType: z.enum(["related", "attachment", "source", "supports"]),
  operationId: z.uuid(),
});

const collections: Record<EntityType, string> = {
  goal: "goals", task: "tasks", project: "projects", note: "notes", bookmark: "bookmarks",
  file: "fileAssets", book: "books", audioTrack: "audioTracks", transaction: "financialTransactions",
  obligation: "obligations", paymentOccurrence: "paymentOccurrences", payment: "payments", shoppingItem: "shoppingItems",
  trade: "trades",
  customRecord: "customRecords",
};
const routeNames: Partial<Record<EntityType, string>> = {
  goal: "goals", task: "tasks", project: "projects", note: "notes", bookmark: "bookmarks",
  file: "files", book: "library", audioTrack: "audio", transaction: "finance",
  obligation: "obligations", paymentOccurrence: "obligations", payment: "obligations", shoppingItem: "shopping", trade: "assets",
  customRecord: "collections/records",
};

export type EntityRef = z.infer<typeof entityRefSchema>;
type Link = {
  _id: ObjectId; ownerId: string; sourceType: EntityType; sourceId: ObjectId;
  targetType: EntityType; targetId: ObjectId; relationType: "related" | "attachment" | "source" | "supports";
  managedBy?: "shoppingReceipt" | "tradeReceipt" | "paymentReceipt";
  createdAt: Date; updatedAt: Date; version: number; schemaVersion: number; deletedAt?: Date;
};

export async function ownedEntity(ownerId: string, ref: EntityRef, session?: ClientSession) {
  return getDb().collection<{ _id: ObjectId; ownerId: string; title?: string; name?: string;
    filename?: string; category?: string; deletedAt?: Date }>(collections[ref.type])
    .findOne({ _id: new ObjectId(ref.id), ownerId, deletedAt: { $exists: false } }, { session });
}

function normalizedEnds(source: EntityRef, target: EntityRef, relationType: Link["relationType"]) {
  if (["related", "attachment"].includes(relationType) && `${source.type}:${source.id}` > `${target.type}:${target.id}`) {
    return { source: target, target: source };
  }
  return { source, target };
}

export async function linkEntitiesInSession(ownerId: string, first: EntityRef, second: EntityRef,
  relationType: Link["relationType"], session: ClientSession, managedBy?: Link["managedBy"]) {
  if (first.type === second.type && first.id === second.id) throw new Error("SELF_LINK");
  const { source, target } = normalizedEnds(first, second, relationType);
  const a = await ownedEntity(ownerId, source, session);
  const b = await ownedEntity(ownerId, target, session);
  if (!a || !b) throw new Error("ENTITY_NOT_FOUND");
  const links = getDb().collection<Link>("entityLinks");
  const key = { ownerId, sourceType: source.type, sourceId: a._id, targetType: target.type, targetId: b._id, relationType };
  const now = new Date();
  const result = await links.findOneAndUpdate(key,
    { $set: { updatedAt: now, ...(managedBy ? { managedBy } : {}) }, $unset: { deletedAt: "" }, $inc: { version: 1 },
      $setOnInsert: { _id: new ObjectId(), createdAt: now, schemaVersion: 1 } },
    { upsert: true, returnDocument: "after", session });
  if (!result) throw new Error("LINK_CREATE_FAILED");
  return { id: result._id.toHexString() };
}
export async function createLink(ownerId: string, raw: unknown) {
  const input = linkInputSchema.parse(raw);
  return withMutationReceipt(ownerId, input.operationId, "link.create", async (session) => {
    return linkEntitiesInSession(ownerId, input.source, input.target, input.relationType, session);
  });
}

export async function listLinks(ownerId: string, ref: EntityRef, locale: "fa" | "en") {
  if (!await ownedEntity(ownerId, ref)) return null;
  const id = new ObjectId(ref.id);
  const links = await getDb().collection<Link>("entityLinks").find({ ownerId, deletedAt: { $exists: false },
    $or: [{ sourceType: ref.type, sourceId: id }, { targetType: ref.type, targetId: id }] }).limit(100).toArray();
  const items = await Promise.all(links.map(async (link) => {
    const other: EntityRef = link.sourceType === ref.type && link.sourceId.equals(id)
      ? { type: link.targetType, id: link.targetId.toHexString() }
      : { type: link.sourceType, id: link.sourceId.toHexString() };
    const entity = await ownedEntity(ownerId, other);
    if (!entity) return null;
    const route = routeNames[other.type];
    const listOnly = ["audioTrack", "transaction", "obligation", "paymentOccurrence", "payment", "shoppingItem", "trade"].includes(other.type);
    return { id: link._id.toHexString(), version: link.version, relationType: link.relationType,
      managed: !!link.managedBy, other,
      title: entity.title || entity.name || entity.filename || entity.category
        || (other.type === "trade" ? locale === "fa" ? "معامله" : "Trade" : other.type),
      href: route ? `/${locale}/${route}${listOnly ? other.type === "shoppingItem"
        ? `#shopping-item-${other.id}` : other.type === "transaction" ? `#transaction-${other.id}`
          : other.type === "trade" ? `#trade-${other.id}` : other.type === "payment"
            ? `#payment-${other.id}` : ""
        : `/${other.id}`}` : null };
  }));
  return items.filter((item) => item !== null);
}

export async function removeLink(ownerId: string, id: string, expectedVersion: number) {
  if (!ObjectId.isValid(id)) return false;
  const result = await getDb().collection<Link>("entityLinks").updateOne(
    { _id: new ObjectId(id), ownerId, version: expectedVersion,
      managedBy: { $exists: false }, deletedAt: { $exists: false } },
    { $set: { deletedAt: new Date(), updatedAt: new Date() }, $inc: { version: 1 } },
  );
  return result.modifiedCount === 1;
}
