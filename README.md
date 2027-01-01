# Sprout

Turn one blog post into approved posts for every channel, in your brand's voice.

I built Sprout as a case study for the way Grass shares its blog posts. Grass is the example brand. Sprout does the reading, writing and routine checks so a person can focus on the facts and decide what to publish.

## Demo

**GIF** · Add a short clip here showing a Telegram approval and the post appearing in Discord.

**Video** · Add the link to the two minute recording here.

[Read the recording script](docs/DEMO-SCRIPT.md) · [See the sample drafts](samples/output-drafts.json) · [Set up Sprout](docs/SETUP.md)

## What would you check?

In [one Grass article](samples/input-article.md), the team tested four services on 100 web pages. All four could read the same 50 pages. Those were the pages Grass used to compare speed.

A draft saying the speed test covered all 100 pages would sound convincing and still be wrong. That’s where I’d spend my review time. Sprout can count the characters and check the links.

## How it works

```mermaid
flowchart TD
    Feed["Check the Grass blog every hour"] --> Read["Read the article"]
    Manual["Paste a link"] --> Read
    Read --> Seen{"Already reviewed?"}
    Seen -->|Yes| Skip["Skip the article"]
    Seen -->|No| Draft["Write for X, Discord and LinkedIn"]
    Draft -->|No drafts| Alert["Record the problem and send an alert"]
    Draft -->|Drafts ready| Check{"Does the copy pass?"}
    Check -->|First issue| Fix["Ask for one rewrite"]
    Fix --> Draft
    Check -->|Pass or second check| Review{"Review in Telegram"}
    Review -->|Approve| Discord["Post to Discord"]
    Discord --> Queue["Save X and LinkedIn in Google Sheets"]
    Review -->|Reject| Rejected["Save the rejection"]
    Review -->|No reply in 24 hours| Log["Record the outcome"]
    Queue --> Log
    Rejected --> Log
```

1. **Find the article.** Sprout checks the [Grass blog](https://www.grass.io/feed.xml) every hour. You can also paste a link.
2. **Write the drafts.** Sprout tries Gemini first. If it cannot finish, Sprout tries Groq and then OpenRouter. Each service gets a second try. They all use the same [voice guide](prompts/brand-voice.md) and [writing instructions](prompts/repurpose-prompt.md).
3. **Check the copy.** Sprout checks length, links and wording. It asks for one rewrite if something needs fixing. You see any remaining issues in Telegram along with the full drafts and the name of the service that wrote them.
4. **Decide what goes out.** Approve to post to Discord and save the other two drafts in Google Sheets. Reject or wait 24 hours and nothing goes out.
5. **Keep a record.** Sprout records the decision, the writing service, the time taken and whether the first draft passed. If every service fails, you get an alert. You can try the same article again.

X charges for access to its publishing tools. You can pick up the approved X and LinkedIn drafts in Google Sheets and publish them yourself or use a scheduling tool.

## Before and after

Grass and Wynd Labs estimate that content and community work takes about **10 hours per cycle**. Their goal is **about 2 hours**. Sprout covers sharing blog posts. People still answer community questions, review the drafts and publish the final X and LinkedIn posts.

| Task | Before | With Sprout |
| --- | --- | --- |
| Find a post | Check the blog and copy the text | Sprout finds the post |
| Write | Start three drafts from scratch | Review three drafts together |
| Check | Count words, check links and review claims | Read the warnings and check the facts |
| Publish | Copy each post into a different app | Approve in Telegram and pick up the two saved posts |
| Track progress | Piece together what happened later | Read the log |
| Whole cycle | About 10 hours, estimated | About 2 hours, the goal |

**I haven’t measured the savings yet.** If a draft sits in Telegram for an hour before you spend five minutes reading it, the log includes both. Here’s [how I’d measure the time people actually spend](docs/ARCHITECTURE.md#measuring-the-brief).

## Quick start

1. Start an n8n Cloud trial and follow the [setup guide](docs/SETUP.md). It covers free keys, account limits and a private test channel.
2. Import [Sprout: Error Alerts](workflows/error-handler.json) and [Sprout: Blog to Social](workflows/blog-to-social.json). Choose the first workflow as the one that handles errors.
3. In **Config**, enter your chat ID and spreadsheet ID. The default tries three services. Check which Groq model your free account can use. Save the private Discord link in **Discord Webhook**.
4. Choose **Manual test** to try the [sample article](samples/input-article.md). Check the facts before you approve.
5. Look for one Discord message, two rows in **Publish Queue** and one row in **Run Log**. Publish the main workflow when you’re ready for hourly checks and automatic alerts.

## Screenshots

| View | What to capture after the live test |
| --- | --- |
| n8n | The steps from article to approval |
| Telegram | The drafts, checks and decision buttons |
| Discord and Google Sheets | The announcement, both saved drafts and the log entry |

Keep account details, private links and keys out of the images.

## Tools I used

n8n connects Telegram, Discord and Google Sheets. Gemini, Groq and OpenRouter are the default writing services. You can choose OpenAI or Anthropic if you have a paid account. I used TypeScript to build the workflow files and Vitest to check them. The [design guide](docs/ARCHITECTURE.md) explains each step.

## Run the checks on your computer

You can import the files directly into n8n Cloud. To change the code, install Node.js 24 and run these commands in the project folder.

```sh
npm ci
npm test
npm run validate
```

After editing the [steps](scripts/node-code.ts), [checks](scripts/quality-check.ts), [connections](scripts/build-workflows.ts) or writing instructions, run `npm run build`. Repeat the checks and save the new workflow files with your changes. Keep account details and private test data out of Git.

## What I’d build next

1. Turn approved copy into graphics using the brand’s templates.
2. Group common Discord questions and draft answers for a moderator.
3. See which posts get useful replies and use those findings to improve the writing instructions.

## License

The [MIT License](LICENSE) covers the code and workflows. The [sample article](samples/input-article.md) belongs to Grass.

## Author

[Emperoar07 on GitHub](https://github.com/Emperoar07) · [@emperoar007 on X](https://x.com/emperoar007)
