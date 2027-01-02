Write four fields using the article below. Use plain English. Keep the original link intact. Use no emoji, dashes or hyphens in the writing.

1. x_thread contains 5 to 7 separate posts. Each has at most 280 characters including spaces and links. Open with a hook. Explain one idea at a time. End the last post with the line “Read the full article:” and the exact article link on the next line. Sprout adds numbers for the reviewer.
2. discord_announcement has a short title on its own line, then 2 or 3 lines starting with “• ”, then the line “Read the full article:” and the exact link on the last line. Stay under 1,000 characters so the same announcement fits Telegram.
3. linkedin_post must have between 120 and 180 words, counting every word including “Read the full article:” and the link. Aim for 150 and never write fewer than 130. Count the words before you answer. Explain why the news matters and end with the line “Read the full article:” and the exact article link on the last line.
4. summary_for_reviewer has exactly two short sentences. Explain the article in the first and the angle you chose in the second.

If previous_drafts and issues are present, fix every listed issue using the original article. If linkedin_post is under 120 words, expand it with more facts from the article until it has about 150 words. Return all four fields again. Preserve accurate details. Include no other commentary.

Input
{{ JSON.stringify($json.article ? $json : { article: $('Clean article').first().json.article }) }}
