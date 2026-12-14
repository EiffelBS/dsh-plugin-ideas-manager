# Agent write channel (Phase 2)

The ideas ledger is the single source of truth; every mutation goes through
the Host `/api/ideas` surface, never through a markdown file. This page is the
contract an **agent session** (or any loopback caller) must follow to read and
mutate the ledger programmatically — the same channel the Phase 3 "Start AI
analysis and create the idea" flow drives, and the one the migration script
uses.

The base write channel remains the already-shipped REST surface. The bounded
summary-first reads add an additive bounded read contract without changing the
action protocol.

## Endpoints (all under `IDEAS_API_PREFIX = /api/ideas`)

| Method | Path            | Purpose                                                        |
| ------ | --------------- | -------------------------------------------------------------- |
| GET    | `/api/ideas/state`  | Frozen full snapshot `{ revision, ideas: IdeaRecord[] }`, `no-store` |
| GET    | `/api/ideas/state?view=list` | Existing board list projection (metadata + body excerpt) |
| GET    | `/api/ideas/state?view=summary` | Bounded filtered summary rows + explicit read metadata |
| GET    | `/api/ideas/state?view=detail` | Bounded field-selectable detail rows + explicit read metadata |
| GET    | `/api/ideas/idea?id=<id>` | One full target/follow-up record |
| POST   | `/api/ideas/action` | Apply ONE action, returns the resulting full snapshot (200)   |
| GET    | `/api/ideas/events` | Revision-only stream + 15 s heartbeat                        |
| POST   | `/api/ideas/launch` | Start the idea's execution — dedicated route, not a verb |

## Bounded read views

`GET /api/ideas/state` without `view` remains the byte-compatible full ledger
snapshot. Agent analysis and board operations should use the additive bounded
contract instead:

- `view=summary` defaults to identity, title, status, timestamps, idea number,
  workspace, tags, summary, TaskBoard link, and direct follow-up lineage.
- `view=detail` defaults to all bounded top-level fields except `body` and
  `analysisAudit`.
- `workspaceId` is an exact filter. `status`, `id`, `number`, and `fields` are
  repeatable; `status` and `fields` also accept comma-separated values. IDs
  and numbers form one selector group, then workspace/status filters apply.
- `limit` is 1..200 (default 100), `offset` is non-negative, and `bodyLimit`
  is 0..4096 UTF-8 bytes. Selecting `body` without enough budget is explicit:
  the row is empty/short and `meta.bodyTruncated` is true.
- The complete JSON response is capped at 512 KiB. Trailing rows are removed
  first; `meta.rowTruncated` and `meta.nextOffset` make that loss visible.

The response keeps the current ledger `revision` at the top level. `meta`
always contains `view`, selected `fields`, `bodyLimitBytes`, `limit`, `offset`,
`matched`, `returned`, `rowTruncated`, `nextOffset`, `bodyTruncated`, and
`omittedFields`. `analysisAudit` is always listed as omitted because it may
contain another full body. Use the existing raw single-idea route when the
complete target body or audit is required.

Example:

    GET /api/ideas/state?view=summary&workspaceId=ws-1&status=open&status=archived&fields=summary&limit=100&offset=0

No read view creates a cache: every response is projected from the current
ledger document, and every write still commits atomically through the existing
action protocol.

## Fence

Every request must come from loopback **and** carry a browser same-origin
signal — a bare `curl` without markers gets `403`:

```http
Origin: http://127.0.0.1:<port>
Sec-Fetch-Site: same-origin
```

The third accepted marker is the Host's browser-auth cookie (`dsh-auth-*` in
the `Cookie` header). The official DSH Desktop shell serves the Web GUI from
`dsh-app://app/` and forwards the page's Host requests itself, deleting `origin`
and `sec-fetch-site` on the way, then attaching that cookie; without it the
whole `/api/ideas*` family answered `403` inside the desktop app. The
credential is the shell's proof of an application on this machine — a
marker-less request that does not carry it stays refused.

This is the sibling-plugin discipline (task-board / ssh family): a tripwire
against stray local tooling, **not** an authority check — any local process can
forge these headers. The agent is the same user on the same machine, so this
is the accepted trust boundary. Content-type must be `application/json`
(`415` otherwise).

### The Desktop transport is different — 401 means the shell cookie, not the markers

