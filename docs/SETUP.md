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

**Publish Queue**

```text
date	article_url	channel	content	status
```

**Rejected**

```text
date	article_url	reason
```

**Run Log**

```text
article_url	started_at	finished_at	duration_seconds	quality_passed_first_try	llm_retries	decision	llm_provider
```

4. Copy the long ID between `/d/` and `/edit` in the address bar. Save it for `SHEET_ID`. The number after `gid` identifies a single tab.

If you already use the previous spreadsheet, put `llm_provider` in **H1** of **Run Log**. Leave the earlier rows as they are.

## 3. Import the two workflows

1. Download the Sprout project and open the **workflows** folder. In your n8n project choose **Workflows → Create workflow**. Open the **…** menu at the top right and choose **Import JSON**. Some versions call it **Import from File**.
2. Select [Sprout: Error Alerts](../workflows/error-handler.json) and save it. Create a second blank workflow, import [Sprout: Blog to Social](../workflows/blog-to-social.json) and save it. Keep it unpublished while you set it up.
3. In **Sprout: Blog to Social**, open **… → Settings → Error Workflow**. Choose **Sprout: Error Alerts** and set **Save failed production executions** to **Save**. Save the settings. Choose the alert workflow again even if a value is already there. n8n can assign new IDs during import.
4. Allow enough time for each article to wait 24 hours for a reply. Leave the time limit for the whole workflow off if possible. If you limit which workflows can call this one, allow **Sprout: Error Alerts**. Use that alert workflow only with Sprout.

## 4. Connect the writing services

Click a step named below. Open **Parameters → Credential to connect with → Create new credential**. Give the account a clear name and save it. Only paste private keys in the credential window. The [list of settings](../.env.example) is a guide. You can leave that file empty.

The usual order is Gemini, Groq and OpenRouter. Create a free key for each service. Keep billing off if you want to stay within the free allowance. Each service that Sprout tries receives the article and writing instructions. Use public articles and review each service’s data policy.

### Gemini

1. Sign in to [Google AI Studio](https://aistudio.google.com/apikey). Open **API keys → Create API key**. Choose or create a project with free access and copy the key.
2. Open **Gemini chat** and create a **Google Gemini (PaLM) API** credential. Paste the key in **API Key** and keep the suggested host. This is `GEMINI_API_KEY` in the settings list.
3. Google now [sends requests for Gemini 2.5 Flash to Gemini 3.5 Flash Lite](https://ai.google.dev/gemini-api/docs/deprecations). Sprout keeps the requested 2.5 Flash name. If the editor will not accept it, choose Gemini 3.5 Flash Lite directly.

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

## 5. Connect Telegram, Sheets and Discord

1. Open the verified [BotFather](https://t.me/BotFather) in Telegram. Send `/newbot` and choose a name and a username ending in `bot`. Copy the token. Open your new bot and press **Start**.
2. In **Approve or reject**, create a **Telegram API** credential. Enter `TELEGRAM_BOT_TOKEN` in **Access Token**. Choose the same saved account in **Send review parts**, **Alert drafting failure** and **Alert reviewer**. That last step is in **Sprout: Error Alerts**.
3. To find your chat ID, create a temporary blank workflow. Choose **Add first step → Telegram Trigger**, select the bot, choose **Message** and click **Execute step**. Send the bot a private message. Copy **Output → JSON → message → chat → id**. Stop the test and discard the temporary workflow.
4. In **Find prior run**, choose **Google Sheets OAuth2 API → Sign in with Google**. Choose the account that owns the spreadsheet and allow access. This is `GOOGLE_SHEETS_OAUTH2`. Select that saved account in **Recheck after wait**, **Append Publish Queue**, **Append Rejected** and **Append Run Log**.
5. In your private Discord server choose **Server Settings → Integrations → Webhooks → New Webhook**. Pick the test channel, save and choose **Copy Webhook URL**. This private link gives Sprout permission to post there.
6. Open **Post to Discord**. Choose **Connection Type → Webhook**, then **Create new credential → Discord Webhook**. Paste `DISCORD_WEBHOOK_URL` in **Webhook URL** and save. If anyone else has seen the private link, replace it.

## 6. Fill in Config

In **Sprout: Blog to Social** open **Config** near the start. Under **Fields to Set**, enter these four values as text without quotes. Leave **Include Other Input Fields** on so the article link reaches the next step.

| Field | What to enter |
| --- | --- |
| `LLM_PROVIDER` | Keep `free_fallback` for the three services. Choose `openai` or `anthropic` to use only that paid account. |
| `OPENROUTER_MODEL` | Keep `openrouter/free` or enter a free model ID ending in `:free`. |
| `TELEGRAM_CHAT_ID` | Your private chat number from step 5. |
| `SHEET_ID` | The spreadsheet ID from step 2. |

Save your changes. Anyone who can see the workflow can read Config. Keep keys and private links in Credentials. Keep approval links private too.

## 7. Try a real article

1. Open **Paste article URL**. The link under **Fields to Set → link** points to the [sample Grass post](../samples/input-article.md). Sprout reads the live page. You can paste another public article link here.
2. Beside **Execute workflow**, select **Manual test** and run it. Choose **Output → JSON** on a step to see what happened.
3. Check the title, link, date and text in **Clean article**. Look at the successful writing step and compare its four fields with the [sample drafts](../samples/output-drafts.json). Open **Quality check** to see the writing service and any issues.
4. In Telegram look for **Sprout: drafts ready for review**. Read every part, check the facts and approve only a safe test post. Confirm in the browser if prompted. Expect one Discord message, two `ready` rows in **Publish Queue** and one `approved` row in **Run Log**. The service in `llm_provider` should match the review.
5. Try the same link again. Sprout should skip it. Try another link and choose **Reject**. Expect a **Rejected** row and a `rejected` entry in **Run Log**. The buttons leave the reason blank. Add one in the sheet if needed.
6. In a separate test copy, shorten **Approve or reject → Options → Limit Wait Time** to a few minutes. Let a new request expire. Check for `expired` and no delivery. Keep the original at 24 hours.
7. Review **Executions**. When ready, **Publish** the main workflow to enable hourly checks and let the alert workflow read the chat ID. Save the alert workflow with its Telegram account. It needs no schedule. Publish the main workflow again when you change Config.

## Five common problems

| Problem | What to do |
| --- | --- |
| Sprout cannot read the article | Open the link without signing in. Check **Clean article**. Some pages only load the text in a browser. A completed review also makes Sprout skip the article. |
| Sprout sends a failure alert | Check the service that failed in **Executions**. Check the key, model access and usage limits. If every service fails, look for `llm_failed` and `none` in **Run Log**. Try the same link again when access returns. |
| Telegram stays silent | Press **Start** in the bot chat, verify the chat ID and check all four Telegram steps. Automatic error alerts need a published main workflow that allows calls from **Sprout: Error Alerts**. Manual errors appear in the editor. |
| Discord does not receive an approved post | Check the channel and the saved Discord Webhook. Look for a post before trying again so you do not send it twice. |
| The sheet is empty or missing a column | Verify the spreadsheet ID, access and all headers including `llm_provider`. Check [how to recover](ARCHITECTURE.md#when-a-step-fails) before repeating a run. |

See n8n’s [import guide](https://docs.n8n.io/workflows/export-import/), [workflow settings](https://docs.n8n.io/workflows/settings/) and [Google account guide](https://docs.n8n.io/integrations/builtin/credentials/google/oauth-single-service/) if your menus look different.
