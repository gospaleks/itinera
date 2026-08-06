import { createZodDto } from 'nestjs-zod';
import { z } from 'zod';

import type { AgentStatus } from '../agent.service';

/**
 * What the agent runtime looks like to the caller asking.
 *
 * `resourceId` is `z.uuid()` rather than `z.string()` on purpose. Paired with
 * `@ZodSerializerDto`, it makes "the resource id is a database user id, never
 * text supplied by a client or produced by a model" structural: a value that is
 * not a UUID fails serialisation and answers 500 instead of quietly reaching
 * the client. Same mechanism that keeps `password_hash` out of a response
 * (docs/03-backend-conventions.md §3).
 */
export const AgentStatusResponseSchema = z.object({
  resourceId: z.uuid(),
  agents: z.array(z.string()),
});

export type AgentStatusResponse = z.infer<typeof AgentStatusResponseSchema>;

export class AgentStatusResponseDto extends createZodDto(
  AgentStatusResponseSchema,
) {}

export function toAgentStatusResponse(
  status: AgentStatus,
): AgentStatusResponse {
  return {
    resourceId: status.resourceId,
    agents: status.agents,
  };
}
