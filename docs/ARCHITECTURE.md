# How Sprout works

Sprout turns each article into posts for Discord, LinkedIn, Telegram and X. Grass is the example brand. You decide where to share each post.

## Reading an article

Sprout checks the [Grass blog](https://www.grass.io/feed.xml) hourly. You can also paste an article link in n8n or message the bot in Telegram. Each article gets its own review. The next article can start as soon as the private link goes out.

Sprout only accepts article links that start with `https://www.grass.io/learn/`. The hourly check skips other links and keeps reading the rest of the feed. If you paste a different link in n8n, Sprout tells you which address to use. It never follows a link to another site to read an article.

**Telegram Trigger** listens for new messages. **Extract first URL** takes the first web link from the text. Without a link the run stops quietly. If that link is outside the Grass blog, **Reply unsupported link** explains which links work and the run ends.

For a Grass article, **Reply got it** replies in the original chat. If the reply fails, drafting stops. Once Telegram confirms the reply, **Restore URL** passes the original article link to **Config**. Only the reviewer’s chat receives the private review link.

Sprout keeps up to 12,000 characters of article text. It checks the main article link against **Drafts** and **Run Log**. A saved draft or an earlier decision stops a repeat. A writing failure still allows another try.

## Choosing a writing service

The default setting is `free_fallback`. Sprout asks Gemini first. If the call fails or the reply cannot be read, Sprout waits two seconds and asks Gemini once more. Two failed attempts send the same request to Groq. OpenRouter gets the same chance if Groq fails. As soon as one service returns a usable set of drafts, Sprout stops trying other services.

Sprout starts with Gemini 3.5 Flash Lite. Groq uses GPT OSS 120B. The free allowance depends on your account. See the [setup guide](SETUP.md) for limits and account settings.

If you choose `openai` or `anthropic`, Sprout tries only that account. Both get the same second chance. The default never switches to either paid account.

### Why the services have separate steps

The n8n **Basic LLM Chain** step sends instructions to a writing service. Its built in backup setting accepts only one other model. It also leaves the name of the service that answered out of the result. Sprout needs two backups and a reliable record of who wrote the drafts.

Each writing step uses **Retry On Fail** with two total attempts and **Continue (using error output)**. The second exit leads to the next service or to the failure log. Libraries inside a service may also repeat network requests. The limit of two applies to attempts made by the workflow. A provider may count more requests.

All five services use the same [voice guide](../prompts/brand-voice.md) and [writing instructions](../prompts/repurpose-prompt.md). Sprout asks each service to identify the main topic from the title and body, use only facts from the article and keep all four fields on that topic.

Sprout handles one article at a time. **Draft input** passes that article to the writer. For a rewrite it also includes the previous drafts and the list of changes. If a service fails, **Groq input** or **OpenRouter input** restores the request for that attempt. This keeps the error message out of the writing instructions. If the article is missing, the writing step reads it from **Clean article** for the current run.

The **Structured Output Parser** checks the shape of the reply. It requires the same four fields from every service.

| Field | What goes in it |
| --- | --- |
| `x_thread` | A list of posts for X |
| `discord_announcement` | One announcement for Discord |
| `linkedin_post` | One post for LinkedIn |
| `summary_for_reviewer` | Two sentences about the article and the writing angle |

Sprout records the service that wrote the final version in the `llm_provider` column of **Drafts** and **Run Log**.

## Checking the writing

Sprout stops before review if the X thread is empty or any X, Discord or LinkedIn post is blank. This also applies to a rewrite. Sprout ends Discord, Telegram, LinkedIn and the last X post with “Read the full article:” on its own line. The original article address goes on the next line. Both lines count toward the length limits. If Telegram needs a shorter message, Sprout shortens only the announcement.

The [writing checks](../scripts/quality-check.ts) count posts, characters and words after the links are corrected. They look for missing links, unfinished text, hype, emoji and dashes. Sprout also makes Discord mentions harmless before showing the reviewer the draft. A person still needs to check facts and decide whether the writing sounds right.

| What happened | What Sprout does |
| --- | --- |
| The first draft passes | Send it for review |
| The first draft has issues | Ask for one rewrite using the article, the earlier drafts and the list of issues |
| LinkedIn is under 120 words or over 180 | Ask for a rewrite that adds details from the article or cuts repetition. Count the label and link too. |
| The rewrite is still outside the LinkedIn word limit | Stop before sending the review and report the word count |
| The rewrite has other issues | Show them on the review page so the reviewer can decide |
| No service can finish the draft or rewrite | Record `llm_failed` and send an alert without any drafts |

A rewrite starts with the first service in the selected order. The field `llm_retries` counts only editorial rewrites. It is zero or one. Switching services does not use the rewrite.

After saving the drafts, Sprout tries to send the private review link up to three times. It waits one second between attempts. Trying again does not write or save the drafts again.

## Keeping the original cover

The hourly check reads the image attached to the feed item. A second reading of the feed keeps the `media:content` field that n8n normally leaves out. Sprout looks for an image attachment first, then media content, then the page’s `og:image`, then the first image in the article. Pasted links start with the page.

After the writing checks, Sprout downloads the chosen file once. It checks the file type and size, saves the original in a private Google Drive folder and records the source address, file ID and result in **Drafts**. A missing file leaves the writing and review steps intact.

The review opens the saved file after checking the private key. A submission can only include an image the page offered. The reviewer can remove it for one channel or the whole selection. Sprout reads the saved copy once for that submission and shares the file across the selected steps. The next review starts with fresh choices.

Discord displays the attached file in the message. LinkedIn uploads it through the Images service and includes its ID in the post. Telegram sends a photo, with a second message for long announcements. X uploads once and attaches the returned number to the first post only. For a queued thread Sprout keeps the source address and saved file ID. Removing the image leaves both queue fields empty.

## Reviewing and publishing

Telegram sends the title, a short summary, the result of the writing checks and a private **Review drafts** link. The page and the form both check the random key stored with that draft. The drafts page has a separate key and lists up to 50 recent reviews. Keep both kinds of links private.

Sprout reads the sheet again when you approve. It accepts only channels marked `not_posted` or `failed` and uses the saved text. A stale selection sends nothing. A rejection closes the remaining posts and saves your reason if you gave one.

Each channel has a separate path. Sprout saves its status and post link before trying the next channel. A failed post stays available. If you leave X disconnected, Sprout marks the thread `queued` and saves it in **Publish Queue**. With X connected, each post replies to the last. Sprout saves the confirmed post numbers so a retry can continue a partial thread.

Each decision gets its own **Run Log** row with the draft number, time, writing service, decision and channels posted, queued or failed. Times use UTC.

## When a step fails

If writing fails after the last attempt, Sprout records `llm_failed` in `decision` and `none` in `llm_provider`. It sends **Sprout: run failed** to Telegram with the article link and the services it tried. It skips the approval request and all publishing steps. After you check access and limits, you can try the same article again.

Other failures during automatic runs start **Sprout: Error Alerts**. This workflow asks the published main workflow for the chat ID. **Alert settings request** reads Config and returns only that number. It never starts an article. The alert shows the workflow, the step, the error and a link to the run when available. If Telegram is down or the main workflow is unpublished, check **Executions** directly. Keep access to that history private.

A service may accept a post before Sheets saves the result. Check the channel and **Drafts** before trying again. Restore the link and set the status to `posted` for a post you can confirm. Check for a partial X thread before retrying. Have one reviewer submit at a time. Two people submitting together could both read the same old status.

## Measuring the brief

1. Decide which tasks count as a cycle. Include community work, review, writing, changes and publishing.
2. Time those tasks by hand for several articles. Repeat with Sprout on similar articles. Record the minutes people actually work.
3. Compare the middle result in each group and report the number of articles and range of times. Include failures and rejected drafts. For completed reviews, `quality_passed_first_try` tells you whether the first draft passed.
4. The field `duration_seconds` includes waiting for the reviewer. It leaves out the time before the hourly check. It cannot show labor savings by itself.

## What I tested

I used n8n 2.50.23 on a local computer. The writing step was version 1.9 and the reply checker was version 1.3. The OpenRouter step uses OpenAI Chat Model version 1 because it lets you set the service address on the step itself. Keep the same address in its separate credential.

A local rehearsal used saved article text and simulated service replies. It covered all three writing services, a rewrite, an alert and a repeat article. In Chrome I checked the private pages, sent a selection, reopened a failed channel and rejected the rest. These checks used local n8n. No live posts went out.

The n8n software kit gives a warning for each Discord step. It checks the action against a list of channel settings. The installed Discord step accepts **Send a Message** with **Webhook** selected. I tested the original Grass cover on the local page and checked the requests for all four channels with simulated replies. These checks did not use live posting accounts.

A live run on n8n Cloud still needs your accounts. The [setup guide](SETUP.md) walks through that test.
