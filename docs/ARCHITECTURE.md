# How Sprout works

Sprout turns one article into three drafts. Grass is the example brand. Its blog supplies the articles and its writing guide sets the tone. A reviewer makes the final decision in Telegram.

```mermaid
flowchart TD
    Feed["Grass blog"] --> Config["Config"]
    Manual["Pasted link"] --> Config
    Config --> Start["Read one article and check the log"]
    Start -->|Already reviewed| Next["Move to the next article"]
    Start -->|New or failed before| Choice{"Which service?"}
    Choice -->|Default| Gemini["Gemini"]
    Gemini -->|Two failed attempts| Groq["Groq"]
    Groq -->|Two failed attempts| Router["OpenRouter"]
    Choice -->|Paid account selected| Paid["OpenAI or Anthropic"]
    Gemini -->|Success| Check["Check the drafts"]
    Groq -->|Success| Check
    Router -->|Success| Check
    Paid -->|Success| Check
    Router -->|Two failed attempts| Failed["Log the failure and send an alert"]
    Paid -->|Two failed attempts| Failed
    Failed --> Next
    Check -->|First issue| Fix["Send the article, drafts and issues"]
    Fix --> Choice
    Check -->|Pass or second check| Wait["Wait for a decision in Telegram"]
    Wait --> Seen{"Already handled during the wait?"}
    Seen -->|Yes| Next
    Seen -->|No| Decision{"Decision"}
    Decision -->|Approve| Discord["Post on Discord"]
    Discord --> Queue["Save X and LinkedIn in Sheets"]
    Decision -->|Reject| Rejected["Record the rejection"]
    Decision -->|No reply in 24 hours| Log["Record the outcome"]
    Queue --> Log
    Rejected --> Log
    Log --> Next
    Error["Other automatic errors"] --> Alert["Sprout: Error Alerts"]
```

## Reading an article

