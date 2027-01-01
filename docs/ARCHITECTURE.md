# How one article moves through n8n

```mermaid
flowchart TD
    Feed["RSS Feed Trigger"] --> Config["Config"]
    URL["Manual Trigger + URL"] --> Config
    Config -->|Article| Batch["One article at a time"]
    Batch --> Fetch["HTTP Request → HTML → Clean article"]
    Fetch --> Seen{"URL in Run Log?"}
    Seen -->|Yes| Next["Advance to next item"]
    Seen -->|No| Provider{"LLM_PROVIDER"}
    Provider -->|openai| O["Basic LLM Chain + OpenAI + parser"]
    Provider -->|anthropic| A["Basic LLM Chain + Anthropic + parser"]
    O --> Check["Quality check"]
    A --> Check
    Check --> Retry{"First failure?"}
    Retry -->|Yes| Repair["Attach previous drafts and issues"]
    Repair --> Provider
    Retry -->|No| Wait["Telegram · send and wait up to 24 hours"]
    Wait --> Again{"Logged during wait?"}
    Again -->|Yes| Next
    Again -->|No| Decision{"Decision"}
    Decision -->|True| Discord["Discord webhook"]
    Discord --> Queue["Append two ready rows"]
    Decision -->|False| Rejected["Append Rejected"]
    Decision -->|No response| Log["Append one Run Log row"]
    Queue --> Log
    Rejected --> Log
    Log --> Next
    Failure["Automatic execution failure"] --> Error["Error Trigger requests the chat ID"]
    Error --> Config
    Config -->|Alert request only| Alert["Return chat ID to handler → Telegram"]
```

An n8n node receives **items**, each containing a JSON object. Most arrows carry items. The small model and parser connectors on the canvas provide services to a chain. In **Code** nodes, `$input.first().json` reads the current input. A reference such as `$('Clean article').last(0, -1)` retrieves the most recent run on output zero. This matters because third-party responses can replace the input and a review can resume hours later.

## 1. Intake, extraction and deduplication

**Config** is a single Edit Fields node. It keeps the incoming article link and adds `LLM_PROVIDER`, `TELEGRAM_CHAT_ID` and `SHEET_ID`. **Start article** checks those values before fetching a page. Sheets and Telegram read the settings from Config even after a wait. **Draft input** sends only the article and, on a rewrite, the previous drafts and issues to the model.

