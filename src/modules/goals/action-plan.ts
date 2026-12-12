import { ObjectId } from "mongodb";
import { z } from "zod";
import { getDb } from "@/src/core/db/client";
import { withMutationReceipt } from "@/src/core/db/mutation";
import { dateMinusDays, validDateOnly } from "@/src/core/time/local-date";
import { normalizeSearch } from "@/src/core/search/normalize";
import { goalCollection, taskCollection, taskDto, type TaskDocument } from "./repository";

const date = z.string().refine(validDateOnly);
export const planPreviewSchema = z.object({
  startDate: date, endDate: date,
  cadence: z.enum(["daily", "weekly"]), title: z.string().trim().min(2).max(120)
})
  .refine((value) => value.endDate >= value.startDate, "DATE_ORDER");
export const planApplySchema = z.object({
  steps: z.array(z.object({ date, title: z.string().trim().min(2).max(120) }))
    .min(1).max(120).refine((steps) => new Set(steps.map((step) => step.date)).size === steps.length),
  operationId: z.uuid()
});
export const planStepEditSchema = z.object({
  date, title: z.string().trim().min(2).max(120),
  expectedVersion: z.int().positive(), operationId: z.uuid(),
});

export async function listGoalPlanSteps(ownerId: string, goalId: string) {
  if (!ObjectId.isValid(goalId)) throw new Error("GOAL_NOT_FOUND");
  const goal = await goalCollection(getDb()).findOne({ _id: new ObjectId(goalId), ownerId,
    deletedAt: { $exists: false } });
  if (!goal) throw new Error("GOAL_NOT_FOUND");
  const tasks = await taskCollection(getDb()).find({ ownerId, goalId: goal._id,
    planSourceRef: { $regex: `^goal-plan:${goalId}:` }, deletedAt: { $exists: false } })
    .sort({ dueDate: 1, _id: 1 }).toArray();
  return tasks.map(taskDto);
}

/** Keep the source key stable, so applying the original plan again cannot recreate a moved step. */
export async function editGoalPlanStep(ownerId: string, goalId: string, stepId: string, raw: unknown) {
  const input = planStepEditSchema.parse(raw);
  if (!ObjectId.isValid(goalId) || !ObjectId.isValid(stepId)) throw new Error("PLAN_STEP_NOT_FOUND");
  return withMutationReceipt(ownerId, input.operationId, "goal.plan.step.edit", async (session) => {
    const goal = await goalCollection(getDb()).findOne({ _id: new ObjectId(goalId), ownerId,
      deletedAt: { $exists: false } }, { session });
    if (!goal) throw new Error("GOAL_NOT_FOUND");
    const task = await taskCollection(getDb()).findOne({ _id: new ObjectId(stepId), ownerId,
      goalId: goal._id, planSourceRef: { $regex: `^goal-plan:${goalId}:` },
      deletedAt: { $exists: false } }, { session });
    if (!task) throw new Error("PLAN_STEP_NOT_FOUND");
    if (task.version !== input.expectedVersion) throw new Error("VERSION_CONFLICT");
    if (task.status !== "open" || task.archivedAt) throw new Error("PLAN_STEP_NOT_OPEN");
    if (goal.startDate && input.date < goal.startDate || goal.endDate && input.date > goal.endDate)
      throw new Error("STEP_OUTSIDE_GOAL_DATES");
    if (input.date !== task.dueDate && await taskCollection(getDb()).findOne({ ownerId, goalId: goal._id,
      planSourceRef: { $regex: `^goal-plan:${goalId}:` }, dueDate: input.date,
      _id: { $ne: task._id } }, { session })) throw new Error("PLAN_DATE_CONFLICT");
    const updated = await taskCollection(getDb()).findOneAndUpdate({ _id: task._id, ownerId,
      version: task.version, status: "open", deletedAt: { $exists: false } },
    { $set: { title: input.title, titleNormalized: normalizeSearch(input.title),
      dueDate: input.date, updatedAt: new Date() }, $inc: { version: 1 } },
    { session, returnDocument: "after" });
    if (!updated) throw new Error("VERSION_CONFLICT");
    return taskDto(updated);
  });
}
export async function previewGoalPlan(ownerId: string, goalId: string, raw: unknown) {
  const input = planPreviewSchema.parse(raw);
  if (!ObjectId.isValid(goalId) || !await goalCollection(getDb()).findOne({
    _id: new ObjectId(goalId),
    ownerId, deletedAt: { $exists: false }
  })) throw new Error("GOAL_NOT_FOUND");
  const step = input.cadence === "daily" ? 1 : 7;
  const steps: { date: string; title: string; exists: boolean }[] = [];
  for (let day = input.startDate; day <= input.endDate && steps.length < 120; day = dateMinusDays(day, -step)) {
    const ref = `goal-plan:${goalId}:${day}`;
    const exists = !!await taskCollection(getDb()).findOne({ ownerId, goalId: new ObjectId(goalId),
      $or: [{ planSourceRef: ref }, { planSourceRef: { $regex: `^goal-plan:${goalId}:` }, dueDate: day }] });
    steps.push({ date: day, title: input.title, exists });
  }
  if (dateMinusDays(input.startDate, -(step * 120)) <= input.endDate) throw new Error("PLAN_TOO_LONG");
  return { steps, cadence: input.cadence };
}
export async function applyGoalPlan(ownerId: string, goalId: string, raw: unknown) {
  const input = planApplySchema.parse(raw);
  if (!ObjectId.isValid(goalId)) throw new Error("GOAL_NOT_FOUND");
  return withMutationReceipt(ownerId, input.operationId, "goal.plan.apply", async (session) => {
    const goal = await goalCollection(getDb()).findOne({
      _id: new ObjectId(goalId), ownerId,
      deletedAt: { $exists: false }
    }, { session });
    if (!goal) throw new Error("GOAL_NOT_FOUND");
    const now = new Date();
    const result = [];
    for (const step of input.steps) {
      if (goal.startDate && step.date < goal.startDate || goal.endDate && step.date > goal.endDate)
        throw new Error("STEP_OUTSIDE_GOAL_DATES");
      const ref = `goal-plan:${goalId}:${step.date}`;
      const bySource = await taskCollection(getDb()).findOne({ ownerId, goalId: goal._id,
        planSourceRef: ref }, { session });
      const byDate = bySource ? null : await taskCollection(getDb()).findOne({ ownerId, goalId: goal._id,
        planSourceRef: { $regex: `^goal-plan:${goalId}:` }, dueDate: step.date }, { session });
      const existing = bySource ?? byDate;
      if (existing) {
        if (existing.deletedAt) throw new Error("PLAN_STEP_DELETED");
        result.push(taskDto(existing));
        continue;
      }
      const task: TaskDocument & { planSourceRef: string } = {
        _id: new ObjectId(), ownerId,
        goalId: goal._id, projectId: null, parentId: null, recurrenceId: null,
        title: step.title, titleNormalized: normalizeSearch(step.title), status: "open", priority: "normal",
        dueAt: null, dueDate: step.date, checklist: [], planSourceRef: ref,
        createdAt: now, updatedAt: now, version: 1, schemaVersion: 1
      };
      const saved = await taskCollection(getDb()).findOneAndUpdate({ ownerId, planSourceRef: ref }, { $setOnInsert: task },
        { upsert: true, session, returnDocument: "after" });
      if (!saved) throw new Error("TASK_CREATE_FAILED");
      if (saved.deletedAt) throw new Error("PLAN_STEP_DELETED");
      result.push(taskDto(saved));
    }
    return { tasks: result };
  });
}
