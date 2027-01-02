# <img src="assets/SproutStem.svg" alt="Sprout" width="230">

Turn one blog post into approved posts for every channel, in your brand's voice.

I built Sprout as a case study for the way Grass shares its blog posts. Grass is the example brand. Sprout does the reading, writing and routine checks so a person can focus on the facts and decide what to publish.

## See it in action

[Watch the two minute Sprout demo](https://www.youtube.com/watch?v=95sKlZhBdXs)

[Read the recording script](docs/DEMO-SCRIPT.md) · [See the sample drafts](samples/output-drafts.json) · [Set up Sprout](docs/SETUP.md)

## What would you check?

In [one Grass article](samples/input-article.md), the team tested four services on 100 web pages. All four could read the same 50 pages. Those were the pages Grass used to compare speed.

A draft saying the speed test covered all 100 pages would sound convincing and still be wrong. That’s where I’d spend my review time. Sprout counts characters and checks links, but a person still checks the facts.

## How it works

1. Send your bot a [Grass blog](https://www.grass.io/learn/) article in Telegram. Sprout checks the first link in your message. It only accepts article links that start with `https://www.grass.io/learn/`. You can also paste a link in n8n or let Sprout check the blog every hour. Sprout skips articles already saved or reviewed.
2. Sprout writes a post for each channel using your [voice guide](prompts/brand-voice.md) and [writing instructions](prompts/repurpose-prompt.md).
3. Sprout stops if a draft is empty. It corrects links, checks the wording and asks for one rewrite if needed. The LinkedIn post must have 120 to 180 words before it can go to review. Sprout saves the cover in Google Drive and the drafts in Google Sheets, then sends you a private **Review drafts** link in Telegram.
4. Open the link and check the facts and any warnings. Every box starts empty. Check the cover above the drafts. Tick **Remove image** for one post or for all the posts you select. Choose Discord, LinkedIn, Telegram or X, then select **Approve**. Without an X connection, Sprout saves the thread in **Publish Queue** for you to share later.
5. The results show what went out, what failed and what went into the queue. Come back through the same link or your private drafts page to finish the rest. A failed post stays available. **Reject** closes the remaining drafts. You can leave a reason.

## What happens to the cover?

Sprout uses the blog’s own image. It checks the feed first, then the cover the article shares with other sites, then the first image in the article. It never makes a new image.

Sprout downloads the cover once. You see the saved copy before you approve. Discord shows it with the announcement. LinkedIn includes it in the post. Telegram sends a photo with a caption. X puts it on the first post of the thread when your account has upload access. A queued thread keeps the image details for later.

If Sprout cannot find, download or save a usable cover, the drafts still go out as text when you approve. **Drafts** tells you what happened. Check the [account and image settings](docs/SETUP.md#cover-settings) before your first run.

## Before and after

Grass and Wynd Labs estimate that content and community work takes about **10 hours per cycle**. Their goal is **about 2 hours**. Sprout covers sharing blog posts. People still answer community questions, review the drafts and share any queued X threads.

| Task | Before | With Sprout |
| --- | --- | --- |
| Find a post | Check the blog and copy the text | Sprout finds the post |
| Write | Start each post from scratch | Review all four drafts together |
| Check | Count words, check links and review claims | Read the warnings and check the facts |
| Publish | Copy each post into a different app | Choose the channels and approve once |
| Track progress | Piece together what happened later | Read the log |
| Whole cycle | About 10 hours, estimated | About 2 hours, the goal |

**I haven’t measured the savings yet.** If a draft waits for review for an hour before you spend five minutes reading it, the log includes both. Here’s [how I’d measure the time people actually spend](docs/ARCHITECTURE.md#measuring-the-brief).

## Quick start

1. Start an n8n Cloud trial and follow the [setup guide](docs/SETUP.md). It covers free keys, account limits and a private test channel.
2. Import [Sprout: Error Alerts](workflows/error-handler.json) and [Sprout: Blog to Social](workflows/blog-to-social.json). Choose the first workflow as the one that handles errors.
3. Follow the guide to connect your accounts, fill in **Config** and publish the main workflow. Keep your spreadsheet and review links private.
4. Choose **Manual test** to try the [sample article](samples/input-article.md). Read the drafts and check the numbers against the article.
5. Select just your test channel and approve. Check the message and the entry in **Run Log**. Open the review again to see what is left.

## Tools I used

n8n connects Google Drive, Google Sheets, Discord, LinkedIn, Telegram and X. I used TypeScript to build the workflow files and Vitest to check them. The [design guide](docs/ARCHITECTURE.md) explains each step.

## Run the checks on your computer

You can import the files directly into n8n Cloud. To change the code, install Node.js 24 and run these commands in the project folder.

```sh
npm ci
npm run build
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

Lateef Bolaji Ibrahim (0xB)

[LinkedIn](https://www.linkedin.com/in/lateef-bolaji-ibrahim-b94916230/) · [GitHub](https://github.com/Emperoar07) · [X](https://x.com/emperoar007)
