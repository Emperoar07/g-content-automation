Create four fields from the JSON input below.

1. x_thread — 5 to 7 separate strings, each at most 280 characters including spaces and links. Open with a hook. Develop one idea per post. End the last post with the exact article URL. Omit numbering because the review screen adds it.
2. discord_announcement — A short title on its own line, followed by 2 or 3 lines starting with "- " and one final line with the exact URL. Stay within 1,500 characters.
3. linkedin_post — 120 to 180 whitespace-separated words including the link. Aim for 145. Explain a practical implication, then end with the exact URL on a separate line.
4. summary_for_reviewer — Exactly two short sentences. Describe the article, then explain the editorial angle.

If previous_drafts and issues are present, repair every listed issue using the original article and return all four fields again. Preserve accurate details. No commentary outside the result.

Input JSON
{{ JSON.stringify($('Draft input').last(0, -1).json) }}
