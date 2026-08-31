// The agent's services, grouped so `src/agent/` reads as a directory rather
// than as a list. There is no `controllers/index.ts` beside this one, and the
// asymmetry is deliberate: a controller is reached only by `AgentModule`'s DI
// wiring and is never part of anything's public surface, so a barrel there
// would be dead code (docs/03-backend-conventions.md §1).
//
// Explicit named exports rather than `export *`, matching every other barrel in
// this repository: a re-export that has to be written down is one a reader can
// audit, and it keeps the public surface a decision instead of a side effect.
export {
  AgentService,
  type AgentCapabilities,
  type AgentStatus,
} from './agent.service';
export {
  ApprovalsService,
  type ApprovalTurn,
  type PendingApprovalRun,
} from './approvals.service';
export { ChatService, type ChatTurn } from './chat.service';
export {
  SelectionsService,
  type PendingSelectionRun,
  type SelectionTurn,
} from './selections.service';
export { SuspendedRunsService } from './suspended-runs.service';
export { ThreadsService } from './threads.service';
export { TitlesService } from './titles.service';
