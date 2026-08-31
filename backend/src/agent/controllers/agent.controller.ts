import { Controller, Get } from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
  ApiTooManyRequestsResponse,
  ApiUnauthorizedResponse,
} from '@nestjs/swagger';
import { ZodSerializerDto } from 'nestjs-zod';

import { CurrentUser, type RequestUser } from '../../common';
import { ACCESS_TOKEN_SECURITY } from '../../swagger';
import { AgentService } from '../services/agent.service';
import {
  AgentStatusResponseDto,
  toAgentStatusResponse,
  type AgentStatusResponse,
} from '../dto';
import { createAgentRequestContext } from '../request-context';

@ApiTags('agent')
@ApiBearerAuth(ACCESS_TOKEN_SECURITY)
@ApiUnauthorizedResponse({ description: 'UNAUTHENTICATED' })
// No `@Throttle` override here, but "no override" is not "no limit": the
// catch-all throttler still applies, so 429 is reachable and the document has
// to say so (docs/04-api-contract.md §3.1).
@ApiTooManyRequestsResponse({ description: 'RATE_LIMITED' })
@Controller('agent')
export class AgentController {
  constructor(private readonly agent: AgentService) {}

  @Get('status')
  @ZodSerializerDto(AgentStatusResponseDto)
  @ApiOperation({
    summary: 'The agent runtime as the authenticated caller sees it',
    description:
      'Reports the identity the agent acts under, the agents registered on the ' +
      'runtime, and what this deployment can do. `resourceId` is derived from ' +
      'the verified access token and from nowhere else: a resourceId or userId ' +
      'sent in the query or the body is ignored, not merged (CLAUDE.md hard ' +
      'rule 4). `capabilities` is read from configuration, so it says what is ' +
      'switched on rather than what has connected — a configured Mapbox token ' +
      'reports `maps: true` even if the server later fails to start. Poll it ' +
      'once at boot; it does not change while the process is running.',
  })
  @ApiOkResponse({ type: AgentStatusResponseDto })
  status(@CurrentUser() user: RequestUser): AgentStatusResponse {
    return toAgentStatusResponse(
      this.agent.getStatus(createAgentRequestContext(user)),
    );
  }
}