The [Grass Learn index](https://www.grass.io/learn/) advertises [RSS 2.0](https://www.grass.io/feed.xml). The RSS Feed Trigger checks hourly at minute zero, using feed timestamps. The manual path supplies the same `link` field. Use it to backfill a missed article. **One article** is n8n's Loop Over Items node with batch size one. Its loop output starts the next article only when the prior item finishes or is skipped. A long wait can delay later items in that poll.

The fetch gets 30 seconds per attempt, with up to three retries, two seconds apart. **Extract HTML** prefers Grass's `.article-body`, with `article` and `main` fallbacks. It skips scripts, navigation, footers and auxiliary elements. The headline, canonical link and publication date use separate selectors. Missing dates are null. Unreadable pages fail closed. Body text is capped at 12,000 Unicode code points to bound the input cost. Token counts vary by model and language. Only trusted editors should supply public URLs. Pages requiring browser-side JavaScript may need an additional extractor.

**Find prior run** uses the canonical HTTPS URL, falling back to the submitted URL without its fragment. **Always Output Data** lets a zero-match lookup pass one empty item to the decision node. Approved, rejected and expired URLs all count as processed. Sheets provides a visible record across independent executions. **Recheck after wait** catches a review completed elsewhere during the wait. Skipped duplicates do not create another decision row. Simultaneous writers could still race. For higher volume, reserve the URL with a database uniqueness constraint before drafting and track each delivery separately.

## 2. Drafting and the single repair

**Use OpenAI?** selects one Basic LLM Chain from the `openai` or `anthropic` choice in Config. Each chain has its own chat model and Structured Output Parser. Both receive the same [system](../prompts/brand-voice.md) and [task](../prompts/repurpose-prompt.md) prompts.

The parser requires exactly four fields with the expected types. The [quality checker](../scripts/quality-check.ts) handles editorial constraints separately so a structurally valid but oversized draft can be repaired. It counts Unicode code points and whitespace-separated words including the final URL. X's native weighted character rules can differ, so verify in the publishing tool. Voice and summary checks are heuristics. The reviewer owns factual accuracy, context and the strength of the hook.

| First attempt | Next action | Stored first pass | Repairs |
| --- | --- | --- | --- |
| Pass | Request approval | true | 0 |
| Fail | Send original article, previous drafts and issues once, then request approval even if flagged | false | 1 |
| Model, transport or parser error | Fail execution and alert on an automatic run | No completed decision | No editorial loop |

The repair input includes `previous_drafts`. That field sets `llm_retries` to one. The repair branch requires zero, so the second check cannot feed the model again. Provider-level transport retries are separate. The build embeds the same JavaScript function tested in Vitest.

## 3. Review and distribution

**Review packet** numbers the X thread for display and includes the source, angle, channel copy and any warnings. Most reviews fit in one message. Longer ones arrive as numbered parts tagged with the execution and article index, followed by a single decision request. An editor must read all parts. A flagged draft can still be approved. Reject unsafe, unsupported or unusable copy.

**Approve or reject** uses Telegram's **Send and Wait for Response** with both buttons. n8n suspends the execution. Only `data.approved === true` publishes. Boolean false means rejected. Missing or unrecognized approval values take the expired path. The built-in two-button response normally supplies no free text. A supplied `data.reason` is retained, otherwise the reason cell is blank.

When the second lookup finds no match, Sheets returns an empty item. **Restore review** puts the decision and approved copy back on that item so the next two branches can read the decision directly.

**Post to Discord** uses the Discord node and a saved **Discord Webhook** credential. Its webhook operation lacks an allowed mentions setting. Before review, **Quality check** replaces the @ in Discord user, role and mass mentions with a full width ＠ so the reviewed copy cannot trigger those mentions. The node waits for Discord to confirm delivery before writing two `ready` rows to **Publish Queue**. The X content cell is a JSON array so post boundaries survive export. LinkedIn is plain text. Raw Sheet writes keep model content from becoming a spreadsheet formula. A human or an authorized scheduler owns final publication. Direct X publishing requires paid API access.

**One run row** runs once for all input items, so two queued channels produce one log entry. Rejected items go through **Rejected** first. Expiry goes straight to the log. Timestamps are UTC.

## Partial failure recovery

An Error Trigger starts a separate execution without access to the failed run’s Config node. **Get alert destination** calls the published main workflow using the workflow ID supplied by n8n. **Alert settings request** runs through Config and returns only the chat ID. This path stops before article processing. The handler reads the original error from **Workflow failed**. If the main workflow is unpublished, calls are restricted or Telegram itself is down, check **Executions** directly.

The separate [handler](../workflows/error-handler.json) formats workflow name, failed node, error and execution link when available. Trigger failures may lack a link. The main workflow saves failed executions. Treat history as sensitive because it contains source text and drafts. Keep Telegram access restricted and use an appropriate retention policy.

Discord and Sheets cannot commit atomically. If an approved run fails, open **Executions**, check the last successful node and compare the article URL in Discord, Publish Queue and Run Log. A timeout can occur after the remote service accepted the request. Reconcile the missing writes only, using the approved payload retained in **Read decision**. Restore the single log row from the execution timestamps and review fields. Avoid replaying a successful Discord post. If approval is missing, obtain a fresh review before delivery.

## Measuring the brief

1. Define a cycle consistently, including moderation, review, publishing and rework. Record hands-on minutes by task over comparable manual cycles.
2. Run the automated flow on comparable articles. Time human work separately, including verification, rejection follow-up, queued publishing and community duties.
3. Compare median active minutes per cycle and report the sample size and range. Track timeouts and failures alongside completed decisions. Use the fraction of completed decisions with `quality_passed_first_try` to identify prompt regressions.
4. `duration_seconds` measures wall time from processing an individual URL through the decision and delivery, before the log append. It includes approval delay and excludes time waiting for the feed poll. It cannot establish labor savings alone.

## Compatibility and verification

The reference install used n8n **2.50.23**, base nodes **2.50.20** and LangChain nodes **2.50.21**. Both files imported via `n8n import:workflow --separate --input=workflows/` in an isolated local instance. The HTML node extracted the [sample](../samples/input-article.md) from live Grass HTML. Local tests simulate response data. Credentialed Cloud delivery remains a live acceptance step.

The separate n8n Workflow SDK check returns one warning for Discord. Its generated schema checks `sendLegacy` against channel operations. In the installed Discord node, choosing **Webhook** hides the channel selector and exposes **Send a Message** as `sendLegacy`. The native node accepted the exported parameters. A test with a simulated network request verified the credential type, approved text and delivery confirmation option.

A local n8n rehearsal used a temporary copy with simulated external services and four input items. It exercised the real loop, HTML extraction, checks and decision branches. One approval reached the simulated Discord step and produced two queue rows. One rejection produced a rejection row. One timeout produced only a log entry. A duplicate skipped drafting. The three completed decisions each produced one log row.

In a separate test, the handler received a simulated failure and called a published local test workflow. It retrieved the configured chat ID and prepared a Telegram alert without running the article steps.

| Node group | Exported type versions |
| --- | --- |
| RSS Feed Trigger, Manual Trigger, Error Trigger, Sticky Note | 1 |
| Edit Fields, Loop Over Items, HTTP Request, HTML | 3.5, 3, 4.5, 1.3 |
| Code, IF, Google Sheets, Telegram | 2, 2.4, 4.7, 1.2 |
| Discord, Execute Sub-workflow, Execute Sub-workflow Trigger | 2, 1.4, 1.3 |
| Basic LLM Chain, OpenAI Chat Model, Anthropic Chat Model, Structured Output Parser | 1.9, 1.3, 1.6, 1.3 |

The model defaults are `gpt-4.1-mini` and `claude-sonnet-4-6`. Check availability in your provider account. Cloud versions and UI labels may differ. The JSON generator in [build-workflows.ts](../scripts/build-workflows.ts) keeps IDs stable across prompt edits. Rebuild, validate and reimport when changing source files.
