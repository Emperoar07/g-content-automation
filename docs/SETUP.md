# Set up on n8n Cloud

Allow time to connect your accounts. Model calls can incur charges. Use a private project, private Telegram chat, disposable spreadsheet and private Discord channel for rehearsal.

## 1. Create a workspace

1. Open [n8n Cloud](https://n8n.io/cloud/), choose **Start for free**, register, verify your email and open the workspace.
2. From **Overview**, open your personal project or create a dedicated project. Keep both workflows, credentials and variables there.
3. Check for **Variables → Add Variable**. [n8n lists Variables](https://docs.n8n.io/code/variables/) on Cloud Pro and Enterprise, with creation limited to owners and admins. Confirm your trial includes these controls. A workspace without Variables cannot run these exports unchanged. The local checks work without a Cloud account.

A **workflow** is a graph of steps called **nodes**. Clicking a node opens its parameters. A **trigger** starts a run, called an **execution**. A **credential** stores a service login. A **variable** is a named string shared with workflows. Expressions starting with `={{` read values at runtime. Leave those expressions in place. [.env.example](../.env.example) is a reference list. Cloud does not read a local env file.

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

1. Download the repository or clone it. Inside your project choose **Workflows → Create workflow**. Use the top-right **… → Import JSON** (called **Import from File…** on some 2.x builds). Choose [error-handler.json](../workflows/error-handler.json). Save if prompted and wait for the saved state.
2. Create another blank workflow and import [blog-to-social.json](../workflows/blog-to-social.json). Keep it unpublished while configuring it. Do not paste both exports into one canvas.
3. In **Grass | Blog to reviewed social drafts**, open **… → Settings → Error Workflow**. Choose **Grass | Error alerts**. Set **Save failed production executions** to **Save** and click **Save**. Re-select the handler even if the JSON already has a reference, since Cloud can assign new IDs. Leave any workflow timeout disabled or long enough for every 24-hour wait in a batch.
4. The error workflow uses **Error Trigger**. Save it with its Telegram credential. It runs when the main workflow fails automatically, without its own schedule. Manual test failures appear in the editor.

## 4. Connect accounts

Open each named node and use **Parameters → Credential to connect with → Create new credential**. Save, then select that same credential in the other nodes for the service. Alternatively use the project's **Credentials → Create credential**. Credentials belong in n8n's credential store. Do not paste keys into the prompt or Code nodes.

| Reference name | How to create it | Where to select it |
| --- | --- | --- |
| `OPENAI_API_KEY` | Create a project key under [OpenAI API keys](https://platform.openai.com/api-keys). Enable API billing and model access. In **OpenAI**, paste the key in **API Key**. | **OpenAI chat** |
| `ANTHROPIC_API_KEY` | In the [Anthropic Console](https://console.anthropic.com/settings/keys), choose **API Keys → Create Key** in a funded workspace. Save it in **Anthropic → API Key**. | **Anthropic chat** |
| `TELEGRAM_BOT_TOKEN` | In Telegram open the verified [@BotFather](https://t.me/BotFather). Send `/newbot`, provide a display name and unique username ending in `bot`. Save its token under **Telegram API → Access Token**. Open the new bot and press **Start**. | **Send review parts**, **Approve or reject** and **Alert reviewer** in the error workflow |
| `GOOGLE_SHEETS_OAUTH2` | Choose **Google Sheets OAuth2 API → Sign in with Google**. Select the account that owns the sheet and allow access. n8n Cloud provides managed OAuth for Sheets. | **Find prior run**, **Recheck after wait**, **Append Publish Queue**, **Append Rejected**, **Append Run Log** |

Bind both model credentials for the ready-to-switch graph. Only one provider is called per draft. If using just one key, remove the unused chat, parser and chain from your Cloud copy if the editor blocks execution due to missing credentials. Connect **Draft input** directly to the retained chain, remove **Use OpenAI?**, and keep the matching `LLM_PROVIDER` setting.

## 5. Configure four project variables

1. For the chat ID, create a temporary blank **workflow → Add first step → Telegram Trigger**. Select the bot credential, choose **Message** as the update, and click **Execute step**. Send the bot a private message, then copy **Output → JSON → message → chat → id**. Stop the listener and discard the temporary workflow. Use a dedicated bot so another Telegram listener is unaffected.
2. In Discord, in the private test server, use **Server Settings → Integrations → Webhooks → New Webhook**. Choose the test channel, save and select **Copy Webhook URL**. You need permission to manage webhooks.
3. In the n8n project open **Variables → Add Variable**, enter each key and value, then **Save**. From Overview select **Scope → Project**. Enter plain values without quotes.

| Key | Value |
| --- | --- |
| `LLM_PROVIDER` | `openai` or `anthropic` in lowercase |
| `TELEGRAM_CHAT_ID` | Numeric private chat ID from step 1 |
| `DISCORD_WEBHOOK_URL` | The copied Discord webhook URL, without query parameters |
| `SHEET_ID` | The spreadsheet document ID from section 2 |

Treat the webhook URL like a password. n8n variables are visible to people with access. Restrict project membership and execution history, hide variable values on camera and rotate the webhook if exposed. Anyone with a forwarded approval link may be able to decide. Keep the bot chat private.

## 6. Run a controlled test

1. Open [input-article.md](../samples/input-article.md). The **Paste article URL** node has that post's URL in **Fields to Set → link**. The workflow fetches the live HTML. The Markdown file preserves a text snapshot for comparison. For another post, paste its final public HTTPS URL into **link**.
2. Use the dropdown beside **Execute workflow**, choose **Manual test** and execute. Pick the manual trigger, since testing **Grass Learn hourly** reads a current feed item. Each node's **Output → JSON** shows what it passed on.
3. Check **Clean article** for the title, URL, date and body. Open the active drafts node and compare the four fields with [output-drafts.json](../samples/output-drafts.json). The wording will vary. **Quality check** shows `passed`, `issues` and `llm_retries`.
4. In the private chat, inspect every part. Confirm the URL, claims, tone and formatting. **Approve** only a safe test draft, completing the n8n confirmation page if shown. This immediately posts to Discord. Expect one announcement, two `ready` rows in **Publish Queue** and one `approved` row in **Run Log**.
5. Run the same URL again. It should stop at the duplicate check before calling the model. Use a different article or a fresh test spreadsheet for **Reject**. Expect a **Rejected** row plus a `rejected` log entry, with no Discord post or queue rows. The standard buttons omit a reason. Record it manually in **Rejected** if desired.
6. To test expiry on a fresh URL, in a separate test copy open **Approve or reject → Options → Limit Wait Time**. Set a short interval in minutes and let it elapse. Check for `expired` in **Run Log** and no delivery. Keep the original at 24 hours.
7. Review **Executions** for errors. When ready, point the variables at the intended destinations and **Publish** the main workflow. The hourly trigger checks new entries, with no guaranteed archive backfill. Use the manual route for older posts.

## Troubleshooting

| Symptom | Check |
| --- | --- |
| Missing Variables or undefined variable | Verify the trial tier and owner/admin role. Check project scope, spelling and lowercase provider. Save the values in the same project as both workflows. |
| Empty article or no drafts | Check the final URL opens without a login and serves article HTML. Inspect **Extract HTML** selectors. If **Already logged?** is true, use a new URL or test spreadsheet. |
| Model returns 401, 429 or parser error | Verify the selected provider credential, model ID and balance. Inspect the chain output for missing or incorrectly typed fields. A parser failure stops before editorial repair. |
| Telegram fails or stays waiting | Press **Start** in the bot chat. Verify the chat ID, token and all three credential bindings. Open the latest request and finish the browser confirmation. A past deadline requires a fresh review. |
| Discord or Sheets fails after approval | Confirm channel permissions, webhook validity, spreadsheet access, tab names and exact headers. Inspect Discord and both queue rows before retrying. A previous write may already have succeeded. Follow [partial failure recovery](ARCHITECTURE.md#partial-failure-recovery). |

For editor differences, see n8n's [import instructions](https://docs.n8n.io/workflows/export-import/), [workflow settings](https://docs.n8n.io/workflows/settings/) and [Google OAuth guide](https://docs.n8n.io/integrations/builtin/credentials/google/oauth-single-service/).