n8n calls each step a node. In **Sprout: Blog to Social**, two starting points lead to **Config**. The first checks the [Grass blog feed](https://www.grass.io/feed.xml) every hour. The second lets you paste a link when you want to try a particular article. Use it for older posts too.

**Config** keeps the incoming link and supplies four settings. They tell Sprout which writing service to use, which free model to request from OpenRouter, which Telegram chat to contact and which spreadsheet to use. Keys and the private Discord link stay in saved credentials.

**One article** processes one post at a time. This keeps each approval tied to one article. A long wait can delay the next post in the same group.

**Fetch article** allows 30 seconds per attempt and up to three more tries. Sprout looks for the article body first, then the main part of the page. It removes menus, scripts and footers. It keeps up to 12,000 characters to limit the amount of text it sends to the writing service. If the date is missing, it leaves that field empty. If it cannot read the article, it stops.

## Avoiding repeat posts

Sprout uses the main link the page gives for the article. If the page omits it, Sprout uses the link it received. **Find prior run** looks for that link in **Run Log**. An approval, rejection or expired request counts as a completed review. A writing failure leaves the article open for another try.

After the reviewer replies, **Recheck after wait** checks the log again. This catches another review that finished during the wait. Both checks look at every match because a failure can appear before a later approval. If two reviews finish at exactly the same time, both could still post. For a busy team, I would reserve each link in a database before sending a review.

## Choosing a writing service

The default setting is `free_fallback`. Sprout asks Gemini first. If the call fails or the reply cannot be read, Sprout waits two seconds and asks Gemini once more. Two failed attempts send the same request to Groq. OpenRouter gets the same chance if Groq fails. As soon as one service returns a usable set of drafts, Sprout stops trying other services.

The free allowance depends on the account. Google now sends requests for Gemini 2.5 Flash to Gemini 3.5 Flash Lite. Groq lists Llama 3.3 70B for Enterprise. For a free Groq account, choose an available model such as GPT OSS 120B. See the [setup guide](SETUP.md) for limits and account settings.

If you choose `openai` or `anthropic`, Sprout tries only that account. Both get the same second chance. The default never switches to either paid account.

### Why the services have separate steps

The n8n **Basic LLM Chain** step sends instructions to a writing service. Its built in backup setting accepts only one other model. It also leaves the name of the service that answered out of the result. Sprout needs two backups and a reliable record of who wrote the drafts.

Each writing step uses **Retry On Fail** with two total attempts and **Continue (using error output)**. The second exit leads to the next service or to the failure log. Libraries inside a service may also repeat network requests. The limit of two applies to attempts made by the workflow. A provider may count more requests.

All five steps read the same [voice guide](../prompts/brand-voice.md) and [writing instructions](../prompts/repurpose-prompt.md). Each reads the latest **Draft input** directly. The next service sees the original article and any requested changes. It never receives the previous service’s error message or the chat and spreadsheet settings.

The **Structured Output Parser** checks the shape of the reply. It requires the same four fields from every service.

| Field | What goes in it |
| --- | --- |
| `x_thread` | A list of posts for X |
| `discord_announcement` | One announcement for Discord |
| `linkedin_post` | One post for LinkedIn |
| `summary_for_reviewer` | Two sentences about the article and the writing angle |

Sprout adds `llm_provider` after the reply passes this check. It reads the name of the step that delivered the drafts. If a rewrite comes from a different service, Telegram and **Run Log** show the service that wrote the final version.

## Checking the writing

The [writing checks](../scripts/quality-check.ts) count posts, characters and words. They look for missing links, unfinished text, hype, emoji and dashes. Links keep their original punctuation. Sprout also makes Discord mentions harmless before showing the reviewer the draft. A person still needs to check facts and decide whether the writing sounds right.

| What happened | What Sprout does |
| --- | --- |
| The first draft passes | Send it for review |
| The first draft has issues | Ask for one rewrite using the article, the earlier drafts and the list of issues |
| The rewrite still has issues | Show them in Telegram so the reviewer can decide |
| No service can finish the draft or rewrite | Record `llm_failed` and send an alert without any drafts |

A rewrite starts with the first service in the selected order. The field `llm_retries` counts only editorial rewrites. It is zero or one. Switching services does not use the rewrite.

## Reviewing and publishing

The Telegram request starts with **Sprout: drafts ready for review**. It includes the article, the service that wrote the drafts, the checks, the angle and all three pieces of copy. Long reviews arrive in numbered parts followed by one decision request.

Only a clear approval lets Sprout publish. A rejection goes to **Rejected**. The two buttons do not collect a reason, so that cell is normally empty. Sprout keeps a reason if supplied. After 24 hours without a reply, it records `expired`. A missing or unreadable reply also leaves the drafts unpublished.

**Post to Discord** uses the saved **Discord Webhook** account. Sprout waits for confirmation before saving two `ready` rows in **Publish Queue**. The X row keeps the posts in a list so each one stays separate. The LinkedIn row holds plain text. Sheets stores the copy as text so it cannot turn into a formula. X charges for direct publishing access, so the reviewer or a scheduling tool finishes the work.

**Run Log** gets one row for the article. The two saved drafts share that row. It includes the decision, the final writing service and the time from the start of processing through delivery. All times use UTC.

## When a step fails

If writing fails after the last attempt, Sprout records `llm_failed` in `decision` and `none` in `llm_provider`. It sends **Sprout: run failed** to Telegram with the article link and the services it tried. It skips the approval request and all publishing steps. After you check access and limits, you can try the same article again.

Other failures during automatic runs start **Sprout: Error Alerts**. This workflow asks the published main workflow for the chat ID. **Alert settings request** reads Config and returns only that number. It never starts an article. The alert shows the workflow, the step, the error and a link to the run when available. If Telegram is down or the main workflow is unpublished, check **Executions** directly. Keep access to that history private.

Discord can accept a post before Sheets saves the rows. If a run stops, check the channel, both saved posts and the log before trying again. Use the approved copy under **Read decision** to restore only what is missing. Never repeat a successful Discord post. Without a recorded approval, get a fresh review first.

## Measuring the brief

1. Decide which tasks count as a cycle. Include community work, review, writing, changes and publishing.
2. Time those tasks by hand for several articles. Repeat with Sprout on similar articles. Record the minutes people actually work.
3. Compare the middle result in each group and report the number of articles and range of times. Include failures and expired requests. For completed reviews, `quality_passed_first_try` tells you whether the first draft passed.
4. The field `duration_seconds` includes waiting for the reviewer. It leaves out the time before the hourly check. It cannot show labor savings by itself.

## What I tested

I used n8n 2.50.23 on a local computer. The writing step was version 1.9 and the reply checker was version 1.3. The OpenRouter step uses OpenAI Chat Model version 1 because it lets you set the service address on the step itself. Keep the same address in its separate credential.

A local rehearsal used saved article text and simulated service replies. It covered Gemini, Groq and OpenRouter, a rewrite that changed services, a failure alert and an article already reviewed. It also checked approval, rejection and expiry. A separate test confirmed that the alert workflow could read the chat ID from the published test workflow.

The n8n software kit gives one warning about the Discord step. It checks the action against a list of channel settings. The installed Discord step accepts **Send a Message** with **Webhook** selected. I checked the message and the request for delivery confirmation with a simulated connection.

A live run on n8n Cloud still needs your accounts. The [setup guide](SETUP.md) walks through that test.
