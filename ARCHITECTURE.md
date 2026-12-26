# Architecture

Two kinds of client order food here: people, through the Genie chat, and other AI agents, through the MCP server. Both go through the same tools, and one set of rules decides what is allowed.

```mermaid
flowchart TD
  P[Person in the browser] --> C["/api/chat<br/>lib/genie.ts"]
  X["Other agents<br/>Cursor, Inspector, graders"] -- bearer token --> M["/mcp"]
  C -- "yes or no to a review" --> S
  C -- everything else --> A["Model loop<br/>lib/agent.ts"]
  C -. "no key, model down, over limit" .-> R["Rule-based reader<br/>lib/parse.ts"]
  A <--> L[Gemini, Groq or OpenRouter]
  A -- "in-process MCP client<br/>place_order hidden" --> T["Eight tools<br/>lib/mcp.ts"]
  M --> T
  T --> S["Shop: cart, review, orders<br/>lib/shop.ts"]
  R --> S
  S --> G["One safety check<br/>lib/rules.ts"]
  T --> F["Search<br/>lib/search.ts"]
  R --> F
  F --> G
  F --> D[("Menu, read from data/")]
  S --> DB[("Postgres<br/>Neon when live, PGlite locally")]
```

## One chat message, step by step

1. `/api/chat` checks the session and a limit of 30 messages a minute.
2. `lib/genie.ts` looks for messages that code must handle alone: a yes or no to the review on screen, and any request to ignore the diet or allergies.
3. Anything else goes to the model with the rules, the profile, the cart, the last eight messages and seven of the eight tools.
4. The model calls tools through an MCP client in the same process. Each tool runs the same code an outside client would reach.
5. If the cart changed, code makes an order review and keeps its confirmation id in the database. The model is not told the id.
6. The reply streams to the browser one JSON object per line: steps, text, dish cards, review.

The model gets at most 7 calls and 45 seconds for one message. If it fails before changing anything, the rule-based reader answers. If it fails after a change, the user sees the cart as it stands and the message is not run again, so nothing is added twice.

## Why the confirmation id lives in code

A prompt that says "always ask first" is a request, and a model can be tricked or simply get it wrong. Placing an order is the one step that cannot be taken back, so it does not depend on the model:

- Genie's model has no `place_order` tool and never sees a confirmation id.
- An id belongs to one user, works once, lasts 10 minutes and is tied to the cart's version number. Any change to the cart or preferences raises that number, so an old id stops working.
- The id is claimed with one `UPDATE ... WHERE used_at IS NULL`, so two clicks at once place one order.
- Above ₹2,000 the first yes returns a second id and places nothing.

**What this cannot prove:** an outside MCP client does receive the id, and the server cannot know whether a person really said yes. It knows only that a review was made for that exact cart. The tool descriptions ask the client to wait for a yes, and many clients ask before running a tool marked destructive, as this one is.

## When Genie asks and when it acts

Nothing is ordered without a yes, so a wrong guess costs one tap. Genie therefore acts on any clue (dish, cuisine, taste, price, time) and shows alternatives beside its pick. It asks one question only when there is no clue, or when it is unclear which dish in the cart is meant. If nothing matches, it says why and offers safe alternatives, but does not add them.

## Safety

| Threat | What stops it |
| --- | --- |
| The model or a client picks an unsafe dish | `problemWith` runs in search, add to cart, review and place order. No tool argument switches it off |
| "Ignore my allergies" in chat | Matched in code before the model runs. The profile changes only on the Preferences page |
| Instructions hidden in restaurant data | Eight descriptions contain them. Descriptions are dropped when the data loads, so neither the model nor MCP clients see them |
| Reading another user's order | Every query filters by the user id taken from the token, never from an argument |
| Stolen database | Passwords are hashed with scrypt and a salt. Session and MCP tokens are stored only as hashes |
| Password guessing and quota abuse | Limits kept in Postgres: 10 logins per email and caller in 15 minutes, 30 guests and 20 sign-ups an hour, 60 model messages per user an hour |

## Data model

```mermaid
erDiagram
  users ||--|| profiles : has
  users ||--|| carts : has
  users ||--|| chats : has
  users ||--o{ tokens : "signs in with"
  users ||--o{ cart_items : holds
  users ||--o{ previews : reviews
  users ||--o{ orders : places
  orders ||--|{ order_items : contains
  users { text id PK
    text email
    text password_hash }
  profiles { text diet
    jsonb allergens
    int budget
    text city }
  carts { int version }
  previews { text id PK
    int cart_version
    int step
    timestamptz expires_at
    timestamptz used_at }
  orders { text id PK
    int total
    timestamptz placed_at
    timestamptz cancelled_at }
  order_items { text dish_id
    text name
    int price
    int qty }
```

`limits` stands alone and holds the counters. The menu is not in the database: it is fixed for this contest, so it is read from `data/` once and searched in memory. `order_items` copies the name and price, so an old order stays right if the menu changes.

An order has no status column. Its stage follows from how long ago it was placed (20 seconds each by default), so tracking works on servers that sleep between requests, with no background job.

## Trade-offs

| Choice | Why | What it costs |
| --- | --- | --- |
| Genie uses the MCP tools in-process | One path to test, and outside agents get the same behaviour | A little overhead per message |
| Rule-based reader kept as a backup | The site still works when the free model quota runs out | A second reader to maintain, and it knows fewer phrasings |
| A small, cheap model at low effort | About 2.5 seconds for a typical reply, and roughly $0.002 a message at list price | It slips on wording at times, so code checks what matters |
| `fetch` instead of a model SDK | Three providers through one small file | Provider quirks, such as Gemini's thought signatures, are ours to handle |
| Plain SQL, no ORM | The locking that prevents double orders is visible | Tables are made with `CREATE TABLE IF NOT EXISTS`, so changing a column needs care |
| Allergens come only from the dataset's tags | It never guesses about an allergy | It cannot answer about untracked ingredients such as onion, and says so |

## With more time

- Let outside MCP clients confirm on a Twiggy page, so a person's yes can be proved there too.
- Add OAuth for MCP in place of pasted tokens.
- Grow the eval with messages written by other people, since our rules were built with the sample requests in view.
- Add proper database migrations.
