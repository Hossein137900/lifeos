import { ObjectId } from "mongodb";

export type OutboxEvent = {
  _id: ObjectId;
  eventId: string;
  ownerId: string;
  type: "goal.created";
  entityRef: { type: "goal"; id: ObjectId };
  entityVersion: number;
  occurredAt: Date;
  correlationId: string;
  causationId: string | null;
  payload: { goalId: string; taskId: string };
  schemaVersion: number;
  version: number;
  createdAt: Date;
  updatedAt: Date;
};

export type Job = {
  _id: ObjectId;
  ownerId: string;
  eventId: string;
  status: "queued" | "leased" | "retry" | "done" | "dead";
  runAt: Date;
  leaseUntil: Date | null;
  attempts: number;
  maxAttempts: number;
  lastErrorCode: string | null;
  createdAt: Date;
  updatedAt: Date;
  version: number;
  schemaVersion: number;
};
