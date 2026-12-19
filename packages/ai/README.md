# AI service

An HTTP server that provides AI services to em.

It is an [Express](https://expressjs.com/) app that is deployed to [Vercel](https://vercel.com/) as a single [Vercel Function](https://vercel.com/docs/frameworks/backend/express). `src/index.ts` exports the Express app as its default export, so there is no `app.listen` or process manager. `vercel.json` disables Vercel's Git deployments because production is deployed by GitHub Actions instead.

## Routes

- `GET /` - Health check. Returns `Server is running`.
- `POST /ai/defineTerm` - Writes a 10–20 word dictionary entry for each term in one LLM request. The request body is `{ "terms": ["..."] }`; the response is `{ "definitions": ["..."] }` in matching order on success or `{ "error": "..." }` on failure. The client appends `/defineTerm` to `VITE_AI_URL`.
- `POST /ai/generateThought` - Generates a complete replacement for the target thought marked with `[x]` in each indented input outline in one LLM request; context thoughts are marked with `[]`. The request body is `{ "inputs": ["..."] }`; the response is `{ "thoughts": ["..."] }` in matching order on success or `{ "error": "..." }` on failure. The client appends `/generateThought` to `VITE_AI_URL`.
- `POST /ai/generateEmoji` - Generates ten distinct, ordered emoji for each thought value in one LLM request. The request body is `{ "values": ["..."] }`; the response is `{ "emojis": [["...", "..."]] }` with one list per value in matching order on success or `{ "error": "..." }` on failure. The client appends `/generateEmoji` to `VITE_AI_URL`.
- `POST /ai/organizeThought` - Reorganizes a numbered indented outline of thoughts. Lines marked `[n]` are reorganizable; `[]` lines are context-only (the parent or unselected siblings). The model returns the final state as an indented outline with `[n]` for existing thoughts and `[new]` for new thoughts. The route validates and converts that text before responding with `{ "outline": [{ "id": "1" | null, "text": "..." | null, "children": [] }] }`, or `{ "error": "..." }` on failure. The client appends `/organizeThought` to `VITE_AI_URL`.

## Local development

### Setup

Install dependencies from the repository root:

```sh
yarn
```

Create `packages/ai/.env.local` with an OpenAI API key for development. This file is ignored by git. `OPENAI_API_KEY` is the fallback for every service, so a single key is all that local development needs. See [API keys](#api-keys) for the per-service keys used in deployment.

```dotenv
OPENAI_API_KEY=your-development-key
```

### Running and testing the server

Local development runs the Express app directly with `tsx`, loads `.env.local`, watches the source for changes, and listens on port 3111 by default to match the client's `VITE_AI_URL` in `.env.development`. Set `PORT` to override the server port. It does not require a Vercel login or project link.

```sh
cd packages/ai
yarn start
```

Check the health route:

```sh
curl http://localhost:3111/
```

It should return `Server is running`. Then make a real OpenAI request:

```sh
curl --request POST \
  --header 'Content-Type: application/json' \
  --data '{"inputs":["[] Films\n  [] Watched\n    [] Carol\n      [x] Starring:"]}' \
  http://localhost:3111/ai/generateThought
```

The response should contain `{ "thoughts": ["..."] }`. To test Generate Thought in the app, leave the AI server running and start em from the repository root in a second terminal with `yarn start`.

Other scripts:

- `typecheck` - Type-check the source with `tsc` (no emit). Not used by Vercel, which builds the function from source.

Live model evaluations live in `src/evals/` and run together from the repository root with `yarn test:evals`. The Evals workflow (`.github/workflows/evals.yml`) runs them on pull requests that change a prompt, its evaluation, the shared helpers in `src/evals/helpers/`, `completeChat`, or the `@types` enums, using the `OPENAI_API_KEY` repository secret, which should be a dedicated, budgeted key; a prompt change runs only its own evaluation. The Generate Emoji evaluation checks the ranking: each semantic category from issue #4400 lists one to three must-have concepts with their acceptable variants, and every concept must appear in the generated top five. Each category is generated three times and must satisfy the criterion in a majority, which replaces the retry for these cases (`retry: 0`) so that a single lucky attempt cannot pass a category; the generated lists are logged for every category so the fixtures can be tuned against them. Dog and Irritable, which the prompt is known to get wrong (#5830), run as open cases. The Generate Thought evaluation asserts against the model's complete replacement thought, covering alphabetical sequence completion, typo correction, parent and sibling context, nested capital generation, top-level sequences, partial fill-in, replacement of misplaced items, and omission of context-only text. The Organize Thought evaluation asserts directly against the model's indented textual final state, covering semantic groups, compound splitting without duplication, preserved nesting, reclassification into existing categories, and omission of context-only thoughts. The Generate Thought and Organize Thought cases retry failures up to twice to accommodate model nondeterminism. Any evaluation can mark a case as open by wrapping its test function in `openCase` from `src/evals/helpers/openCase.ts` with the number of the issue tracking it, as in `it.concurrent('…', openCase(5830, async () => { … }))`. An open case runs and is logged like any other, but a miss does not fail the run; a case with retries is let through only after its last attempt, so it is reported as passing exactly when it would pass as a normal case. When an open case passes, the run logs it and adds a notice annotation, which the GitHub Actions reporter shows on the Evals check, so the case can be promoted to a normal one and its issue updated. Evaluations require the corresponding service key or the shared fallback, from `.env.local` locally or from the environment in CI, and are intentionally excluded from the default deterministic test suite.

> **Note:** This package has no `build` script on purpose. A `build` script makes Vercel run a static build and then fail looking for an output directory; omitting it lets Vercel auto-detect the Express app and deploy it as a Function.

## Deploying to Vercel

The package is deployed at [ai.emthought.space](https://ai.emthought.space) by a dedicated Vercel project (`em-ai`) connected to this repository.

In the Vercel project settings (Settings → Build and Deployment):

- **Root Directory** = `packages/ai`. Keep "Include files outside of the Root Directory" enabled so the Yarn workspace install resolves from the repo root.
- **Framework Preset** = `Express`. `vercel.json` pins the preset, and the deployment workflows enable Vercel's unified
  backend builder so the TypeScript module graph is bundled instead of being emitted as unresolved Node ESM imports.
- **Framework Settings** — leave Build Command and Output Directory overrides off. The Install Command may be overridden with `yarn`.
- **Deployment Protection** — Vercel Authentication must be disabled so em clients can reach the service.

Set the keys described under [API keys](#api-keys) in both the `em-ai` Production and Preview environments. Give
Preview its own OpenAI project rather than only its own keys: the preview workflow runs pull request code, including
approved fork code, and budgets, rate limits, and model allowlists are project settings, so the project is the boundary
that bounds the blast radius. A project budget only sends a notification and does not stop requests once it is reached;
the only hard stop OpenAI provides is prepaid credits with auto-recharge disabled, which applies to the whole
organization. Keys are server secrets and must never be added to the repository or exposed through a `VITE_*` variable.

Production is deployed by the `Vercel Production` GitHub Actions workflow on every push to `main`. The workflow selects `em-ai` with `VERCEL_PROJECT_ID_EM_AI`, runs `vercel pull`, `vercel build --prod`, and `vercel deploy --prebuilt --prod`.

Pull requests are deployed by the `Vercel Preview` workflow. It deploys `em-ai` first, checks the health route, and
then builds the matching `em` preview with the generated AI deployment URL as `VITE_AI_URL`. The pull request's
GitHub deployment links to the user-facing `em` preview, while the workflow summary includes the `em-ai` URL for
diagnostics. Vercel Authentication must remain disabled for preview deployments so the browser can call the API.

Vercel's own Git deployment is disabled in `vercel.json` to prevent duplicate deployments. The repository's `.env.production` sets the AI service base URL to `https://ai.emthought.space/ai`.

### API keys

Each service authenticates with its own OpenAI API key so that its usage and spend can be read separately.
`completeChat` looks up `OPENAI_API_KEY_{SERVICE}` for the `Service` it is passed and falls back to `OPENAI_API_KEY`.

| Service          | Environment variable              |
| ---------------- | --------------------------------- |
| Define Term      | `OPENAI_API_KEY_DEFINE_TERM`       |
| Generate Emoji   | `OPENAI_API_KEY_GENERATE_EMOJI`   |
| Generate Thought | `OPENAI_API_KEY_GENERATE_THOUGHT` |
| Organize Thought | `OPENAI_API_KEY_ORGANIZE_THOUGHT` |

Adding a service means adding a member to [`src/@types/Service.ts`](src/@types/Service.ts), passing it to
`completeChat`, and creating a key of the same name in the OpenAI dashboard. The fallback keeps a deployment that sets
only `OPENAI_API_KEY` working, at the cost of merging that service into the shared key's total.

API key is a reporting dimension in the OpenAI dashboard: the Usage and Spend views filter and group by key, and the
Usage and Costs APIs accept `api_key_ids` and `group_by=api_key_id`. The Costs API identifies a key by its ID rather
than its name, so match the ID against the key list in the dashboard when reading a report.

Keys segment reporting only. Two keys in the same project draw on the same budget and the same rate limits, and there
is no per-key spend cap.

### Rate limiting

All `/ai` routes share the `ai-api` Vercel Firewall rate limit. Configure it in the `em-ai` Vercel project under Firewall → Configure → New Rule (not New Rate Limit):

1. Set the rule name to `AI API Rate Limit`.
2. Set the condition to `@vercel/firewall` with Rate Limit ID `ai-api`.
3. Use a fixed window of 10 requests per 60 seconds. The key appears as `API controlled`; the SDK defaults it to the incoming client IP.
4. Set the action to `Too Many Requests (429)`, add the rule, review the changes, and publish them.

The server returns `{ "error": "Rate limit reached" }` with status `429` when the limit is exceeded.

The Vercel Firewall is unavailable during local development, so local requests are not limited. If the rate-limit service fails in production, the request is allowed and the failure is logged rather than disabling the AI API.

### Production smoke tests

```sh
curl https://ai.emthought.space/
curl --request POST \
  --header 'Content-Type: application/json' \
  --data '{"inputs":["[] Films\n  [] Watched\n    [] Carol\n      [x] Starring:"]}' \
  https://ai.emthought.space/ai/generateThought
curl --request POST \
  --header 'Content-Type: application/json' \
  --data '{"terms":["Dog","Apple"]}' \
  https://ai.emthought.space/ai/defineTerm
```

The first request must return `Server is running`; the second must return JSON containing one `thoughts` entry; the third must return JSON containing two `definitions`. Smoke-test Generate Emoji with the same request shape documented under Routes and `/ai/generateEmoji`.

## Metrics

Function metrics (invocations, duration percentiles, error rate, cold starts, memory) are provided automatically by Vercel's built-in [Observability](https://vercel.com/docs/observability) dashboard. There is no `/metrics` endpoint or Prometheus/Graphite setup in this server.

## Environment variables

- `OPENAI_API_KEY` — fallback OpenAI API key for any service that has no key of its own.
- `OPENAI_API_KEY_DEFINE_TERM` — per-service key for Define Term in the `em-ai` Vercel Production and Preview environments. See [API keys](#api-keys).
- `OPENAI_API_KEY_GENERATE_EMOJI` — per-service key for Generate Emoji in the `em-ai` Vercel Production and Preview environments. See [API keys](#api-keys).
- `OPENAI_API_KEY_GENERATE_THOUGHT` — per-service key for Generate Thought in the `em-ai` Vercel Production and Preview environments. See [API keys](#api-keys).
- `OPENAI_API_KEY_ORGANIZE_THOUGHT` — per-service key for Organize Thought in the `em-ai` Vercel Production and Preview environments. See [API keys](#api-keys).
- `PORT` — optional local server port. Defaults to `3111`.
- `VITE_AI_URL` — public, build-time client base URL. Development uses `http://localhost:3111/ai`, production uses `https://ai.emthought.space/ai`, and pull request builds receive their matching `em-ai` preview URL from the workflow.
