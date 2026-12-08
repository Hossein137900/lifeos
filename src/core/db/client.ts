import { Db, MongoClient } from "mongodb";

declare global {
  // Reuse the connection across Next.js development reloads.
  var lifeosMongoClient: MongoClient | undefined;
}

function mongoUri(): string {
  const uri = process.env.MONGODB_URI;
  if (uri) return uri;
  if (process.env.NODE_ENV !== "production") {
    return "mongodb://127.0.0.1:27017/?replicaSet=rs0";
  }
  throw new Error("MONGODB_URI is required in production");
}

export function getMongoClient(): MongoClient {
  globalThis.lifeosMongoClient ??= new MongoClient(mongoUri(), {
    serverSelectionTimeoutMS: 5000,
  });
  return globalThis.lifeosMongoClient;
}

export function getDb(): Db {
  return getMongoClient().db(process.env.MONGODB_DB || "lifeos_dev");
}

export async function connectDb(): Promise<Db> {
  await getMongoClient().connect();
  return getDb();
}
