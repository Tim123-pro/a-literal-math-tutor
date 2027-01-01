# Can Gemini's prompt cache make a problem cheaper? (G3a, 1 January 2027)

**Result: no, not with today's prompts, so the prompts were left as they are.** No request the app sends is long enough.

## Google's rules (aistudio.google.com/docs/caching, read 1 January 2027)

- Only an identical beginning is reused. Order: thinking level, JSON mode, tools, system instruction, contents.
- At least **4,096 tokens** must be identical, and the last 2,050 tokens of a request are always charged in full.
- Reused tokens cost 5 % of the input price. Gemini 4 has only this automatic cache.
- **From 12 January 2027**, tokens written to the cache cost 125 %, used again or not. `"cacheControl": {"mode": "OFF"}`
  on a `generateContent` request turns writing off (reading still works).

## What was measured

`capture.js` runs the real Gemini server build in Chromium against a fake Google and keeps every request: 4 problems
(2 algebra, 2 geometry) in Fast, Normal and Deep, 2 chat questions, 3 students of one class. `analyse.js` applies the rules.

| | usual settings | `--heavy` (Vietnamese, answer key, background) | `--heavy --long --class-only` (9-question test) |
|---|---|---|---|
| requests | 136 | 148 | 14 |
| input tokens (estimated) | 239,368 | 285,642 | 39,335 |
| reused today | 0 | 0 | 0 |
| longest text shared by different problems (tools included) | 2,738 | 3,288 | – |
| requests that would pay the 125 % | 0 | 0 | 0 |

- "Shared by different problems" counts every line that is the same for all of them, wherever it stands. It is the most ANY
  order could share, and it is below 4,096: putting the problem last would change every prompt and save nothing.
- Grading already puts the test and the key first and the student's paper later. Moving the grading rules to the front too: still 0.
- The thinking level is already fixed for each type of job in each mode (the main
  solve is `medium` in Normal, `high` for hard problems and in Deep); only a retry after an empty reply goes lower.

## Limits

- Tokens are estimated at 3.2 characters each (as in the app). The longest shared text would pass 4,096 only below about
  2.6 characters per token, and then only for Deep's main solve.
- Nothing here was measured on the real Gemini. Replies are short fakes, so real reviews, chats and engine-tool rounds are longer.
- Not covered: very long tests with full solutions, long chats with a learning path, attached documents. Those can pass
  6,146 tokens (4,096 + 2,050). With a real key (G1), read `usageMetadata.cachedContentTokenCount` there, and decide then
  whether one-off long requests should send `cacheControl` OFF.

## Run it again (when prompts grow or Google's rules change)

    node dev-tests/gemini-eval/prefix/test_analyse.js
    node dev-tests/gemini-eval/prefix/capture.js /tmp/a.json [--heavy] [--long] [--class-only] [--libs DIR]
    node dev-tests/gemini-eval/prefix/analyse.js /tmp/a.json

If "longest fixed text" passes 4,096, putting the problem last becomes worth trying, together with an accuracy check.
