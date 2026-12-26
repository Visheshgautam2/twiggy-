# Genie by Twiggy

Food ordering by chat, for India AI Open Round 2 (AI Engineer, Build). Next.js, React and Postgres.

**Live:** https://twiggy-rose.vercel.app (choose "Try as a guest" to skip sign-up). **MCP:** https://twiggy-rose.vercel.app/mcp

## Run it

Needs Node 20 or newer.

```
npm install
npm run dev
```

Open http://localhost:3000. With no `DATABASE_URL`, the app keeps its own Postgres in `./.data`, so there is nothing else to install.

`npm test` runs the rules and all 40 sample requests against the chat. `npm run build` makes the production build.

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
| `lib/genie.ts` | Decides what to do with each request and streams the reply |
| `lib/mcp.ts` | The eight MCP tools, built on the same rules and order logic |
| `lib/catalog.ts` | Loads the menu and drops the restaurant descriptions, some of which contain prompt injections |

## Choices worth knowing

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
| Chat with previews and edits | Works with a rule-based reader. **No LLM yet** |
| Live tracking (G3), "my usual" (G2) | Done |
| Voice input, Hinglish | Done. Voice needs a browser with speech recognition, such as Chrome |
| MCP server at `/mcp` | Done. Tested with the official client on both protocol versions, and with MCP Inspector |
| `POST /api/eval/token` | Done |
| Live site and database | Done. Vercel and Neon, both in Singapore. `/api/health` shows the database state |
| Eval script and report | Not started |
| Limits on login attempts and guest accounts | Not started |

## AI usage log

| Date | Tool | Used for |
| --- | --- | --- |
| 27 Dec 2026 | Claude | Wrote the first version of this app: screens, rules, order logic and tests |
| 27 Dec 2026 | Claude | Wrote the MCP server, the eval token route and the live checker |
| 27 Dec 2026 | Claude | Set up the Vercel deployment and Neon database, and added the health check |
