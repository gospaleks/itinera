import { createZodDto } from 'nestjs-zod';
import { z } from 'zod';

// A deep import rather than `../services`: a DTO that took the barrel would
// pull all seven services into its closure for one type.
import type { AgentStatus } from '../services/agent.service';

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
/**
 * What the deployment can do.
 *
 * A nested object rather than two flat booleans, because it will grow — plan 05
 * stage 4 adds bookings behind the same switch — and a client reading
 * `capabilities.supply` does not have to change when a third arrives.
 *
 * **Not optional and not defaulted.** A client that cannot tell "no supply" from
 * "an older server that does not say" would have to guess, and both guesses are
 * wrong somewhere: assuming present shows a screen that 404s, assuming absent
 * hides a feature that works. Making it required means a server that does not
 * send it fails serialisation here rather than confusing a client there.
 */
export const AgentCapabilitiesSchema = z.object({
  maps: z.boolean(),
  supply: z.boolean(),
});

export const AgentStatusResponseSchema = z.object({
  resourceId: z.uuid(),
  agents: z.array(z.string()),
  capabilities: AgentCapabilitiesSchema,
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
    capabilities: {
      maps: status.capabilities.maps,
      supply: status.capabilities.supply,
    },
  };
}
