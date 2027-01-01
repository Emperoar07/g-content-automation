# One Grass blog post, three social drafts

When Grass publishes a blog post, someone has to turn it into a thread for X, a short announcement for Discord and a post for LinkedIn. Then they have to check every claim, count the words and make sure the links work.

I built this project to give that person a head start. The drafts arrive together in Telegram, along with the original article and a short explanation of the angle. **You decide what goes out.**

[Try it in n8n](docs/SETUP.md) · [See the sample drafts](samples/output-drafts.json) · [Read the demo script](docs/DEMO-SCRIPT.md)

## Demo

**GIF** · After the live test, add a short clip here showing the Telegram review and the post appearing in Discord.

**Video** · Add the link to the two minute recording here. Follow the [recording guide](docs/DEMO-SCRIPT.md) to show the full run.

## What a review looks like

Take this [Grass post about the Contents API](samples/input-article.md). Grass tested how well four services could read 100 web pages. All four could read the same 50 pages, so Grass used those 50 to compare speed.

That distinction matters. A post saying the speed test covered all 100 pages would sound convincing and still be wrong. Checking that detail is a good use of a reviewer’s time. Counting characters in six posts is something the workflow can do.

## How it works

```mermaid
flowchart TD
    Feed["Check the Grass blog every hour"] --> Read["Read the article"]
    Manual["Paste a link"] --> Read
    Read --> Seen{"Already reviewed?"}
    Seen -->|Yes| Skip["Skip this article"]
    Seen -->|No| Draft["Write three drafts"]
    Draft --> Check{"Does the copy pass the checks?"}
    Check -->|First failure| Fix["Try one rewrite"]
    Fix --> Check
    Check -->|Pass or second failure| Review{"Review in Telegram"}
    Review -->|Approve| Discord["Post to Discord"]
    Discord --> Queue["Save X and LinkedIn drafts in Google Sheets"]
    Review -->|Reject| Rejected["Save the rejection"]
    Review -->|No reply in 24 hours| Log["Record the outcome"]
    Queue --> Log
    Rejected --> Log
```

1. **Find the article.** n8n checks the [Grass blog feed](https://www.grass.io/feed.xml) every hour. You can also paste a link. It skips articles already in the log.
2. **Write the drafts.** OpenAI or Anthropic follows the same [voice guide](prompts/brand-voice.md) and [writing instructions](prompts/repurpose-prompt.md).
3. **Check the copy.** The workflow checks length, links and wording. If something needs fixing, the model gets one more try. You see any remaining problems alongside the drafts.
4. **Make the call.** Approve to post to Discord and save the other two drafts in Google Sheets. Reject or leave the request unanswered for 24 hours and nothing gets published.
5. **Keep a record.** The spreadsheet shows your decision, how long the run took and whether the first draft passed. If an automatic run fails, you get a Telegram alert.

X charges for access to its publishing API. The spreadsheet gives you a place to pick up the approved X and LinkedIn copy and publish it yourself or through a scheduling tool.

## Before and after

Grass and Wynd Labs estimate that content and community work takes about **10 hours per cycle**. Their goal is **about 2 hours**. This project covers sharing blog posts. People still handle community questions, approval and the final posts on X and LinkedIn.

| Task | Before | With this workflow |
| --- | --- | --- |
| Find a post | Check the blog and copy the text | The article arrives automatically |
| Write | Start three drafts from scratch | Review three drafts together |
| Check | Count words, check links and review claims | Read any warnings and check the facts |
| Publish | Copy each post into a different app | Approve in Telegram, then pick up the two saved posts |
| Track progress | Piece together what happened later | Read one row in the log |
| Whole cycle | About 10 hours, estimated | About 2 hours, the goal |

**I haven’t measured the time saved yet.** If a draft sits in Telegram for an hour before you spend five minutes reading it, the log includes both. Here’s [how I’d measure the time people actually spend](docs/ARCHITECTURE.md#measuring-the-brief).

## Quick start

1. Start an n8n Cloud trial. The [setup guide](docs/SETUP.md) walks you through connecting your accounts and creating a private test channel.
2. Import the [error alerts](workflows/error-handler.json) first, then the [main workflow](workflows/blog-to-social.json). Choose the imported error workflow in Settings.
3. Open **Config** and pick OpenAI or Anthropic. Fill in your Telegram chat ID and spreadsheet ID. Save the private Discord link in the **Discord Webhook** credential on **Post to Discord**.
4. Choose **Manual test** to try the [sample article](samples/input-article.md). Compare the Telegram drafts with the source before you approve.
5. Look for one Discord message, two rows in **Publish Queue** and one entry in **Run Log**. Publish the main workflow when you’re ready for hourly checks and automatic alerts.

## Screenshots

| View | Screenshot to add after the live test |
| --- | --- |
| n8n | The full workflow from article to approval |
| Telegram | The drafts and the reviewer’s options |
| Discord and Google Sheets | The published announcement, both saved drafts and the log entry |

Keep private chat details, approval links and account information out of the images.

## Tools I used

n8n connects Telegram, Discord and Google Sheets. OpenAI or Anthropic writes the drafts. I used TypeScript to build the workflow files and Vitest to check how they behave. The [technical guide](docs/ARCHITECTURE.md) explains each step and how to recover if a service fails.

### Run the checks locally

You can import the files into n8n Cloud directly. If you want to change the code, install Node.js 24 and run these commands in the project folder.

```sh
npm ci
npm test
npm run validate
```

After editing the prompts, [quality checks](scripts/quality-check.ts), [workflow steps](scripts/node-code.ts) or [connections](scripts/build-workflows.ts), run `npm run build` and repeat the checks. Save the updated workflow files with your changes. Keep account details and private test data out of Git.

## What I’d build next

1. Turn approved copy into graphics using Grass templates.
2. Group common Discord questions and draft answers for a moderator to review.
3. Compare which posts get useful replies and use those findings to improve the writing instructions.

## License

The [MIT License](LICENSE) covers the code and workflows. The [sample article](samples/input-article.md) belongs to Grass.

## Author

[Emperoar07 on GitHub](https://github.com/Emperoar07) · [@emperoar007 on X](https://x.com/emperoar007)
