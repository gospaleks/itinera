import { memo } from "react"
import ReactMarkdown from "react-markdown"
import remarkGfm from "remark-gfm"
// A default export, not a named one — `remend as default` is the only value the
// package exports (`node_modules/remend/dist/index.d.ts:65`), and it is
// ESM-only.
import remend from "remend"

/**
 * Assistant prose — the only markdown surface in this application.
 *
 * ## The three pieces, and why each is here
 *
 * **`typeset`** does the styling. It is a stylesheet shadcn ships for exactly
 * this case: it styles plain unstyled HTML, uses `margin-block-start` only, and
 * avoids forward-looking selectors like `:has()` and `:last-child` — so a block
 * appended mid-stream never restyles the blocks above it. A renderer that
 * shipped its own classes (streamdown) would fight it, and would also drag
 * `mermaid` into the bundle of a travel planner.
 *
 * **`react-markdown`** does the parsing, and allows **no raw HTML** by default.
 * That default is load-bearing rather than incidental: assistant text can quote
 * a tool result, and a tool result is untrusted input that may carry the
 * `untrustedContent` marker (`docs/05-security-model.md`). Nothing this renders
 * can become markup.
 *
 * **`remend`** heals markdown that is still arriving. Mid-stream the text ends
 * at an arbitrary token, so an open `**`, a half-written link or an unclosed
 * fence would otherwise render as literal characters and then reflow when the
 * closing token lands. It is zero-dependency, and it is the same package
 * streamdown uses internally for this.
 */

interface MarkdownProps {
  children: string
}

/**
 * Memoised on the text, because this re-renders on **every delta**. A streamed
 * paragraph is a few hundred renders, and each one re-parses the whole string;
 * without the memo every *other* message in the transcript re-parses too.
 */
export const Markdown = memo(function Markdown({ children }: MarkdownProps) {
  return (
    <div className="typeset typeset-chat">
      <ReactMarkdown remarkPlugins={[remarkGfm]}>
        {remend(children)}
      </ReactMarkdown>
    </div>
  )
})
