# Set up on n8n Cloud

Allow time to connect your accounts. Model calls can incur charges. Use a private project, private Telegram chat, disposable spreadsheet and private Discord channel for rehearsal.

## 1. Create a workspace

1. Open [n8n Cloud](https://n8n.io/cloud/), choose **Start for free**, register, verify your email and open the workspace.
2. From **Overview**, open your personal project or create a dedicated project. Keep both workflows and their credentials together. The three settings live in the **Config** step on the main canvas. You can use a trial without the Variables feature.

A **workflow** is a series of steps called **nodes**. Click a node to see its settings. A **trigger** starts a run, called an **execution**. A **credential** stores a service login or webhook. Expressions starting with `={{` read values during a run. Leave them in place. [.env.example](../.env.example) lists the fields for reference. Cloud does not read a local env file.

## 2. Create the spreadsheet

1. Go to [Google Sheets](https://sheets.new), sign in and name the document **Grass content test**.
2. Use the **+** button to create three tabs total. Double-click each tab to rename it exactly as below.
3. Paste the appropriate tab-separated line into **A1** of each tab. Verify that every name occupies its own cell. Leave row two empty.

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
article_url	started_at	finished_at	duration_seconds	quality_passed_first_try	llm_retries	decision
```

4. Copy the long document ID between `/d/` and `/edit` in the address bar for `SHEET_ID`. This is different from a tab's numeric `gid`.

## 3. Import both workflows

1. Download or clone [g-content-automation](https://github.com/Emperoar07/g-content-automation). Inside your project choose **Workflows → Create workflow**. Use the top-right **… → Import JSON** (called **Import from File…** on some 2.x builds). Choose [error-handler.json](../workflows/error-handler.json). Save if prompted and wait for the saved state.
2. Create another blank workflow and import [blog-to-social.json](../workflows/blog-to-social.json). Keep it unpublished while configuring it. Do not paste both exports into one canvas.
3. In **Grass | Blog to reviewed social drafts**, open **… → Settings → Error Workflow**. Choose **Grass | Error alerts**. Set **Save failed production executions** to **Save** and click **Save**. Re-select the handler even if the JSON already has a reference, since Cloud can assign new IDs. Leave any workflow timeout disabled or long enough for every 24-hour wait in a batch.
4. Use **Grass | Error alerts** only for this main workflow. Save it with its Telegram credential. It asks the published main workflow for the chat ID if an automatic run fails. If you restrict which workflows can call the main one under **Settings**, allow the error handler. Manual test failures appear in the editor.

## 4. Connect accounts

Open each named node and use **Parameters → Credential to connect with → Create new credential**. Save, then select that same credential in the other nodes for the service. Alternatively use the project's **Credentials → Create credential**. Credentials belong in n8n's credential store. Do not paste keys into the prompt or Code nodes.

| Reference name | How to create it | Where to select it |
| --- | --- | --- |
| `OPENAI_API_KEY` | Create a project key under [OpenAI API keys](https://platform.openai.com/api-keys). Enable API billing and model access. In **OpenAI**, paste the key in **API Key**. | **OpenAI chat** |
| `ANTHROPIC_API_KEY` | In the [Anthropic Console](https://console.anthropic.com/settings/keys), choose **API Keys → Create Key** in a funded workspace. Save it in **Anthropic → API Key**. | **Anthropic chat** |
| `TELEGRAM_BOT_TOKEN` | In Telegram open the verified [@BotFather](https://t.me/BotFather). Send `/newbot`, provide a display name and unique username ending in `bot`. Save its token under **Telegram API → Access Token**. Open the new bot and press **Start**. | **Send review parts**, **Approve or reject** and **Alert reviewer** in the error workflow |
| `GOOGLE_SHEETS_OAUTH2` | Choose **Google Sheets OAuth2 API → Sign in with Google**. Select the account that owns the sheet and allow access. n8n Cloud provides managed OAuth for Sheets. | **Find prior run**, **Recheck after wait**, **Append Publish Queue**, **Append Rejected**, **Append Run Log** |
| `DISCORD_WEBHOOK_URL` | In Discord open **Server Settings → Integrations → Webhooks → New Webhook**. Choose a private test channel, save and select **Copy Webhook URL**. In n8n, set **Connection Type → Webhook**, choose **Create new credential → Discord Webhook**, paste into **Webhook URL** and save. | **Post to Discord** |

Bind both model credentials for the ready-to-switch graph. Only one provider is called per draft. If using just one key, remove the unused chat, parser and chain from your Cloud copy if the editor blocks execution due to missing credentials. Connect **Draft input** directly to the retained chain, remove **Use OpenAI?**, and keep the matching `LLM_PROVIDER` setting.

## 5. Fill in Config

1. For the chat ID, create a temporary blank **workflow → Add first step → Telegram Trigger**. Select the bot credential, choose **Message** as the update, and click **Execute step**. Send the bot a private message, then copy **Output → JSON → message → chat → id**. Stop the listener and discard the temporary workflow. Use a dedicated bot so another Telegram listener is unaffected.
2. In the main workflow, open **Config** (an **Edit Fields** node) near the triggers. Under **Fields to Set**, enter the following three values as fixed strings without quotes. Keep **Include Other Input Fields** on so the article link reaches the next step. Save your changes.

| Key | Value |
| --- | --- |
| `LLM_PROVIDER` | `openai` or `anthropic` in lowercase |
| `TELEGRAM_CHAT_ID` | Numeric private chat ID from step 1 |
| `SHEET_ID` | The spreadsheet document ID from section 2 |

Only use **Config** for these three settings. They appear in workflow exports. Keep the Discord URL in **Discord Webhook** and all keys in credentials. If upgrading from an earlier copy, remove the old project settings after switching both workflows and rotate any webhook that other people could read. Keep the bot chat private and hide IDs and approval links on camera.

## 6. Run a controlled test

1. Open [input-article.md](../samples/input-article.md). The **Paste article URL** node has that post's URL in **Fields to Set → link**. The workflow fetches the live HTML. The Markdown file preserves a text snapshot for comparison. For another post, paste its final public HTTPS URL into **link**.
2. Use the dropdown beside **Execute workflow**, choose **Manual test** and execute. Pick the manual trigger, since testing **Grass Learn hourly** reads a current feed item. Each node's **Output → JSON** shows what it passed on.
3. Check **Clean article** for the title, URL, date and body. Open the active drafts node and compare the four fields with [output-drafts.json](../samples/output-drafts.json). The wording will vary. **Quality check** shows `passed`, `issues` and `llm_retries`.
4. In the private chat, inspect every part. Confirm the URL, claims, tone and formatting. **Approve** only a safe test draft, completing the n8n confirmation page if shown. This immediately posts to Discord. Expect one announcement, two `ready` rows in **Publish Queue** and one `approved` row in **Run Log**.
5. Run the same URL again. It should stop at the duplicate check before calling the model. Use a different article or a fresh test spreadsheet for **Reject**. Expect a **Rejected** row plus a `rejected` log entry, with no Discord post or queue rows. The standard buttons omit a reason. Record it manually in **Rejected** if desired.
6. To test expiry on a fresh URL, in a separate test copy open **Approve or reject → Options → Limit Wait Time**. Set a short interval in minutes and let it elapse. Check for `expired` in **Run Log** and no delivery. Keep the original at 24 hours.
7. Review **Executions** for errors. When ready, check **Config** and the Discord credential, then **Publish** the main workflow. This enables hourly polling and lets the error handler read the chat ID. Publish changes to Config again when you update the values. The feed may skip older entries, so use the manual route for those.

## Troubleshooting

| Symptom | Check |
| --- | --- |
| Config error or missing alerts | Check the three fields, the lowercase provider name and **Include Other Input Fields**. For alerts, verify the main workflow is published, allows calls from the error handler and has the right **Error Workflow** selected. |
| Empty article or no drafts | Check the final URL opens without a login and serves article HTML. Inspect **Extract HTML** selectors. If **Already logged?** is true, use a new URL or test spreadsheet. |
| Model returns 401, 429 or parser error | Verify the selected provider credential, model ID and balance. Inspect the chain output for missing or incorrectly typed fields. A parser failure stops before editorial repair. |
| Telegram fails or stays waiting | Press **Start** in the bot chat. Verify the chat ID, token and all three credential bindings. Open the latest request and finish the browser confirmation. A past deadline requires a fresh review. |
| Discord or Sheets fails after approval | Confirm channel permissions, webhook validity, spreadsheet access, tab names and exact headers. Inspect Discord and both queue rows before retrying. A previous write may already have succeeded. Follow [partial failure recovery](ARCHITECTURE.md#partial-failure-recovery). |

For editor differences, see n8n's [import instructions](https://docs.n8n.io/workflows/export-import/), [workflow settings](https://docs.n8n.io/workflows/settings/) and [Google OAuth guide](https://docs.n8n.io/integrations/builtin/credentials/google/oauth-single-service/).
