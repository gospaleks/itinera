import { createZodDto } from 'nestjs-zod';
import { z } from 'zod';

/** Bounded so a single request cannot push an unbounded prompt at the model. */
const MESSAGE_MAX_LENGTH = 4000;

export const ChatRequestSchema = z.object({
  message: z.string().trim().min(1).max(MESSAGE_MAX_LENGTH),
  /**
   * Omit to start a new conversation. The server then creates the thread and
   * returns its id in the `X-Thread-Id` response header, because the body is a
   * stream in the AI SDK's own format and must not carry application fields.
   */
  threadId: z.uuid().optional(),
});

export type ChatRequest = z.infer<typeof ChatRequestSchema>;

export class ChatRequestDto extends createZodDto(ChatRequestSchema) {}
