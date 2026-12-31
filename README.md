# Grass content automation

**One blog post → three channel drafts → one human decision.**

Grass / Wynd Labs estimates that producing and distributing content and running the community takes about **10 hours per cycle**. The brief targets **about 2 hours of hands-on work**. This independent portfolio project automates the blog distribution part of that cycle. Community moderation and the final X and LinkedIn posts still need people.

[Set up n8n Cloud](docs/SETUP.md) · [Read the design](docs/ARCHITECTURE.md) · [Record the demo](docs/DEMO-SCRIPT.md) · [Inspect sample drafts](samples/output-drafts.json)

## What happens after a post goes live?

```mermaid
flowchart TD
    RSS["Grass Learn RSS · hourly"] --> Read["Fetch article and check Run Log"]
    Manual["Manual URL"] --> Read
    Read -->|New URL| Draft["OpenAI or Anthropic · structured drafts"]
    Read -->|Seen| Skip["Skip"]
    Draft --> QA{"Quality check"}
    QA -->|First failure| Fix["Send issues and drafts back once"]
    Fix --> Draft
    QA -->|Pass or second failure| Review{"Telegram review"}
    Review -->|Approve| Discord["Post to Discord"]
    Discord --> Queue["Queue X and LinkedIn in Sheets"]
    Review -->|Reject| Rejected["Rejected sheet"]
    Review -->|24 hours| Log["Run Log"]
    Queue --> Log
    Rejected --> Log
```

- **Source-aware drafting.** The [Grass Learn RSS feed](https://www.grass.io/feed.xml) and a manual URL use the same extractor. A canonical URL lookup skips completed articles.
- **Editorial checks.** The [brand guide](prompts/brand-voice.md) and [task prompt](prompts/repurpose-prompt.md) are embedded in both model paths. Code checks length, links, format, placeholders and voice. One repair is allowed. Remaining issues go to the reviewer.
- **Human control.** The reviewer sees the full copy. Only approval sends to Discord and adds two `ready` rows to Google Sheets. X API publishing requires paid access. The queue is the handoff for a scheduler or a person.
- **Traceability.** Run Log records elapsed time, first-pass quality, retry count and disposition. The [error workflow](workflows/error-handler.json) alerts a private Telegram chat on automated failures.

## Before vs after

| Stage | Before | With this workflow |
| --- | --- | --- |
| Find the article | Monitor the blog and copy source text | Hourly polling, HTML extraction and duplicate check |
| Draft | Write a thread, announcement and professional post | Generate three formats and an editorial summary |
| Check | Count words and characters, check URLs and tone | Inspect warnings, verify claims and decide in Telegram |
| Distribute | Copy between apps | Discord posts on approval. X and LinkedIn go to Publish Queue |
| Report | Reconstruct the cycle afterward | Review a timestamped row for each completed decision |
| Whole cycle, including community work | **~10 h** brief estimate | **~2 h** target estimate, unmeasured |

No time savings have been measured. `duration_seconds` includes time waiting for a tap. [Measure reviewer effort separately](docs/ARCHITECTURE.md#measuring-the-brief) before reporting results.

## Quick start

1. Use a Cloud workspace with Variables. Follow [Setup](docs/SETUP.md) to create three Sheet tabs and a private test channel.
2. Import [error-handler.json](workflows/error-handler.json), then [blog-to-social.json](workflows/blog-to-social.json). Bind credentials, set the four variables and select the imported error workflow.
3. Run **Manual test** on the [sample article](samples/input-article.md). Check the source against the Telegram drafts before approving. Verify Discord, both queue rows and one log row.
4. Publish the main workflow when ready for hourly polling.

### Local development

Node.js 24 and npm run the checks. Cloud users can import the JSON directly.

```sh
npm ci
npm test
npm run validate
```

After editing the prompts, [quality checker](scripts/quality-check.ts), [node code](scripts/node-code.ts) or [graph](scripts/build-workflows.ts), run `npm run build` and repeat the checks. Commit the regenerated JSON with its sources. The validator fails on drift, broken references and suspected secrets. Never commit live exports with credentials or pinned data.

**Stack** · n8n, LangChain Basic LLM Chain, OpenAI or Anthropic, Structured Output Parser, Telegram, Discord webhooks, Google Sheets, TypeScript and Vitest.

## Screenshots

- [ ] Workflow canvas with intake, drafting, approval and delivery sections visible
- [ ] Private Telegram review with full thread and quality result
- [ ] Test Discord announcement beside the Publish Queue and Run Log

Capture these during the live test. Hide keys, approval links, chat IDs and private account details.

## What I'd build next

- Generate collateral from approved templates, with a preview before export.
- Group repeated Discord questions and draft FAQ replies for a moderator.
- Join engagement metrics to the article URL and compare prompt revisions against actual outcomes.

## Author

[Emperoar07 on GitHub](https://github.com/Emperoar07) · [@emperoar007 on X](https://x.com/emperoar007)
