import { z } from 'zod';

const TaskOptionsSchema = z
  .object({
    build: z.string().max(100).optional(),
    timeoutSecs: z.coerce.number().int().min(1).max(86400).optional(),
    memoryMbytes: z.coerce.number().int().min(128).max(32768).optional(),
  })
  .optional();

export const CreateTaskSchema = z.object({
  actId: z.string().min(1).max(128),
  name: z
    .string()
    .min(1)
    .max(100)
    .regex(/^[a-zA-Z0-9][a-zA-Z0-9._-]*$/, 'Task name must contain only letters, numbers, ., _, -'),
  title: z.string().max(200).optional(),
  description: z.string().max(2000).optional(),
  input: z.unknown().optional(),
  options: TaskOptionsSchema,
});

export const UpdateTaskSchema = z.object({
  name: z
    .string()
    .min(1)
    .max(100)
    .regex(/^[a-zA-Z0-9][a-zA-Z0-9._-]*$/, 'Task name must contain only letters, numbers, ., _, -')
    .optional(),
  title: z.string().max(200).nullable().optional(),
  description: z.string().max(2000).nullable().optional(),
  input: z.unknown().optional(),
  options: TaskOptionsSchema,
});

export const RunTaskSchema = z.object({
  input: z.unknown().optional(),
  timeout: z.coerce.number().int().min(1).max(86400).optional(),
  memory: z.coerce.number().int().min(128).max(32768).optional(),
  envVars: z.record(z.string(), z.string()).optional(),
  priority: z.boolean().optional(),
});

export type CreateTaskInput = z.infer<typeof CreateTaskSchema>;
export type UpdateTaskInput = z.infer<typeof UpdateTaskSchema>;
export type RunTaskInput = z.infer<typeof RunTaskSchema>;