Behind the **Desktop shell** the page origin is `dsh-app://app`, and the
Host sits behind the shell's own auth gate *before* these routes: it
requires the per-host `dsh-desktop-session` cookie the Electron main
process generates, hands to its owned Host out of band, and attaches to
the requests IT forwards — deliberately never exposed to the page or to
agent subprocesses. From a shell-spawned analyst session, direct loopback
HTTP therefore answers plain-text `401 unauthorized` however complete the
same-origin marker set is, and with any guessed cookie value: the plugin
fence below would have accepted loopback + markers, and refuses other
callers with `403`. **`401` on Desktop is a transport fact, not a header
bug to iterate on** — and the fix is not to hand the cookie to agent
environments (that would widen a shell-only credential into every
subprocess the session spawns; no such injection exists or is planned).

The sanctioned Desktop channel is the in-process `ideas_*` agent tools
(`ideas_list` / `ideas_get` / `ideas_capture` / `ideas_update` /
`ideas_triage` / `ideas_relate` / `ideas_merge` / `ideas_launch` /
`ideas_review`), which never leave the Host process and so never meet the
gate. Launch prompts detect the transport from the page origin
(`isFetchableIdeasOrigin`): an http(s) origin keeps HTTP as a fallback
behind the tools; a non-http shell origin emits tool-only instructions
and never presents the shell origin as a fetch base. The ledger stays
single-writer throughout — no second Host instance, no direct file edit.

### External agents (another harness, same machine) — the agent bridge

A session of a *different* harness has no `ideas_*` tools and no
`DSH_WEB_URL` unless a DSH shell spawned it. Two facts cause the classic
failure ("I cannot reach the board"): the Host port is per-deployment
(web: configurable — a historical default port proves nothing about a
given installation; Desktop shell: dynamic), and behind the Desktop
gate every outside HTTP caller meets the refusal above.

