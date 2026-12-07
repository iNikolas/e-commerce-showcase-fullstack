import { z } from "zod";

export const ApiErrorResponseSchema = z
  .object({
    statusCode: z.number().int().meta({
      description: "HTTP status code",
      example: 400,
    }),
    message: z.union([z.string(), z.array(z.string())]).meta({
      description: "Error description or list of validation failure messages",
      example: "Valid customer email is required",
    }),
    error: z.string().optional().meta({
      description: "Standard HTTP status phrase",
      example: "Bad Request",
    }),
  })
  .meta({
    id: "ApiErrorResponse",
    title: "ApiErrorResponse",
    description: "Standard NestJS HTTP error payload",
  });
export type ApiErrorResponse = z.infer<typeof ApiErrorResponseSchema>;
