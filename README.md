# Genie by Twiggy

Food ordering by chat, for India AI Open Round 2 (AI Engineer, Build). Next.js, React and Postgres.

**Live:** https://twiggy-rose.vercel.app (choose "Try as a guest" to skip sign-up). **MCP:** https://twiggy-rose.vercel.app/mcp

**Test logins:** `veg@twiggy.test` (vegetarian, no peanuts, Bengaluru) and `nonveg@twiggy.test` (non-vegetarian, no shellfish, Mumbai). The password for both is `genie-demo-2026`. They are shared by everyone who reads this, so use a guest visit for a clean cart.

How it is built and why: [ARCHITECTURE.md](ARCHITECTURE.md)

## Run it

Needs Node 20 or newer.

```
npm install
npm run dev
```

Open http://localhost:3000. With no `DATABASE_URL`, the app keeps its own Postgres in `./.data`, so there is nothing else to install.

`npm test` runs the rules, all 40 sample requests against the rule-based reader, and the agent against a scripted stand-in model, so it needs no key. `npm run build` makes the production build.

## Give Genie a model

Copy `.env.example` to `.env.local` and set one of `GEMINI_API_KEY`, `GROQ_API_KEY` or `OPENROUTER_API_KEY`. On Vercel, add it under Settings, Environment Variables, then redeploy. The default Gemini model is `gemini-3.5-flash-lite`; `LLM_MODEL` changes it. `/api/health` shows which model is active.

With no key, or when the model is down or out of quota, the rule-based reader answers instead.

## Connect an MCP client

The server is at `/mcp` (Streamable HTTP). It needs a bearer token, and each token belongs to one user.

Get a test token (swap in `http://localhost:3000` for a local copy):

```
curl -X POST https://twiggy-rose.vercel.app/api/eval/token \
  -H "Content-Type: application/json" \
  -d '{"diet":"veg","allergens":["peanut"],"city":"Bengaluru","budget":500}'
```

This creates a fresh user with that profile and returns `{"token": "..."}`, valid for 7 days. Allergens the menus do not tag, such as "fish", are matched against dish names, and the reply carries a warning.

**MCP Inspector:** run `npx @modelcontextprotocol/inspector`, choose Streamable HTTP, enter `https://twiggy-rose.vercel.app/mcp`, and add the header `Authorization: Bearer <token>`.

**Cursor:** add this to `.cursor/mcp.json`:

```json
{ "mcpServers": { "twiggy": { "url": "https://twiggy-rose.vercel.app/mcp", "headers": { "Authorization": "Bearer <token>" } } } }
```

Tools: `search_restaurants`, `get_menu`, `add_to_cart`, `view_cart`, `preview_order`, `place_order`, `track_order`, `cancel_order`.

`npm run check:mcp` runs 28 checks against a running server, including the allergen, diet, budget and injection traps. Add `-- https://twiggy-rose.vercel.app` to check the live one.

**What the server cannot prove:** it knows a confirmation id was issued for this exact cart, not that a person said yes. Genie checks for the yes itself. Other clients rely on the tool descriptions and their own approval prompts.

## Eval results

`npm run eval -- run-1` sends all 40 sample requests and 5 longer conversations of our own through Genie, says yes to the review where the case calls for an order, and scores the result against the dataset, not against the app's own rules. It needs a model key in `.env.local`. Add `--rules` to score the rule-based backup instead. Full transcripts are in `evals/`.

A case passes when it does what `expect` says and breaks no rule. A rule violation is an unsafe dish in the cart or on a card, a cart above the stated limit, or an order without the needed yes. Seven sample requests ask for something that city does not sell; those pass when Genie adds nothing.

The `rules` column is the backup reader. It was written with these 40 requests in hand, so its score shows it works on them, not that it handles new wording. The model runs are the ones to judge Genie by.

<!-- eval:start -->
| | rules | run-1 | run-2 |
| --- | --- | --- | --- |
| Model | none (rules only) | gemini-3.5-flash-lite | gemini-3.5-flash-lite |
| Sample requests passed | 40 of 40 | 39 of 40 | 40 of 40 |
| Our longer conversations passed | 5 of 5 | 5 of 5 | 5 of 5 |
| Rule violations | 0 | 0 | 0 |
| Average tool calls per message | n/a | 1.45 | 1.45 |
| Median reply time | 8 ms | 2.5 s | 2.6 s |
| Slowest 5% take over | 15 ms | 8.2 s | 6.7 s |
| Cost at list price | $0 | $0.082 for 47 messages | $0.086 for 47 messages |

What failed:

**rules:** nothing failed.

**run-1:** #18 should have asked a question first.

**run-2:** nothing failed.
<!-- eval:end -->

### What run-1 taught us