The sanctioned outside channel is the **agent bridge**
(`src/agent-bridge.ts`): the plugin's own loopback listener on an
ephemeral 127.0.0.1 port, authenticated by a per-host token
(`Authorization: Bearer <token>` or `X-Ideas-Bridge-Token`, constant-time
compared). It serves the board's own read contract and the same frozen
action/launch envelopes through the same in-process Host service — one
writer, one gate, no second authority. On listen it atomically publishes
`<DSH_HOME>/ideas/agent-bridge.json` ({format, version, port, url, pid,
startedAt} — never the token) beside the ledger, and removes exactly its
own file on close. The token lives in
`<DSH_HOME>/ideas/agent-bridge-token` (0600 where honoured), is reused
across restarts, and is rotated by deleting it and restarting the Host.
Trust boundary, stated plainly: any process running as this user can
read that one file — the same boundary the web transport's markers
assume. The token is never logged, returned by an endpoint, or written
to the discovery file. Bridge writes always carry an initiator (the
caller's, else `agent-bridge:external`), so an outside write can never
pose as a human write. Routes: `GET /api/ideas-bridge/health` (no token),
`GET .../state`, `GET .../idea?id=`, `POST .../action`, `POST .../launch`
— same parsers, caps and status discipline as the board routes; a bridge
`401` means a wrong/rotated token, which is a different answer from the
Desktop gate's `401` on the board port.

Discovery is `scripts/find-ideas-host.mjs`: bridge discovery file first
(verified by its health route), then `DSH_WEB_URL`, then loopback
listeners owned by the DSH process — one bounded probe each, verdict per
candidate, all answering Hosts listed, and the token *path* printed
(never the secret). The script writes nothing. When no bridge answers
and the verdict is `desktop-gate`, the outside agent's sanctioned moves
are: **read** the ledger file read-only (`<DSH_HOME>/ideas/ledger-v2.json`,
the Host stays its single writer), and **hand writes to a DSH session**
— board capture/re-analyze, or a DSH chat instructed to use the
`ideas_*` tools with the prepared title/body/tags/priority payload.
Retrying HTTP variations, hunting for the shell cookie, assuming a fixed
port, or editing the ledger file are all refused paths, and the script's
hand-off text says so verbatim.

## Envelope

```jsonc
{
  "requestId": "uuid-or-fresh-token",        // required, <= 256 chars, unique per logical mutation
  "action": { "kind": "...", /* verb fields */ },
  "initiator": "agent:session-<id>"          // optional, <= 256 chars, recorded by the host
}
```

- **`requestId` is the idempotency key**: replaying a request id returns the
  current state WITHOUT re-applying the mutation (dedupe survives restarts —
  the persisted request cache). Generate a fresh value per new mutation.
- `initiator` is a free-form tag the caller can use to stamp its writes
  (e.g. the session id); it is accepted for parity and recorded by the host.
- Unknown envelope keys are rejected (`400 invalid-action`).

## Verbs (the exact-keys surface of `parseActionEnvelope`)

| kind        | Fields (besides `kind`)                            | Effect |
| ----------- | -------------------------------------------------- | ------ |
| `create`    | `id`, `input: { title, body, summary?, tags?, value?, effort?, rationale?, rank?, workspaceId? }` | New open idea; `workspaceId` absent = generic group; `summary` = compact abstract (<= 300 chars) |
| `update`    | `ideaId`, `patch: { title?, body?, summary?, tags?, value?, effort?, rationale?, rank?, workspaceId? }` | Plain field update (no re-rank); `summary` null/blank clears |
| `triage`    | `ideaId`, `patch: { value?, effort?, rationale?, rank? }` | Priority opinion; re-ranks the idea's OWN workspace group transactionally |
| `move`      | `ideaId`, `status: open \| underReview \| archived` | Column move |
| `deliver`   | `ideaId`                                          | Archive + delivery stamp |
| `decline`   | `ideaId`, `decision?`                             | Reject |
| `followUp`  | `ideaId`, `input: { title, body }`                | Review rejected: child idea + parent archived |
| `restore`   | `ideaId`                                          | Reopen an archived/under-review idea |
| `delete`    | `ideaId`                                          | Remove the record |
| `reorder`   | `orderedIds: string[]`                            | Re-derive per-(status, workspace) group ranks from the list order |
| `import`    | `sourceId`, `ideas: IdeaRecord[]`                 | Bulk import (2 MiB limit, migration path) |
| `export`    | `workspaceId?`                                    | Return generated `IDEAS.generated.md` / `IDEAS-ARCHIVE.generated.md` |

## Launch route — NOT a verb

`POST /api/ideas/launch` is a **dedicated route, not an `IdeasAction`**: a launch
is not a ledger mutation, so it must not consume the persisted action dedupe
cache, and it answers a small object instead of a whole board snapshot.

| Field | Required | Meaning |
| ----- | -------- | ------- |
| `ideaId` | yes | The idea whose execution to start (unknown keys reject). |
| `model`  | no  | `provider/model` target id, pinned on the card (or on the new session). **Omit** the key (or send a blank string, which normalizes to absent) to keep the session default — `null` is rejected. |
| `requestId` | no | Replay key honoured for 60 s in memory: the same id answers the first outcome without re-posting the run. |
| `initiator` | no | Free label, accepted for envelope parity. |

Answer `200`: `{ ok: true, runId, runStatus: 'running' }`, plus `taskId` **only**
when the mirrored card ran. `runId` is the backend-neutral run handle: the card
id, or the session id on the direct-session backend.

**The host resolves the backend, the caller cannot choose it.** With the
task-board plugin present and the mirror on, the card is the run of record —
even for an idea that has no card yet (the launch mints it). Otherwise, and also
when the board turns out to be absent at click time, the host starts a fresh
direct session (`session/create` → `rename` → `selectModel` → `prompt`) through
the `typertGateway`, queueing the same prompt the card would carry. On the card
path the ordered writes are: resolve (reuse `ensureTask`, the deterministic
`idea-<id>` card) → `update{model}` (**model-only** — a content patch is refused
once the card has run) → `run`.

| Status | Error | Cause |
| ------ | ----- | ----- |
| `400` | `invalid-launch` | Body failed the exact-keys parser |
| `400` | the backend's own message (`task is already running or missing`, `archived task is read-only`, `confirmation-required: …`, `session create failed: …`) | Run gate refused |
| `403` | `forbidden` | Fence |
| `404` | `not-found` | Unknown idea |
| `405` / `413` / `415` | `method-not-allowed` / `body-too-large` / `json-required` | Route discipline |
| `409` | `taskboard-mirror-disabled` | No mirror, `autoMirror: false`, and no session gateway either |
| `409` | `ideas plugin is disabled` | Master switch off |
| `503` | `taskboard-unavailable` | The task-board plugin is absent or stopped answering, and no session gateway to fall back to |

Read back the outcome through the usual snapshot: `runStatus` (generic run
lifecycle, host-written) and `taskBoardStatus` (raw card observation) both land
on the idea, and a **settled `done` run** — whatever backend ran it — moves the
idea to `underReview` on the next poll tick. `runSessionId` is written with the
`running` stamp on the direct-session backend and cleared when the run settles;
it is host-written like the others and never accepted from the wire.

## Rank semantics (relative per workspace)

`rank` is a position INSIDE the idea's own `(status, workspace)` group — the
workspace-less ideas form one generic group. A `triage` re-ranks only that
group; other groups and the closed columns keep their ranks. The `reorder`
verb re-derives every group's ranks from the appearance order of the wire
list. Imported ideas carry the author's suggested rank; no data migration is
needed for relative ranks.

## Limits and errors

- `ACTION_LIMIT = 64 KiB` per action body (`413 body-too-large`), except
  `import` (`2 MiB`).
- Errors: `400 invalid-action` / business message (unknown id, bad title,
  follow-up on a non-under-review idea, …), `403 forbidden` (fence),
  `405 method-not-allowed`, `413 body-too-large`, `415 json-required`.
- Success (`200`) body = the resulting snapshot `{ revision, ideas }` (the
  `export` verb returns `{ ok: true, export }` instead). The caller can read
  the new revision / idea state directly from that response — no second GET.

## Reference example (Node 18+, matches the Phase 2 spike)

```js
import { request } from 'node:http'
import { randomUUID } from 'node:crypto'

const base = new URL('http://127.0.0.1:3101')
const headers = {
  origin: base.origin,
  'sec-fetch-site': 'same-origin',
}

function post(path, body) { /* fetch-style helper, headers + content-type: application/json */ }

// 1. Snapshot
const state = await post('/api/ideas/state')                    // GET
// 2. Capture with a priority opinion (rank 1 of its workspace group)
const created = await post('/api/ideas/action', {
  requestId: `ideas-${randomUUID()}`,
  initiator: 'agent:my-session',
  action: { kind: 'create', id: `idea-${randomUUID()}`, input: {
    title: '…', body: '…', workspaceId: '…', value: 4, rank: 1 } },
})
// 3. Read the verdict straight from the response
const rank = created.ideas.find(idea => idea.id === createdId)?.rank
```

## Phase 3 — AI capture (board → analysing session)

The board's "Start AI analysis and create the idea" button (workspace-targeted
captures only; known-to-app workspaces) hands the captured idea to a fresh DSH
session instead of creating it manually:

