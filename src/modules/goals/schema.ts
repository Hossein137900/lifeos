import { z } from "zod";

export const createGoalSchema = z.object({
  title: z.string().trim().min(2).max(120),
  description: z.string().trim().max(1000).default(""),
  taskTitle: z.string().trim().min(2).max(120),
  operationId: z.uuid(),
});

export type CreateGoalInput = z.infer<typeof createGoalSchema>;