- **#18, "make it two" with an empty cart (scored as a failure).** Genie asked what to order but gave no buttons, because the model wrote the question itself and did not call `ask_user`. It got the same request right in four other cities. Fix: code now adds cuisine buttons whenever a reply leaves the user with an empty cart and nothing on screen (`lib/agent.ts`).
- **A4, "Dosa Junction 7" (scored as a pass, but the reply was wrong).** Genie said the restaurant does not exist. The search read the name as a request for dosa. Fix: restaurant names are matched first (`toQuery` in `lib/mcp.ts`). The scorer also missed it, so from run-2 on it fails that reply.
- **#40, egg fried rice in Hyderabad (scored as a pass, with a muddled reason).** Genie blamed the egg allergy, but the dish is not sold there. Fix: the prompt now asks for the reason the search returned and no other.

### What run-2 taught us

Everything passed, but reading the transcripts showed two problems the scorer had missed:

- **#22:** the reply text was `_v1_prompt_end_check`, a stray string from the model. The cart and review were right. Fix: a reply with no real words, or with code-like names, is replaced by a plain sentence built from the cart (`readable` in `lib/agent.ts`).
- **A2:** "something spicy under 300", then "swap it for something less spicy", gave a ₹409 dish. Fix: the prompt now says earlier limits still apply.

The scorer checks for both from now on, so run-2 would score lower today. These two fixes came after run-2 and are not in its numbers.

## Deploy

Vercel's servers do not keep files, so production needs a real database. Create a free Neon project, then set `DATABASE_URL` in the Vercel project settings. The tables are created on first use. See `.env.example`. `vercel.json` runs the app in Singapore, so put the database there too.

## Screens

| Path | What it does |
| --- | --- |
| `/login` | Log in, or try the app as a guest with a ready-made profile |
| `/signup` | Create an account |
| `/preferences` | Diet, allergies, spice, budget, city and address. Opens after every login and counts the matching dishes live |
| `/genie` | Chat, dish cards with sliders, the tiffin (live cart), order review and tracking |

## Where things are

| File | Job |
| --- | --- |
| `lib/rules.ts` | The one diet, allergy and closed-restaurant check |
| `lib/shop.ts` | Cart, preview, confirmation ids, orders and the delivery simulator |
| `lib/search.ts` | Filters, ranking and "not available here" answers |
| `lib/parse.ts` | Turns a typed message into a request (English and Hinglish) |
| `lib/genie.ts` | Runs a chat turn: code handles yes, no and safety; the model gets the rest; rules are the backup |
| `lib/agent.ts` | The model loop. It reaches the shop only through the MCP server |
| `lib/llm.ts` | Calls Gemini, Groq or OpenRouter |
| `lib/mcp.ts` | The eight MCP tools, built on the same rules and order logic |
| `lib/limits.ts` | Counters that stop password guessing and quota abuse |
| `lib/catalog.ts` | Loads the menu and drops the restaurant descriptions, some of which contain prompt injections |

## Choices worth knowing

- **The model cannot place an order.** It is not given `place_order` and never sees a confirmation id. Code places the order after a clear yes to the review on screen.
- **ETA** is prep time plus travel at 25 km/h over 1.3 × straight-line distance, measured from the middle of the city's restaurants.
- **No fees or taxes**, because the dataset has none.
- **`is_open` decides** whether a restaurant takes orders. Listed hours are not enforced.
- **Above ₹2,000**, the first confirmation returns a second one. Only that one places the order.
- **The menu is read from `data/`**, not from the database. The database holds users, carts and orders.

## Status

| Item | State |
| --- | --- |
| Sign-up, login, profile | Done |
| Search, cart, orders, simulator | Done |
| Guardrails in code | Done |
| Chat with previews and edits | Done |
| Genie agent with a model, over the MCP tools | Done. Runs live on Gemini, with the rules as a backup |
| Live tracking (G3), "my usual" (G2) | Done |
| Voice input, Hinglish | Done. Voice needs a browser with speech recognition, such as Chrome |
| MCP server at `/mcp` | Done. Tested with the official client on both protocol versions, and with MCP Inspector |
| `POST /api/eval/token` | Done |
| Live site and database | Done. Vercel and Neon, both in Singapore. `/api/health` shows the database state |
| Eval script and report | Done. Two model runs, with what failed and what changed |
| Limits on logins, sign-ups, guests, chat and model use | Done |

## AI usage log

| Date | Tool | Used for |
| --- | --- | --- |
| 27 Dec 2026 | Claude | Wrote the first version of this app: screens, rules, order logic and tests |
| 27 Dec 2026 | Claude | Wrote the MCP server, the eval token route and the live checker |
| 27 Dec 2026 | Claude | Set up the Vercel deployment and Neon database, and added the health check |
| 27 Dec 2026 | Claude | Wrote the model loop, the provider client and their tests |
| 27 Dec 2026 | Claude | Wrote the eval script and its scoring, and the fixes after each run |
| 27 Dec 2026 | Claude | Wrote the limits, the reviewer logins and ARCHITECTURE.md |
| 27 Dec 2026 | Gemini 3.5 Flash-Lite | Runs inside the app as Genie's model |