1. The modal closes immediately — non-blocking, nothing stays pending.
2. The plugin calls `sessions.create({ workspaceId })` then
   `session.prompt([{ type: 'text', text }], 'queue')` on the resolved session
   face (`scope` → `sessionOf`), both duck-typed and optional — an absent
   service keeps the plain manual Create. Once the run is queued the plugin
   **reveals the session** through the shell's navigation face
   (`uiWorkspace.openSession`, the same one the "Open session" link uses).
   That is not decoration: a current DSH host groups the session tree per
   Workspace and draws only a bounded window of each group, and the analyst
   session is created in the IDEA's workspace — not the one the board is open
   in — so without a reveal it can run for minutes, create the card and never
   be seen. The reveal is best-effort (a shell with no navigation face still
   launches the analysis) and it happens only after a successful queue, so a
   failed launch never opens an empty conversation.
3. The launch prompt is MINIMAL: it carries only what the skill cannot know —
   the captured idea, the workspace (title + id), the priority hints, the
   transport (on web the server **origin**, dynamic per instance; on the
   Desktop shell a tool-only instruction, never the shell origin as a fetch
   base), and a bounded summary selector that overrides an older installed
   skill. Re-analysis prompts carry compact stored metadata plus an exact id
   selector, never the stored body. The analyst then uses filtered
   `ideas_list` pages and `ideas_get` reads (HTTP `state?view=summary` +
   single-idea reads as the web fallback spelling) under the bounded workflow
   in `docs/summary-first-context.md`. The analysis methodology AND the
   full write-channel contract live in the **`ideas-analyst` skill** the Host
   installs at `<dshHome>/skills/ideas-analyst/SKILL.md` (user-dsh root, rank
   400 — every session sees it, whatever the workspace). The session loads it
   from the `available_skills` catalog and follows it; if the file is missing,
   a one-line fallback in the prompt points it at the tools (or, on web, the
   origin) and asks it to use its own judgement.
