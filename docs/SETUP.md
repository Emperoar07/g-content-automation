# Set up Sprout on n8n Cloud

Use a private Telegram chat, a test spreadsheet and a Discord channel that only you can see. You can try Sprout without a paid n8n plan. Each writing service sets its own limits. Check the account you choose before you send it an article.

## 1. Open your workspace

1. Go to [n8n Cloud](https://n8n.io/cloud/), choose **Start for free**, register and verify your email.
2. Open **Overview** and choose your personal project. Keep both Sprout workflows and all the accounts they use in this project.

A workflow is a set of steps. n8n calls each step a **node**. A **trigger** starts a run. You can see past runs in **Executions**. A **credential** lets n8n sign in to a service. **Config** is where you choose your settings. Leave the parts starting with `={{` alone. They tell n8n where to find information when it runs.

## 2. Prepare Google Sheets

1. Create a [blank spreadsheet](https://sheets.new) and name it **Sprout test**.
2. Use the **+** button to make three tabs in total. Double click each tab and give it the name shown below.
3. Paste each line into cell **A1** on the matching tab. Check that each name has its own cell. Leave the rest empty.

**Drafts**

```text
draft_id	review_token	article_title	article_url	started_at	created_at	x_thread	discord_announcement	linkedin_post	telegram_post	summary_for_reviewer	issues	llm_retries	llm_provider	quality_passed_first_try	rejected_at	x_ids	discord_status	discord_link	linkedin_status	linkedin_link	telegram_status	telegram_link	x_status	x_link	image_url	image_file_id	image_note	discord_image_note	linkedin_image_note	telegram_image_note	x_image_note
```

**Publish Queue**

```text
date	article_url	channel	content	status	draft_id	image_url	image_file_id
```

**Run Log**

```text
article_url	started_at	finished_at	duration_seconds	quality_passed_first_try	llm_retries	decision	llm_provider	draft_id	decided_at	reason	channels_posted	channels_failed	channels_queued	save_warning
```

4. Copy the long ID between `/d/` and `/edit` in the address bar. Save it for `SHEET_ID`.
5. If you used the earlier version, add **Drafts** and add only the missing columns to the other two tabs. Keep your old rows. New reasons go in **Run Log**. You can keep the old **Rejected** tab for reference.

Keep the sheet private. Anyone who can read **Drafts** can open a review and publish posts. Only give editing access to people you trust to change the copy.

## 3. Import the two workflows

1. Download the Sprout project and open the **workflows** folder. In your n8n project choose **Workflows → Create workflow**. Open the **…** menu at the top right and choose **Import JSON**. Some versions call it **Import from File**.
2. Select [Sprout: Error Alerts](../workflows/error-handler.json) and save it. Create a second blank workflow, import [Sprout: Blog to Social](../workflows/blog-to-social.json) and save it. Keep it unpublished while you set it up.
3. In **Sprout: Blog to Social**, open **… → Settings → Error Workflow**. Choose **Sprout: Error Alerts** and set **Save failed production executions** to **Save**. Save the settings. Choose the alert workflow again even if a value is already there. n8n can assign new IDs during import.
4. If you limit which workflows can call this one, allow **Sprout: Error Alerts**. Use that alert workflow only with Sprout.

## 4. Connect the writing services

Click a step named below. Open **Parameters → Credential to connect with → Create new credential**. Give the account a clear name and save it. Only paste private keys in the credential window. The [list of settings](../.env.example) is a guide. You can leave that file empty.

The usual order is Gemini, Groq and OpenRouter. Create a free key for each service. Keep billing off if you want to stay within the free allowance. Each service that Sprout tries receives the article and writing instructions. Use public articles and review each service’s data policy.

### Gemini

1. Sign in to [Google AI Studio](https://aistudio.google.com/apikey). Open **API keys → Create API key**. Choose or create a project with free access and copy the key.
2. Open **Gemini chat** and create a **Google Gemini (PaLM) API** credential. Paste the key in **API Key** and keep the suggested host. This is `GEMINI_API_KEY` in the settings list.
3. **Gemini chat** uses Gemini 3.5 Flash Lite. Check that your account includes free access to this model.

### Groq

1. Sign in to [Groq Console](https://console.groq.com/keys). Choose **API Keys → Create API Key**, give it a name and copy it.
2. Open **Groq chat**, create a **Groq** credential and paste `GROQ_API_KEY` in **API Key**.
3. **Check the model before your first run.** Sprout includes Llama 3.3 70B Versatile as requested. [Groq lists it for Enterprise](https://console.groq.com/docs/models) and [retired it from general access](https://console.groq.com/docs/deprecations). For a free account open **Groq chat → Model** and select **GPT OSS 120B** if your account lists it. This uses your Groq key. If the selected model is unavailable during a run, Sprout tries OpenRouter after the second attempt.

### OpenRouter

1. Sign in to [OpenRouter](https://openrouter.ai/settings/keys), choose **Create Key** and copy the key.
2. Open **OpenRouter chat**. This step uses the **OpenAI Chat Model** in n8n. Create a separate **OpenAI** credential named **Sprout OpenRouter**. Enter `OPENROUTER_API_KEY` in **API Key** and `https://openrouter.ai/api/v1` in **Base URL** before saving. Keep the same address in the step under **Options → Base URL**. Use this credential only for OpenRouter.
3. Leave `OPENROUTER_MODEL` in **Config** set to `openrouter/free` to let OpenRouter choose a free model. You can also copy an exact model ID ending in `:free` from the [free model list](https://openrouter.ai/models?max_price=0). Sprout checks this setting before it reads the article.

### What to expect from free accounts

| Service | What to check |
| --- | --- |
| [Gemini](https://ai.google.dev/gemini-api/docs/rate-limits) | Google limits requests per minute, the amount of text per minute and requests per day for each project. [View your current allowance](https://aistudio.google.com/rate-limit) because it varies by model and account. Daily limits reset at midnight Pacific time. |
| [Groq](https://console.groq.com/docs/rate-limits) | The free table lists GPT OSS 120B at 10 requests a minute and 100 a day. It also allows 8,000 tokens a minute and 200,000 a day. A token is a small piece of text. Llama 3.3 70B has no listed free allowance. |
| [OpenRouter](https://openrouter.ai/docs/api/reference/limits) | The published limits for free models are 20 requests a minute and 50 a day for accounts with less than 10 credits purchased. Check your account for changes. A free model may be busy even when you have requests left. |

A second attempt and a rewrite can each use more of your allowance. No provider guarantees free access. The workflow never switches to your paid OpenAI or Anthropic account on its own.

### Optional paid accounts

For **OpenAI chat**, create a key in [OpenAI](https://platform.openai.com/api-keys). Save `OPENAI_API_KEY` in a separate **OpenAI** credential with the normal OpenAI address. For **Anthropic chat**, create a key in [Anthropic Console](https://console.anthropic.com/settings/keys) and save `ANTHROPIC_API_KEY` in an **Anthropic** credential. Select the service in **Config**.

If your editor blocks a free test because the two paid accounts are missing, make a copy. Remove **Use OpenAI?** and the two paid groups in that copy. Keep **OpenRouter chat**. The original lets you switch services later.

## 5. Connect your accounts

1. Open the verified [BotFather](https://t.me/BotFather) in Telegram. Send `/newbot` and choose a name and a username ending in `bot`. Copy the token. Open your new bot and press **Start**.
2. In **Send review link**, create a **Telegram API** credential or choose your saved bot. If you are creating one, paste the token in **Access Token**. Choose the same account in **Telegram Trigger**, **Reply got it**, **Reply unsupported link**, **Post to Telegram**, **Send Telegram photo**, **Alert drafting failure** and **Alert reviewer**. That last step is in **Sprout: Error Alerts**.
3. To find your private chat number, create a temporary workflow. Add **Telegram Trigger**, choose your bot and **Message** and click **Execute step**. Send the bot a private message. Copy **Output → JSON → message → chat → id**.
4. Open the Telegram channel settings. Choose **Administrators**, add the bot and allow it to post messages. For a public channel you can use its name starting with `@`. For a private channel choose **Channel Post** in the temporary trigger, run it and post to the channel. Copy **channel_post → chat → id**, including the minus sign. Stop and discard the temporary workflow.
5. In **Find prior run** choose **Google Sheets OAuth2 API → Sign in with Google**. Use the account that owns the spreadsheet. Select that account in every Google Sheets step in Sprout.
6. In Discord choose **Server Settings → Integrations → Webhooks → New Webhook**. Pick the test channel, save and choose **Copy Webhook URL**. In **Post to Discord** choose **Webhook → Create new credential → Discord Webhook**. Save the private address there. Turn on **Developer Mode** in Discord under **Advanced**. Open the server menu and choose **Copy Server ID**.
7. In **Post to LinkedIn** connect the LinkedIn account you want to post from. Allow it to share posts. Choose your personal profile to find its member ID. Use that ID in Config and keep the original expression in **Person**. LinkedIn posts can be public.
8. For direct X posting, connect the same X account with permission to write in **Post to X** and **Reply on X**. Check [X pricing](https://docs.x.com/x-api/getting-started/pricing) first. Leave `X_ACCOUNT` blank to save the thread for manual posting instead.

## Cover settings

1. Make a private folder in Google Drive. Open it and copy the part of the address after `/folders/`. Put this in `COVER_FOLDER_ID`. In **Keep cover** and **Open saved cover**, sign in with a Google account that can add and read files there. Keep the files private and unchanged while reviews are open. If you leave the folder number blank, Sprout uses text only.
2. In Discord allow **Attach Files** and **Embed Links** in the destination. In **Post Discord cover**, save the same private Discord address in a separate **Discord Webhook** credential with `?wait=true` added to the end. If the address already has a question mark, add `&wait=true` instead. This makes Discord return a link to the new message even when the post includes a file. Never put the address in Config.
3. In LinkedIn allow **Share on LinkedIn** for your personal account. The permission is called `w_member_social`. The same account uploads the image and publishes the post. This setup posts to your profile. Company pages need separate permission.
4. For Telegram the bot must be a channel administrator with permission to post. The photo normally carries the full announcement. If the saved text is longer than 1,024 characters, Sprout sends a short caption and then the full message.
5. For X you can skip the upload setup and keep `X_ACCOUNT` empty. The thread and any chosen cover go to **Publish Queue**. For direct posts, check your [X credits](https://docs.x.com/x-api/getting-started/pricing). X charges by use. Upload access is separate from permission to post text.

### Connect X uploads

In **Upload X cover** choose **OAuth2 API** and create a connection for the same X account you use in **Post to X**. The regular n8n X connection leaves out the permission to upload images.

1. In your X developer app, allow reading and writing. Copy the return address that n8n shows into the app’s callback settings. Save the client ID and the matching secret in the n8n fields **Client ID** and **Client Secret**.
2. Choose **PKCE** for **Grant Type** and **Header** for **Authentication**. Use `https://x.com/i/oauth2/authorize` for **Authorization URL** and `https://api.x.com/2/oauth2/token` for **Access Token URL**.
3. In **Scope** use `tweet.read users.read tweet.write offline.access media`. X calls its [upload permission](https://docs.x.com/fundamentals/authentication/oauth-2-0/authorization-code) `media`. Older connections may call this `media.write`. Leave extra sign in settings blank. Connect the account and allow uploads. If the upload fails, Sprout tries the thread as text and records a note in **Drafts**.

## 6. Fill in Config

Open **Config** in **Sprout: Blog to Social**. Enter each value as text. Leave **Include Other Input Fields** on.

| Field | What to enter |
| --- | --- |
| `LLM_PROVIDER` | Keep `free_fallback` or choose `openai` or `anthropic`. |
| `OPENROUTER_MODEL` | Keep `openrouter/free` or enter a free model ID ending in `:free`. |
| `TELEGRAM_CHAT_ID` | Your private chat number for reviews and alerts. |
| `TELEGRAM_CHANNEL_ID` | The channel name or number for approved announcements. |
| `SHEET_ID` | The spreadsheet ID from step 2. |
| `COVER_FOLDER_ID` | The private Google Drive folder ID for covers. |
| `WEBHOOK_BASE_URL` | In **Open review**, copy the **Production URL**. Remove `/sprout/review` from the end. Keep the part before it, including `/webhook`. |
| `DASHBOARD_TOKEN` | Use a password manager to make a random string of at least 32 letters and numbers. Keep it private. |
| `DISCORD_SERVER_ID` | The Discord server number. Sprout uses it to make links to your posts. |
| `LINKEDIN_PERSON_ID` | Your LinkedIn member ID. |
| `X_ACCOUNT` | Your connected X account name. Leave it empty for **Publish Queue**. |

Before publishing, open **Telegram Trigger** and keep **Message** selected. Under **Additional Fields**, choose **Restrict to Chat IDs** and enter your private chat number. You can list other trusted chats separated by commas. Leaving this blank lets anyone who can message the bot start a run and use your writing allowance.

Publish the main workflow to turn on Telegram messages, the pages and hourly checks. Telegram sends incoming messages to one place per bot. Stop any temporary tests with that bot before publishing. To test only pasted links, disable **Grass Learn hourly** and **Telegram Trigger** before publishing. Publish again after you change Config.

Open **Open drafts** and copy its **Production URL**. Add `?token=` and your dashboard token to the end. Bookmark this private address. It shows the latest 50 drafts. Sprout makes a separate random key for each review. To cancel a leaked review link, clear its `review_token` cell. Replace a leaked dashboard token in Config and publish again.

Anyone who can see Config, past runs or the spreadsheet may have access to the reviews. Keep them private. Never share an export with your settings filled in.

## 7. Try a real article

Open the [Grass blog](https://www.grass.io/learn/), choose an article and send its link to your bot. The link must start with `https://www.grass.io/learn/` and point to an article. Sprout checks only the first web link in a message. It stays quiet if there is no link. For any other site or page, the bot asks for a Grass blog link. Pasting an unsupported link in n8n shows an error.

For a Grass article, Sprout replies “Got it, generating drafts…” in that chat. The private review goes to the chat set in `TELEGRAM_CHAT_ID`. If you send an article Sprout already saved, you get the reply but no new draft.

1. Check the saved copy in **Drafts**. You can also try the [sample Grass article](../samples/input-article.md) in n8n. Open **Paste article URL** and choose **Manual test**.
2. Open **Review drafts** in Telegram. Read the article and check the claims. All boxes should be empty. Look at the blog cover above the drafts. You can tick **Remove image** for one channel or all the channels you choose. This alone will never turn on approval. Select only your private test channel. **Approve** turns green.
3. Approve once. Check the results, the post link in **Drafts** and the decision and time in **Run Log**. Open the review again. The channel you just used should be gone.
4. If X is disconnected, choose X and approve. Check **Publish Queue** for the thread. To close the rest, add an optional reason and choose **Reject**.
5. Try the same article again. Sprout should skip it. Try a different article to start a fresh review.

## If the cover is missing

Look at `image_url` and `image_note` in **Drafts**. Sprout checks the feed image, then the cover listed on the page, then the first image in the article. Links from Telegram or **Manual test** start with the page. Sprout accepts JPG, PNG, GIF and WebP files up to 5 MB. Each channel may have tighter limits.

If there is no usable file, Sprout sends text and records why. It also sends text if it cannot open the saved copy. If a channel refuses a file, check the channel for a post first. You can reopen a failed draft and choose **Remove image** before trying again. You do not need to buy a separate image plan for Discord, Telegram or personal LinkedIn posts.

## If something goes wrong

If Telegram is silent, check the bot, chat number and channel permissions. If the review link fails, check the published address and the saved draft key. If writing fails, check the account limits and look for `llm_failed` in **Run Log**. You can run that article again.

Before retrying a failed post, check the channel first. A service can accept the message before Sprout saves the result. See [how to recover](ARCHITECTURE.md#when-a-step-fails).

See n8n’s [import guide](https://docs.n8n.io/workflows/export-import/), [workflow settings](https://docs.n8n.io/workflows/settings/) and [Google account guide](https://docs.n8n.io/integrations/builtin/credentials/google/oauth-single-service/) if your menus look different.
