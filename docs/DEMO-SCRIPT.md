# Two-minute screen recording

Before recording, open the workflow, the [Grass post](https://www.grass.io/learn/introducing-the-grass-contents-api/), a private Telegram chat, a test Discord channel and the three Sheet tabs. Use a clean test spreadsheet. Rehearse once. Hide account information and webhook settings. Cut waiting time with a visible “waiting for model” caption if needed.

| Time | Show | Say |
| --- | --- | --- |
| 0:00–0:15 | Start on the Grass article and pull back to the workflow. | “Grass estimates a content and community cycle takes ten hours. The goal is two. Here’s the part I’d automate first, turning a blog post into approved channel copy.” |
| 0:15–0:30 | Open **Paste article URL**, show the Contents API link and run **Manual test**. Point at **Grass Learn hourly**. | “I can trigger a real article on demand. The hourly feed follows the same route. We isolate the article body and skip URLs already in the log.” |
| 0:30–0:46 | Open the executed **OpenAI drafts** or **Anthropic drafts** node. Expand the output. | “The model gets Grass’s voice guide and the source text. It returns an X thread, a Discord announcement, a LinkedIn post and a short explanation of the angle.” |
| 0:46–1:00 | Show **Quality check** output and the repair edge. | “Code checks the copy against the channel limits and the source link. A failed check gets one rewrite. Any remaining issues appear in the review.” |
| 1:00–1:20 | Scroll through Telegram. Verify a claim against the article. Tap **Approve** and confirm if prompted. | “I’m checking the benchmark context and the wording. Rejecting or ignoring the request keeps everything unpublished. I’ve reviewed this version and I’ll approve it for our test channel.” |
| 1:20–1:32 | Switch to the Discord channel. | “Here’s the announcement I just approved. The workflow checks for group mentions before I review it so we don’t accidentally notify everyone.” |
| 1:32–1:47 | Show the two **ready** rows, then the single **Run Log** row. | “X and LinkedIn are queued for handoff. This row records first-pass quality, repair count, decision and elapsed time including the wait.” |
| 1:47–2:00 | End on the Telegram decision beside the canvas. | “The human job is to check facts and decide what deserves to go live. I’d time that active work across real cycles to see how close we get to two hours.” |

If the copy needs changes, demonstrate rejection and record approval on a fresh, reviewed run. Never present the example JSON as a live generation.