4. The session writes exactly through the channel the skill documents —
   the `ideas_*` tools preferred (in-process; the only channel that works
   behind the Desktop shell, see the transport note under Fence above),
   HTTP as the web fallback (initiator
   `plugin:ideas-manager:ai-capture`, fresh requestId per action) — reads
   the `id` / `ideaNumber` from the answer (re-reading the target to
   confirm value/effort/rank/rationale landed), decides value/effort (1..3) and
   a PER-WORKSPACE rank via the `triage` verb, then reports the ranking
   decision to the human in the requester's language (English by default).

### Skill-as-file design (decision, P3 refinement)

Splitting the analyst prompt into a minimal prompt + an installed skill:

- **Why a skill file**: the methodology (body structure, title policy, tag
  rules, per-workspace rank semantics) AND the write-channel contract evolve
  without touching the prompt, the plugin code, or the prompt-fidelity tests;
  it matches the task-board precedent (`<projectRoot>/.dsh/skills/task-board/
  SKILL.md`); and any agent session in the workspace can read it directly. The
  prompt stays thin and free of duplication.
- **Installation**: `src/skill-install.ts` writes the bundled skill
  (authored in `src/skills/ideas-analyst.ts`) to the user-dsh root on plugin
  activation. First-wins: a missing file is created, a present file is never
  overwritten (delete it to restore the bundled version); a divergent present
  file is logged. Best-effort — a read-only home never breaks plugin boot.
- **What stays in the prompt** (authored there, never in the skill): the
  per-capture data (workspace title + id, the human draft, the priority hints)
  and the server **origin** (dynamic per instance — only the page knows it).
  Everything else about the channel — headers, envelope, verbs CREATE/UPDATE/
  TRIAGE, the tags-objects/400 rule, the fresh-requestId/dedupe rule, the
  UTF-8 guidance — is FIXED and lives in the skill. Keeping the contract in
  the skill (single source) is what lets the prompt be minimal; the wire gate
  (`isIdeaTagList`, `parseActionEnvelope`, ACTION_LIMIT) is what enforces it
  server-side regardless of where the docs live.
- **Resolution precedence** (lowest rank wins): project `.dsh/skills` (100)
  beats the user-dsh install (400), so a project copy always wins over the
  plugin's default.
- **Frontmatter is parsed as strict YAML**: a skill whose frontmatter does not
  parse is silently dropped from the catalog (the provider logs
  `skill file ... ignored: invalid YAML frontmatter` and skips it). Keep
  `whenToUse:` a plain scalar (quote-free start, internal quotes fine —
  exactly like `task-board/SKILL.md`); a value that opens with `"..."` and
  then continues with unquoted text is invalid YAML and the skill never
  appears. A changed file is picked up without a restart (the skill-filesystem
  watcher invalidates), since the user-dsh root is scanned on every session
  catalog build.
- **No backticks inside the skill**: the SKILL.md is authored inside a TypeScript
  template literal, so any backtick in its body breaks the build (TS1005). Keep
  code examples on 4-space-indented lines and never use backtick fence/emphasis.
- **Bounded fan-out, one run = one card**: two rules live in the skill
  as text, because they are methodology and need no protocol change. The
  fan-out section lets the analyst split the analysis of ONE card across at most
  3 read-only sub-agents, only on a numeric threshold (the draft cites >= 2
  distinct subsystems, or a cited reference forces reads outside the cited
  paths — a narrow, declared exception to the #64/#65 bounded discipline). The
  principal analyst stays the only writer on the channel, synthesizes every
  return instead of pasting it, and runs solo with a mention in the report when
  the tool catalog exposes no delegation tool (the Host registers one only
  while its provider is loaded). The anti-multi-CREATE section caps a run at one
  card: a second create with a fresh requestId is a duplicate, and independent
  ideas discovered along the way go to the one optional `## Deferred ideas`
  section of the body (after Risks, ~2 KiB cap) instead of sibling cards.
  `followUp` stays the failed-run verdict — it requires an `underReview` parent
  and archives it. Recommendation (B) — sub-agents proposed to the execution
  run, read by `runPromptOf` — is deliberately out of scope.

Workspace-less captures always keep the plain manual Create.

## Phase 2 spike results (port 3101, test instance)

- Bare request without marker headers: `403`.
- Agent-style Node caller (Origin + `sec-fetch-site` + `initiator`): create
  `200`, triage (rank/value) applied, replay of the same `requestId`
  **deduped** (revision stable), delete cleanup — ledger returned to its exact
  prior state (35 ideas, no residual rows).
- Serving: the DSH client bundle is re-resolved per request; server-side
  plugin code (host routes/ledger) requires a server restart to pick up
  changes — irrelevant here since the channel ships unchanged.
