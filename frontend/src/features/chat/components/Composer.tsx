import { useRef, useState, type KeyboardEvent } from "react"
import { SentIcon, StopIcon } from "@hugeicons/core-free-icons"
import { HugeiconsIcon } from "@hugeicons/react"

import { cn } from "@/lib/utils"
import {
  InputGroup,
  InputGroupAddon,
  InputGroupButton,
  InputGroupTextarea,
} from "@/components/ui/input-group"
import { CHAT_MESSAGE_MAX_LENGTH } from "@/features/chat/api/schemas"

/** Show the counter only when it starts to matter. */
const COUNTER_THRESHOLD = CHAT_MESSAGE_MAX_LENGTH - 400

interface ComposerProps {
  onSend: (message: string) => void
  onStop: () => void
  streaming: boolean
  /** Seconds remaining under a 429, or 0. Disables the composer while counting. */
  cooldownSeconds: number
}

/**
 * The message input.
 *
 * `InputGroup` + `InputGroupTextarea` + `InputGroupButton` — the registry's own
 * composition for a control with a button inside it. Never a raw `Textarea`
 * inside an `InputGroup`, which is a shadcn rule and also the thing that keeps
 * focus, the ring and the disabled state on one element.
 */
export function Composer({
  onSend,
  onStop,
  streaming,
  cooldownSeconds,
}: ComposerProps) {
  const [value, setValue] = useState("")
  const textareaRef = useRef<HTMLTextAreaElement>(null)

  const trimmed = value.trim()
  const cooling = cooldownSeconds > 0
  const tooLong = trimmed.length > CHAT_MESSAGE_MAX_LENGTH
  const canSend = trimmed.length > 0 && !tooLong && !streaming && !cooling

  function send() {
    if (!canSend) return
    onSend(trimmed)
    setValue("")
    // Focus is returned explicitly: the send button may have taken it, and a
    // chat where you have to click back into the box after every message is a
    // chat nobody types quickly in.
    textareaRef.current?.focus()
  }

  function handleKeyDown(event: KeyboardEvent<HTMLTextAreaElement>) {
    // Enter sends, Shift+Enter breaks a line. `isComposing` is checked because
    // an IME uses Enter to accept a candidate — sending there would submit a
    // half-composed word for anyone typing a language that needs one.
    if (
      event.key === "Enter" &&
      !event.shiftKey &&
      !event.nativeEvent.isComposing
    ) {
      event.preventDefault()
      send()
    }
  }

  return (
    <div className="flex flex-col gap-1.5">
      <InputGroup>
        <InputGroupTextarea
          ref={textareaRef}
          value={value}
          onChange={(event) => setValue(event.target.value)}
          onKeyDown={handleKeyDown}
          disabled={cooling}
          rows={1}
          placeholder={
            cooling
              ? `Too many messages — try again in ${cooldownSeconds}s`
              : "Where would you like to go?"
          }
          aria-label="Message"
          className="max-h-48 min-h-11"
        />

        <InputGroupAddon align="block-end">
          {trimmed.length > COUNTER_THRESHOLD && (
            <span
              className={cn(
                "text-xs tabular-nums",
                tooLong ? "text-destructive" : "text-muted-foreground"
              )}
            >
              {trimmed.length} / {CHAT_MESSAGE_MAX_LENGTH}
            </span>
          )}

          {/* One button in two states rather than two buttons. While a turn is
              in flight, stopping it is the only thing worth doing there, and
              the backend treats the disconnect as a cancel. */}
          {streaming ? (
            <InputGroupButton
              className="ms-auto"
              size="icon-xs"
              variant="secondary"
              onClick={onStop}
              aria-label="Stop generating"
            >
              <HugeiconsIcon icon={StopIcon} aria-hidden="true" />
            </InputGroupButton>
          ) : (
            <InputGroupButton
              className="ms-auto"
              size="icon-xs"
              disabled={!canSend}
              onClick={send}
              aria-label="Send message"
            >
              <HugeiconsIcon icon={SentIcon} aria-hidden="true" />
            </InputGroupButton>
          )}
        </InputGroupAddon>
      </InputGroup>

      {tooLong && (
        <p className="px-1 text-xs text-destructive">
          That is {trimmed.length - CHAT_MESSAGE_MAX_LENGTH} characters over the
          limit. Shorten it and send again.
        </p>
      )}
    </div>
  )
}
