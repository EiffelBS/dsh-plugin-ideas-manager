/**
 * Agent tools for the Ideas board.
 *
 * Until now an agent that wanted to write an idea had to hand-build the
 * `{requestId, action, initiator}` envelope, survive the PowerShell/BOM traps
 * of doing it from a shell, and know the re-rank policy by heart. These nine
 * tools are the DSH-native counterpart of the board UI, exactly as the task
 * board's own `task_board_*` tools are: any session can capture, update,
 * triage, relate, merge, launch and settle idea work without a browser.
 *
 * Three rules make this surface trustworthy rather than merely convenient:
 *
 *  - **One path, not two.** A tool never re-implements a verb. It builds the
 *    same JSON envelope the HTTP route accepts and hands it to
 *    {@link parseActionEnvelope} (or {@link parseLaunchBody} for a launch)
 *    BEFORE calling the Host service, so the wire gate that refuses an unknown
 *    key refuses it here too, and a tool call and an HTTP call cannot drift.
 *  - **No HTTP loopback.** Every call goes straight to the Host service object
 *    inside the Host process; nothing leaves the machine and nothing depends on
 *    the web server being up.
 *  - **An agent cannot forge the Host's own bookkeeping.** `runStatus`,
 *    `runSessionId` and `taskBoardId` are host-written system fields the wire
 *    gate never accepts from an idea verb; {@link writableAction} re-checks
 *    them here so the invariant survives a future refactor of the gate.
 *
 * Domain refusals come back as `ok:false` values the model can read and act on
 * rather than as thrown errors, and every read is bounded.
 *
 * The relations (`relatesTo`, `blocks`, and the DERIVED `blockedBy`) are the
 * reason this surface grew a relate tool: the ledger has carried them, but
 * they rode only on the HTTP patch, so an agent asked to state
 * one had to hand-build an envelope — or go read the plugin's source to find out
 * the model had one at all. Two rules keep that surface honest:
 *
 *  - **`blockedBy` is answered, never written.** It is the inverse of another
 *    row's `blocks` and is stored nowhere, so every read derives it from the
 *    snapshot ({@link ideaBlockedBy}) instead of asking the caller to know the
 *    direction. Writing it is refused by the wire gate, tool or not.
 *  - **An edit is an ADD/REMOVE, never a replacement.** The wire patch replaces
 *    a whole list, which is a foot-gun an agent walks into silently; the tool
 *    therefore computes the complete list from the record it just read, so an
 *    edge the caller did not name survives, and a call that would change nothing
 *    writes nothing at all (no revision, no mirror round trip, no log line).
 *
 * Deliberately absent: any way to confirm a permission, raise a card, or take
 * the mirror's own decisions. Those are the human's.
 *
 * @module dsh-plugin-ideas-manager/agent-tools
 */

import type { Context } from '@deepseek-ai/cordis'
import { IDEA_RELATION_LIMIT, IDEA_TAG_LIMIT, IDEAS_MERGE_MODES, ideaBlockedBy, normalizeRelationIds, rankBlockConflicts, type IdeaMergeMode, type IdeaRecord, type IdeaTag } from './core/ideas.ts'
import {
  buildIdeasReadSnapshot,
  parseActionEnvelope,
  parseLaunchBody,
  IDEAS_READ_DEFAULT_LIMIT,
  IDEAS_READ_MAX_LIMIT,
  type IdeasReadField,
  type IdeasSnapshot,
} from './protocol.ts'

/**
 * The initiator the tools stamp on every write. It is what makes an agent's
 * write readable as one in the idea's own activity log ("an agent did this"),
 * exactly like the analyst sessions' `ai-capture` / `ai-reanalyze` labels.
 */
export const IDEAS_TOOL_INITIATOR = 'plugin:ideas-manager:agent-tool'

/** Registered tool names, in registration order. */
export const IDEAS_TOOL_NAMES = [
  'ideas_list',
  'ideas_get',
  'ideas_capture',
  'ideas_update',
  'ideas_triage',
  'ideas_relate',
  'ideas_merge',
  'ideas_launch',
  'ideas_review',
] as const

/**
 * The narrow Host face the tools need. `IdeasHostService` satisfies it
 * structurally, so tests and a future host drive the same surface.
 */
export interface IdeasToolHost {
  /** Current full ledger snapshot (metadata; the tools project it themselves). */
  snapshot(): IdeasSnapshot
  /** One full record, or undefined when the id is unknown. */
  idea(id: string): IdeaRecord | undefined
  /** Submit one confirmed Host action (the same call POST /api/ideas/action makes). */
  apply(requestId: string, action: unknown, initiator?: string): unknown
  /** Start an execution (the same call POST /api/ideas/launch makes). */
  launchIdea(ideaId: string, model?: string, requestId?: string): Promise<unknown>
}

/** One model-facing content block (structurally the DSH `ContentBlock` text node). */
interface ToolTextBlock {
  type: 'text'
  text: string
}

/** Execution identity the registry passes to a tool body (duck-typed on purpose). */
export interface IdeasToolRunContext {
  signal?: AbortSignal
  agent?: unknown
}

/**
 * A registry-ready tool definition. Declared structurally, not imported from
 * `@deepseek-ai/dsh-tools`: the registry consumes `{name, description,
 * parameters, output, execute}` and nothing else, and this plugin must keep
 * booting on a Host that serves no tools service at all — so it must not make
 * the tools package a load-time dependency of its own entry point.
 */
export interface IdeasToolDefinition {
  readonly name: string
  readonly description: string
  /** Model-facing parameter schema: a compiled object-rooted JSON Schema. */
  readonly parameters: Record<string, unknown>
  readonly output: {
    /** Canonical output schema; `{}` is the standard unconstrained-JSON form. */
    readonly schema: Record<string, unknown>
    render(args: unknown, value: unknown): ToolTextBlock[]
  }
  execute(args: unknown, exec: IdeasToolRunContext): Promise<unknown>
}

/* --- JSON plumbing -------------------------------------------------------- */

/** Unconstrained JSON value the tools return (their output schema is the JSON node). */
type Json = null | boolean | number | string | Json[] | { [key: string]: Json }

/** Model-facing JSON rendering shared by every tool. */
function renderJson(_args: unknown, value: unknown): ToolTextBlock[] {
  return [{ type: 'text' as const, text: JSON.stringify(value, null, 2) }]
}

/** Mark an already JSON-safe projection as the tool's canonical value. */
function json(value: unknown): Json {
  return value as Json
}

/** A domain refusal the model is expected to read and act on. */
function refused(code: string, message: string): Json {
  return json({ ok: false, code, message })
}

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}

/** A fresh replay key for one write (the ledger dedupes; a tool call never replays). */
function newRequestId(): string {
  return globalThis.crypto.randomUUID()
}

/* --- argument reading ----------------------------------------------------- */

/** Read one named string argument (blank collapses to undefined). */
function readString(args: Record<string, unknown>, key: string): string | undefined {
  const value = args[key]
  if (typeof value !== 'string') return undefined
  const trimmed = value.trim()
  return trimmed === '' ? undefined : trimmed
}

/** Read one named number argument (finite only). */
function readNumber(args: Record<string, unknown>, key: string): number | undefined {
  const value = args[key]
  return typeof value === 'number' && Number.isFinite(value) ? value : undefined
}

/**
 * Read a list of tag NAMES. The tool speaks names only: a prompt prefix is a
 * board-level decision an agent has no business making by accident, and the
 * wire tag object stays one shape away.
 */
function readTagNames(args: Record<string, unknown>): string[] | undefined {
  const value = args.tags
  if (!Array.isArray(value)) return undefined
  const names: string[] = []
  for (const entry of value) {
    if (typeof entry !== 'string') continue
    const name = entry.trim()
    if (name !== '' && !names.includes(name)) names.push(name)
  }
  return names.length === 0 ? undefined : names
}

/**
 * Read the tag list of an UPDATE: the complete replacement list, or undefined
 * when the caller sent no `tags` at all (absent leaves the stored list alone).
 *
 * Entries may be plain names (the capture spelling) or wire objects
 * `{name, promptPrefix?}`. The one asymmetry with capture is deliberate and
 * load-bearing: a name that already sits on the idea inherits that tag's
 * stored `promptPrefix` verbatim when the caller sent none, because the wire
 * patch replaces the WHOLE list — resending a kept tag by name alone would
 * otherwise erase a human-written launch line without a word. An explicit
 * `promptPrefix` (even blank, which normalizes away) is the caller's word;
 * only an ABSENT one inherits. An empty result is the caller's `null` (clear):
 * the wire gate refuses a present-but-empty tag array, exactly as over HTTP.
 *
 * @param args - the raw tool arguments.
 * @param existing - the idea's stored tags, the inheritance source.
 * @returns the replacement list, `null` to clear, or undefined when absent.
 */
function readUpdateTags(args: Record<string, unknown>, existing: readonly IdeaTag[] | undefined): IdeaTag[] | null | undefined {
  if (!Array.isArray(args.tags)) return undefined
  const inherited = new Map((existing ?? []).map(tag => [tag.name, tag.promptPrefix] as const))
  const tags: IdeaTag[] = []
  const seen = new Set<string>()
  for (const entry of args.tags) {
    let name: string | undefined
    let prefix: string | undefined
    let prefixSent = false
    if (typeof entry === 'string') {
      name = entry.trim()
    } else if (typeof entry === 'object' && entry !== null) {
      const row = entry as Record<string, unknown>
      if (typeof row.name !== 'string') continue
      name = row.name.trim()
      if ('promptPrefix' in row) {
        prefixSent = true
        prefix = typeof row.promptPrefix === 'string' && row.promptPrefix.trim() !== '' ? row.promptPrefix : undefined
      }
    }
    if (name === undefined || name === '' || seen.has(name)) continue
    seen.add(name)
    const kept = prefixSent ? prefix : inherited.get(name)
    tags.push(kept === undefined ? { name } : { name, promptPrefix: kept })
  }
  return tags.length === 0 ? null : tags
}

/* --- the shared write path ------------------------------------------------ */

/**
 * Host-written system fields: an idea verb NEVER accepts them from a caller,
 * so the tools never build one and never forward one.
 */
const FORBIDDEN_SYSTEM_FIELDS = ['runStatus', 'runSessionId', 'taskBoardId'] as const

/**
 * Whether an action the tools are about to submit carries a host-written system
 * field. Belt and braces over the wire gate: if the gate is ever relaxed, this
 * stays the reason an agent cannot forge a run stamp or claim a card.
 * @param action - the action object about to be submitted.
 */
export function carriesSystemField(action: unknown): boolean {
  if (typeof action !== 'object' || action === null) return false
  const seen = new Set<object>()
  const walk = (value: unknown): void => {
    if (typeof value !== 'object' || value === null || seen.has(value)) return
    seen.add(value)
    if (Array.isArray(value)) {
      for (const entry of value) walk(entry)
      return
    }
    for (const [key, entry] of Object.entries(value as Record<string, unknown>)) {
      if ((FORBIDDEN_SYSTEM_FIELDS as readonly string[]).includes(key)) throw new Error(`field ${key} is host-written`)
      walk(entry)
    }
  }
  try {
    walk(action)
    return false
  } catch {
    return true
  }
}

/**
 * Submit one action through the EXACT wire gate the HTTP route uses. The
 * envelope is built, parsed and only then applied, so an invalid action is
 * refused identically whichever surface asked for it.
 * @param host - the Host service face.
 * @param action - the action object to submit.
 * @returns the Host answer, or a readable refusal.
 */
function submitAction(host: IdeasToolHost, action: Record<string, unknown>): Json {
  if (carriesSystemField(action)) {
    return refused('forbidden-field', 'runStatus, runSessionId and taskBoardId are written by the Host, never by a caller')
  }
  const envelope = parseActionEnvelope({ requestId: newRequestId(), action, initiator: IDEAS_TOOL_INITIATOR })
  if (envelope === undefined) return refused('invalid-action', 'the action envelope was refused by the wire gate')
  try {
    host.apply(envelope.requestId, envelope.action, envelope.initiator)
    return json({ ok: true })
  } catch (error) {
    return refused('refused', messageOf(error))
  }
}

/* --- projections ---------------------------------------------------------- */

/**
 * Compact idea row for the model: identity, column, opinion, lineage, runs, and
 * the three relation lines.
 *
 * `blockedBy` is DERIVED — it exists on no row and rides no wire field — so it
 * is computed here from the whole snapshot ({@link ideaBlockedBy}). That is why
 * the snapshot is a REQUIRED argument: a summary that silently answered "nothing
 * waits on this card" because the caller passed no peers would be a confident
 * lie, and "which idea am I blocked by?" is the question this projection exists
 * to answer.
 *
 * @param idea - the row to project.
 * @param ideas - the whole snapshot, used to derive `blockedBy`.
 */
function ideaSummary(idea: IdeaRecord, ideas: readonly IdeaRecord[]): Record<string, unknown> {
  return {
    id: idea.id,
    ...(idea.ideaNumber === undefined ? {} : { number: `#${idea.ideaNumber}` }),
    title: idea.title,
    status: idea.status,
    ...(idea.summary === undefined ? {} : { summary: idea.summary }),
    ...(idea.workspaceId === undefined ? {} : { workspaceId: idea.workspaceId }),
    ...(idea.tags == null ? {} : { tags: idea.tags.map(tag => tag.name) }),
    ...(idea.value === undefined ? {} : { value: idea.value }),
    ...(idea.effort === undefined ? {} : { effort: idea.effort }),
    ...(idea.rank === undefined ? {} : { rank: idea.rank }),
    ...(idea.rationale === undefined ? {} : { rationale: idea.rationale }),
    ...(idea.taskBoardId === undefined ? {} : { taskBoardId: idea.taskBoardId }),
    ...(idea.runStatus === undefined ? {} : { runStatus: idea.runStatus }),
    ...(idea.followUpOfId === undefined ? {} : { followUpOfId: idea.followUpOfId }),
    ...(idea.deliveredAt === undefined ? {} : { deliveredAt: idea.deliveredAt }),
    ...(idea.decision === undefined ? {} : { decision: idea.decision }),
    ...(idea.relatesTo === undefined ? {} : { relatesTo: idea.relatesTo }),
    ...(idea.blocks === undefined ? {} : { blocks: idea.blocks }),
    ...(ideas.length === 0 ? {} : { blockedBy: ideaBlockedBy(ideas, idea.id) }),
    ...(idea.events === undefined ? {} : { activity: idea.events }),
  }
}

/** One idea as an answer prints it: `#N Title`, or the bare id when unnumbered. */
interface IdeaRef {
  id: string
  number?: string
  title?: string
}

/**
 * The three relation lines of one idea, every target resolved to its `#N` and
 * title while the board still knows it.
 *
 * A bare id is what made the edge look unopenable: an agent reporting "blocks
 * the mirror card" needs the number, and an unresolved target is reported as
 * such rather than as a confident empty label.
 *
 * @param ideas - the whole snapshot (relations are cross-row).
 * @param idea - the idea whose lines are projected.
 */
function relationViewsOf(ideas: readonly IdeaRecord[], idea: IdeaRecord): Record<string, unknown> {
  const byId = new Map(ideas.map(item => [item.id, item]))
  const targets = (ids: readonly string[]): Array<Record<string, unknown>> => ids.map(id => {
    const target = byId.get(id)
    if (target === undefined) return { id }
    return {
      id,
      ...(target.ideaNumber === undefined ? {} : { number: `#${target.ideaNumber}` }),
      title: target.title,
    }
  })
  return {
    relatesTo: targets(idea.relatesTo ?? []),
    blocks: targets(idea.blocks ?? []),
    blockedBy: targets(ideaBlockedBy(ideas, idea.id)),
  }
}

/**
 * The inverse of the stored `blocks` for every idea at once, in one pass.
 *
 * Built once per read for the same reason the board builds its relation index
 * once per paint: `blockedBy` is derived from the other rows, so asking per row
 * would be O(rows²) on every page.
 *
 * @param ideas - the whole snapshot.
 * @returns target id -> the ids of the ideas that block it.
 */
function blockedByIndexOf(ideas: readonly IdeaRecord[]): Map<string, string[]> {
  const index = new Map<string, string[]>()
  for (const idea of ideas) {
    for (const target of idea.blocks ?? []) {
      const blockers = index.get(target)
      if (blockers === undefined) index.set(target, [idea.id])
      else blockers.push(idea.id)
    }
  }
  return index
}

/**
 * The declared dependencies ONE idea contradicts, in either direction, resolved
 * to the same `#N Title` shape every other view prints.
 *
 * A triage and a relation write are the only two things that can put a card
 * above its own blocker, so the two answers carry the verdict instead of leaving
 * the caller to compare ranks by hand. Advisory, never a refusal: see
 * `rankBlockConflicts`.
 *
 * @param ideas - the whole snapshot (the scan compares across it).
 * @param ideaId - the card the caller just wrote.
 * @returns the conflicts naming that card, `blocked` and `blocker` resolved.
 */
function rankConflictsIn(ideas: readonly IdeaRecord[], ideaId: string): Array<{ role: 'blocked' | 'blocker', blocked: IdeaRef, blocker: IdeaRef }> {
  const byId = new Map(ideas.map(idea => [idea.id, idea] as const))
  return rankBlockConflicts(ideas)
    .filter(pair => pair.blockedId === ideaId || pair.blockerId === ideaId)
    .map(pair => ({
      role: pair.blockedId === ideaId ? 'blocked' as const : 'blocker' as const,
      blocked: ideaRefOf(byId.get(pair.blockedId)),
      blocker: ideaRefOf(byId.get(pair.blockerId)),
    }))
}

/** `#12 Fix the poll`, or the bare id for a row the ledger has not numbered. */
function ideaRefOf(idea: IdeaRecord | undefined): IdeaRef {
  if (idea === undefined) return { id: 'unknown' }
  return { id: idea.id, ...(idea.ideaNumber === undefined ? {} : { number: `#${idea.ideaNumber}` }), title: idea.title }
}

/**
 * The OPEN ideas one idea waits for, resolved to `#N Title`.
 *
 * Only open ones: a delivered or archived blocker is satisfied in practice, and
 * an answer that keeps naming it long after it landed teaches the model to skip
 * the field. This is the launch context — reported, never enforced.
 *
 * @param ideas - the whole snapshot (a blocker may sit outside any filter).
 * @param ideaId - the idea being launched.
 * @returns the blockers, in the board's own order.
 */
function openBlockersIn(ideas: readonly IdeaRecord[], ideaId: string): IdeaRef[] {
  const byId = new Map(ideas.map(idea => [idea.id, idea] as const))
  return ideaBlockedBy(ideas, ideaId)
    .map(id => byId.get(id))
    .filter((idea): idea is IdeaRecord => idea !== undefined && idea.status === 'open')
    .map(ideaRefOf)
}

/** The recorded activity of an idea, oldest first, as one timeline. */
function activityOf(idea: IdeaRecord): unknown[] {
  return (idea.events ?? []).map(entry => ({ at: entry.at, verb: entry.verb, actor: entry.actor, summary: entry.summary }))
}

/**
 * Field list of the bounded list projection the tools read through.
 *
 * `relatesTo` and `blocks` are SELECTED rather than fetched: they are lists of
 * ids, not bodies, so a page of 200 rows pays a few hundred bytes for the whole
 * relation graph — the difference between an agent that can answer "what does
 * this workspace wait on?" and one that has to fetch every card to find out.
 */
const LIST_FIELDS: IdeasReadField[] = [
  'summary', 'rank', 'value', 'effort', 'rationale', 'tags', 'workspaceId',
  'taskBoardId', 'taskBoardStatus', 'runStatus', 'deliveryNote',
  'followUpOfId', 'deliveredAt', 'decision', 'relatesTo', 'blocks',
]

/** Split a comma-separated status list, keeping only the closed union members. */
function readStatuses(args: Record<string, unknown>): string[] {
  const raw = readString(args, 'status')
  if (raw === undefined) return []
  return raw.split(',').map(entry => entry.trim()).filter(entry => entry !== '')
}

/* --- tools ---------------------------------------------------------------- */

function buildListTool(host: IdeasToolHost): IdeasToolDefinition {
  return {
    name: 'ideas_list',
    description: [
      'Read the Ideas board: one bounded, filtered page of idea rows.',
      'Returns metadata only — title, column, tags, priority opinion, run state, lineage, relations — never the descriptions; call ideas_get for one idea in full.',
      'Relations ride on every row: relatesTo and blocks are the stored lists, and blockedBy is DERIVED from the other cards\' blocks, so "what is this card waiting on?" and "what waits on it?" are both answered here.',
      'The workspaceId, status (a comma-separated subset of open/underReview/archived/declined), tag and query filters are conjunctive.',
      'Follow meta.nextOffset while it is set to walk the whole match.',
      'Triggers: 想法, ideas, backlog, idees, 想法板, 看板, list ideas, what ideas do we have.',
    ].join(' '),
    parameters: {
      type: 'object',
      properties: {
        workspaceId: { type: 'string', description: 'Restrict to one workspace (omit for every workspace, including the generic one).' },
        status: { type: 'string', description: 'Comma-separated columns: open, underReview, archived, declined.' },
        tag: { type: 'string', description: 'Keep only ideas carrying this tag name.' },
        query: { type: 'string', description: 'Case-insensitive substring over title, summary and description excerpt.' },
        limit: { type: 'integer', description: `Rows in this page (default ${IDEAS_READ_DEFAULT_LIMIT}, maximum ${IDEAS_READ_MAX_LIMIT}).` },
        offset: { type: 'integer', description: 'Zero-based offset into the matched set.' },
      },
      required: [],
    },
    output: { schema: {}, render: renderJson },
    async execute(args) {
      const raw = typeof args === 'object' && args !== null ? args as Record<string, unknown> : {}
      const snapshot = host.snapshot()
      const workspaceId = readString(raw, 'workspaceId')
      const query = readString(raw, 'query')?.toLowerCase()
      const tag = readString(raw, 'tag')?.toLowerCase()
      const statuses = readStatuses(raw)
      // Filter BEFORE the bounded projection, never after: the offset must index
      // the matched set, or a page would silently drop matching rows.
      const matched = snapshot.ideas.filter((idea) => {
        if (workspaceId !== undefined && idea.workspaceId !== workspaceId) return false
        if (statuses.length > 0 && !statuses.includes(idea.status)) return false
        if (tag !== undefined && !(idea.tags ?? []).some(entry => entry.name.toLowerCase() === tag)) return false
        if (query !== undefined) {
          const haystack = `${idea.title}\n${idea.summary ?? ''}\n${idea.body}`.toLowerCase()
          if (!haystack.includes(query)) return false
        }
        return true
      })
      const limit = Math.min(Math.max(1, readNumber(raw, 'limit') ?? IDEAS_READ_DEFAULT_LIMIT), IDEAS_READ_MAX_LIMIT)
      const offset = Math.max(0, readNumber(raw, 'offset') ?? 0)
      const page = buildIdeasReadSnapshot({ ...snapshot, ideas: matched }, {
        fields: LIST_FIELDS,
        limit,
        offset,
      })
      // `blockedBy` is derived from the WHOLE document, not from the matched
      // page: a blocker outside the current filter still blocks a row inside it.
      const blockers = blockedByIndexOf(snapshot.ideas)
      return json({
        ok: true,
        revision: page.revision,
        matched: page.meta.matched,
        returned: page.ideas.length,
        nextOffset: page.meta.nextOffset,
        ideas: page.ideas.map(row => ({ ...row, blockedBy: blockers.get(row.id) ?? [] })),
      })
    },
  }
}

function buildGetTool(host: IdeasToolHost): IdeasToolDefinition {
  return {
    name: 'ideas_get',
    description: [
      'Read ONE idea in full: its complete description, its priority opinion, its relations, and its activity log (who did what, when — bounded to the last 50 entries).',
      'Relations come as the three lines a human reads on the card: related to, waits for (blocks), and is waited for (blockedBy, derived from the other cards).',
      'Also returns the compact rows of the follow-up ideas raised from this one.',
      'Triggers: 读取想法, 打开想法, idea detail, read idea, what happened to this idea.',
    ].join(' '),
    parameters: {
      type: 'object',
      properties: {
        ideaId: { type: 'string', description: 'Idea id, as reported by ideas_list or ideas_capture.' },
      },
      required: ['ideaId'],
    },
    output: { schema: {}, render: renderJson },
    async execute(args) {
      const raw = typeof args === 'object' && args !== null ? args as Record<string, unknown> : {}
      const ideaId = readString(raw, 'ideaId')
      if (ideaId === undefined) return refused('invalid-arguments', 'ideaId is required')
      const idea = host.idea(ideaId)
      if (idea === undefined) return refused('idea-not-found', `no idea with id ${ideaId}`)
      const ideas = host.snapshot().ideas
      const followUps = ideas
        .filter(entry => entry.followUpOfId === ideaId)
        .map(entry => ideaSummary(entry, ideas))
      return json({
        ok: true,
        // The raw record already carries the two STORED lists; `blockedBy` is
        // the one relation no row holds, so it is added here rather than left
        // for the model to reconstruct by reading every other card.
        idea: { ...idea, blockedBy: ideaBlockedBy(ideas, ideaId), activity: activityOf(idea) },
        relations: relationViewsOf(ideas, idea),
        followUps,
      })
    },
  }
}

function buildCaptureTool(host: IdeasToolHost): IdeasToolDefinition {
  return {
    name: 'ideas_capture',
    description: [
      'Capture an idea into the ledger: a title (required) plus the analysis as markdown in the body.',
      'Record a priority opinion at the same time: value, effort, rationale and a suggested rank. The rank is the position in the OPEN BACKLOG OF THAT WORKSPACE; passing one re-ranks that backlog, it never appends blindly.',
      'Duplicates are your call: list the workspace first and capture into an existing idea with a triage instead of creating a second card.',
      'Triggers: 捕获想法, 记录想法, 记下来, capture idea, new idea, backlog idea, 想法板.',
    ].join(' '),
    parameters: {
      type: 'object',
      properties: {
        title: { type: 'string', description: 'One clear sentence naming the idea.' },
        body: { type: 'string', description: 'The analysis as markdown (context, value, effort, first steps, risks).' },
        summary: { type: 'string', description: 'Compact abstract the card and the list show instead of the body.' },
        workspaceId: { type: 'string', description: 'Workspace this idea belongs to (omit for the generic backlog).' },
        tags: { type: 'array', items: { type: 'string' }, description: 'Tag NAMES (max 8, 32 chars each). No prompt lines.' },
        value: { type: 'number', description: 'Value score (1..3 by house convention).' },
        effort: { type: 'number', description: 'Effort score (1..3 by house convention).' },
        rationale: { type: 'string', description: 'Why this ranking, in one or two sentences.' },
        rank: { type: 'integer', description: '1-based position inside this workspace open backlog (appends when omitted).' },
      },
      required: ['title'],
    },
    output: { schema: {}, render: renderJson },
    async execute(args) {
      const raw = typeof args === 'object' && args !== null ? args as Record<string, unknown> : {}
      const title = readString(raw, 'title')
      if (title === undefined) return refused('invalid-arguments', 'title is required')
      // The id is minted by the caller-side envelope only for the ledger's own
      // create path: the action carries it so a replayed request id resolves to
      // the same card. `newRequestId()` above already guarantees freshness.
      const id = newRequestId()
      const workspaceId = readString(raw, 'workspaceId')
      const rank = readNumber(raw, 'rank')
      const value = readNumber(raw, 'value')
      const effort = readNumber(raw, 'effort')
      const rationale = readString(raw, 'rationale')
      const summary = readString(raw, 'summary')
      const tagNames = readTagNames(raw)
      const answer = submitAction(host, {
        kind: 'create',
        id,
        input: {
          title,
          body: typeof raw.body === 'string' ? raw.body : '',
          ...(summary === undefined ? {} : { summary }),
          ...(workspaceId === undefined ? {} : { workspaceId }),
          ...(rank === undefined ? {} : { rank }),
          ...(value === undefined ? {} : { value }),
          ...(effort === undefined ? {} : { effort }),
          ...(rationale === undefined ? {} : { rationale }),
          ...(tagNames === undefined ? {} : { tags: tagNames.map(name => ({ name })) }),
        },
      })
      if (typeof answer === 'object' && answer !== null && (answer as { ok?: unknown }).ok !== true) return answer
      const idea = host.idea(id)
      if (idea === undefined) return refused('not-found', 'the idea was accepted but could not be read back')
      const ideas = host.snapshot().ideas
      const groupSize = ideas.filter(entry =>
        entry.status === 'open'
        && entry.workspaceId === idea.workspaceId).length
      return json({
        ok: true,
        idea: ideaSummary(idea, ideas),
        workspaceOpenBacklog: groupSize,
        nextStep: 'Re-rank the workspace open backlog on any material change (ideas_triage on the ideas whose position actually moved); ranks stay advisory.',
      })
    },
  }
}

/**
 * The analyst write channel's missing half: `ideas_capture` is create-only,
 * so a re-analysis (or a duplicate routed onto an existing card) had no
 * sanctioned write at all and fell back to hand-built HTTP — which the
 * Desktop shell's cookie gate refuses before this plugin's fence is even
 * reached. This tool wraps the same `update` verb through the same envelope
 * gate ({@link submitAction}), so it works in every transport: it never
 * leaves the Host process.
 *
 * Two wire-patch keys are deliberately NOT offered here, each because a
 * sibling tool already owns its semantics without the foot-gun:
 *  - `rank` — the plain update stores a rank without shifting the group;
 *    moving a card inside its backlog is {@link buildTriageTool}'s job.
 *  - `relatesTo` / `blocks` — a replacement list erases unnamed edges;
 *    `ideas_relate` computes the complete list from the stored one.
 */
function buildUpdateTool(host: IdeasToolHost): IdeasToolDefinition {
  return {
    name: 'ideas_update',
    description: [
      'Update an existing idea in place: title, body, summary, tags, workspace and the plain priority opinion (value/effort/rationale). This is the write a re-analysis lands with — update the named idea, never capture a second card.',
      'Only the fields you pass change; an omitted field is untouched. A present `tags` REPLACES the whole tag list (an empty array clears it): a kept tag sent by name keeps its stored promptPrefix, and relations are NOT edited here — use ideas_relate for those, and ideas_triage to move the card inside its open backlog (rank).',
      'An empty summary or workspaceId clears that field, as over HTTP. Answers with the updated card, its three relation lines, and any rank conflicts.',
      'Triggers: 更新想法, 修改补录, update idea, edit idea, re-analyze write-back, 修改想法.',
    ].join(' '),
    parameters: {
      type: 'object',
      properties: {
        ideaId: { type: 'string', description: 'Idea id to update, as reported by ideas_list, ideas_get or ideas_capture.' },
        title: { type: 'string', description: 'New title (one sentence, at most 200 chars). A blank title is refused.' },
        body: { type: 'string', description: 'The complete replacement body as markdown (the wire patch replaces, never appends).' },
        summary: { type: 'string', description: 'Compact abstract (at most 300 chars). An empty string (or null) clears it.' },
        workspaceId: { type: 'string', description: 'Workspace to re-home the idea to. An empty string clears it (the generic group).' },
        tags: {
          type: 'array',
          items: { type: 'string' },
          description: 'The COMPLETE new tag list: names, or {name, promptPrefix} objects. A kept tag sent by name inherits its stored promptPrefix; an empty array clears every tag. Omit tags to leave the list untouched.',
        },
        value: { type: 'number', description: 'Value score (1..3 by house convention). For a ranked move use ideas_triage.' },
        effort: { type: 'number', description: 'Effort score (1..3 by house convention).' },
        rationale: { type: 'string', description: 'Why this ranking, in one or two sentences. An empty string clears it.' },
      },
      required: ['ideaId'],
    },
    output: { schema: {}, render: renderJson },
    async execute(args) {
      const raw = typeof args === 'object' && args !== null ? args as Record<string, unknown> : {}
      const ideaId = readString(raw, 'ideaId')
      if (ideaId === undefined) return refused('invalid-arguments', 'ideaId is required')
      const before = host.idea(ideaId)
      if (before === undefined) return refused('idea-not-found', `no idea with id ${ideaId}`)
      const patch: Record<string, unknown> = {}
      if (typeof raw.title === 'string') {
        if (raw.title.trim() === '') return refused('invalid-arguments', 'title cannot be blank')
        patch.title = raw.title
      }
      if (typeof raw.body === 'string') patch.body = raw.body
      if (raw.summary !== undefined) {
        if (raw.summary === null) patch.summary = null
        else if (typeof raw.summary === 'string') patch.summary = raw.summary.trim() === '' ? null : raw.summary
        else return refused('invalid-arguments', 'summary must be a string or null')
      }
      if (raw.workspaceId !== undefined) {
        if (typeof raw.workspaceId !== 'string') return refused('invalid-arguments', 'workspaceId must be a string')
        patch.workspaceId = raw.workspaceId.trim()
      }
      const tags = readUpdateTags(raw, before.tags)
      if (tags !== undefined) {
        if (tags !== null && tags.length > IDEA_TAG_LIMIT) {
          return refused('tag-limit', `a tag list holds at most ${IDEA_TAG_LIMIT} tags, this update would make ${tags.length}`)
        }
        patch.tags = tags
      }
      const value = readNumber(raw, 'value')
      const effort = readNumber(raw, 'effort')
      if (value !== undefined) patch.value = value
      if (effort !== undefined) patch.effort = effort
      if (raw.rationale !== undefined) patch.rationale = typeof raw.rationale === 'string' ? raw.rationale : ''
      if (Object.keys(patch).length === 0) return refused('nothing-to-record', 'pass at least one of title, body, summary, workspaceId, tags, value, effort or rationale')
      const answer = submitAction(host, { kind: 'update', ideaId, patch })
      if (!isOk(answer)) return answer
      const ideas = host.snapshot().ideas
      const after = host.idea(ideaId) ?? before
      return json({
        ok: true,
        idea: ideaSummary(after, ideas),
        relations: relationViewsOf(ideas, after),
        rankConflicts: rankConflictsIn(ideas, ideaId),
      })
    },
  }
}

function buildTriageTool(host: IdeasToolHost): IdeasToolDefinition {
  return {
    name: 'ideas_triage',
    description: [
      'Record a priority opinion on an OPEN idea: value, effort, rationale and/or a suggested rank, applied in one transaction.',
      'The rank is a position inside the open backlog of that idea workspace (1 = highest). Passing a rank re-ranks the whole group; omitting it keeps the current position and only records the opinion.',
      'Returns the resulting group ordering so the model sees the effect instead of guessing it.',
      'Triggers: 优先级, 排序, triage, re-rank, priority opinion, 想法排名.',
    ].join(' '),
    parameters: {
      type: 'object',
      properties: {
        ideaId: { type: 'string', description: 'Idea id to triage.' },
        value: { type: 'number', description: 'Value score (1..3 by house convention).' },
        effort: { type: 'number', description: 'Effort score (1..3 by house convention).' },
        rationale: { type: 'string', description: 'Why this ranking, in one or two sentences. An empty string clears it.' },
        rank: { type: 'integer', description: '1-based position inside this workspace open backlog.' },
      },
      required: ['ideaId'],
    },
    output: { schema: {}, render: renderJson },
    async execute(args) {
      const raw = typeof args === 'object' && args !== null ? args as Record<string, unknown> : {}
      const ideaId = readString(raw, 'ideaId')
      if (ideaId === undefined) return refused('invalid-arguments', 'ideaId is required')
      const before = host.idea(ideaId)
      if (before === undefined) return refused('idea-not-found', `no idea with id ${ideaId}`)
      const patch: Record<string, unknown> = {}
      const value = readNumber(raw, 'value')
      const effort = readNumber(raw, 'effort')
      const rank = readNumber(raw, 'rank')
      if (value !== undefined) patch.value = value
      if (effort !== undefined) patch.effort = effort
      if (raw.rationale !== undefined) patch.rationale = typeof raw.rationale === 'string' ? raw.rationale : ''
      if (rank !== undefined) patch.rank = rank
      if (Object.keys(patch).length === 0) return refused('nothing-to-record', 'pass value, effort, rationale and/or rank')
      const answer = submitAction(host, { kind: 'triage', ideaId, patch })
      if (typeof answer === 'object' && answer !== null && (answer as { ok?: unknown }).ok !== true) return answer
      const after = host.idea(ideaId)
      if (after === undefined) return refused('not-found', 'the triage was accepted but the idea could not be read back')
      const ideas = host.snapshot().ideas
      const ordering = ideas
        .filter(entry => entry.status === 'open' && entry.workspaceId === after.workspaceId)
        .sort((a, b) => (a.rank ?? Number.MAX_SAFE_INTEGER) - (b.rank ?? Number.MAX_SAFE_INTEGER))
        .slice(0, IDEAS_READ_MAX_LIMIT)
        .map((entry, index) => ({ rank: entry.rank ?? index + 1, id: entry.id, title: entry.title }))
      return json({
        ok: true,
        idea: ideaSummary(after, ideas),
        groupOrdering: ordering,
        rankConflicts: rankConflictsIn(ideas, ideaId),
      })
    },
  }
}

/**
 * Read a list of relation TARGET ids: strings only, trimmed, de-duplicated. A
 * non-string entry is dropped rather than refused, exactly like a tag name, so a
 * model that mixes numbers into the list still gets the edges it spelled right.
 *
 * @param args - the raw tool arguments.
 * @param key - the argument name to read.
 * @returns the target ids, in the order they were given.
 */
function readRelationIds(args: Record<string, unknown>, key: string): string[] {
  const value = args[key]
  if (!Array.isArray(value)) return []
  const ids: string[] = []
  for (const entry of value) {
    if (typeof entry !== 'string') continue
    const id = entry.trim()
    if (id !== '' && !ids.includes(id)) ids.push(id)
  }
  return ids
}

/**
 * Whether a relation list would change. Order is NOT a change, for the reason
 * `relationListChanged` gives on the client side: the ledger appends and
 * re-points edges, so the same set in another order is the same statement, and
 * treating it as a change would spend a revision and a log line on nothing.
 *
 * @param before - the stored list (absent = no edge of this kind).
 * @param next - the list the tool computed.
 * @returns true when the two hold the same ids.
 */
function sameRelationSet(before: readonly string[] | undefined, next: readonly string[]): boolean {
  const left = [...(before ?? [])].sort()
  const right = [...next].sort()
  return left.length === right.length && left.every((id, index) => id === right[index])
}

function buildRelateTool(host: IdeasToolHost): IdeasToolDefinition {
  return {
    name: 'ideas_relate',
    description: [
      'Declare or remove the relations between ideas — the two kinds the board has, and the only two.',
      'relatesTo: "adjacent, read the other one too" (stored symmetrically, so both cards record it). blocks: THIS card cannot land before that one — the direction is the whole point, so to say "this card waits for X", call this on X with addBlocks: [this card].',
      'There is no blockedBy argument: it is the derived inverse of the other cards\' blocks, it rides on every read, and the wire gate refuses it in a patch.',
      'The lists are edited as ADDS and REMOVES, never as replacements: an edge you do not name survives the call, and a call that changes nothing writes nothing.',
      'State a relation you can justify from the two cards\' own text; a wrong edge misleads every later reader, and an empty relation graph is a normal state.',
      'Answers with the card\'s three relation lines, every target resolved to its number and title.',
      'Triggers: relates to, related ideas, blocked by, blocks, blocking, depends on, link ideas, relation, 关联, 相关, 阻塞, 被阻塞, 依赖, 关联想法.',
    ].join(' '),
    parameters: {
      type: 'object',
      properties: {
        ideaId: { type: 'string', description: 'The card the relation is declared ON. Every other id is the TARGET.' },
        addRelatesTo: { type: 'array', items: { type: 'string' }, description: `Target idea ids to declare this one adjacent to (writes "relatesTo"; max ${IDEA_RELATION_LIMIT} edges).` },
        removeRelatesTo: { type: 'array', items: { type: 'string' }, description: 'Target idea ids to undeclare from "relatesTo".' },
        addBlocks: { type: 'array', items: { type: 'string' }, description: `Target idea ids this card CANNOT LAND BEFORE (writes "blocks" on THIS card; max ${IDEA_RELATION_LIMIT} edges).` },
        removeBlocks: { type: 'array', items: { type: 'string' }, description: 'Target idea ids this card stops waiting for.' },
      },
      required: ['ideaId'],
    },
    output: { schema: {}, render: renderJson },
    async execute(args) {
      const raw = typeof args === 'object' && args !== null ? args as Record<string, unknown> : {}
      const ideaId = readString(raw, 'ideaId')
      if (ideaId === undefined) return refused('invalid-arguments', 'ideaId is required')
      const before = host.idea(ideaId)
      if (before === undefined) return refused('idea-not-found', `no idea with id ${ideaId}`)
      const edits = {
        relatesTo: { add: readRelationIds(raw, 'addRelatesTo'), remove: readRelationIds(raw, 'removeRelatesTo') },
        blocks: { add: readRelationIds(raw, 'addBlocks'), remove: readRelationIds(raw, 'removeBlocks') },
      }
      const touched = (['relatesTo', 'blocks'] as const).filter(key =>
        edits[key].add.length > 0 || edits[key].remove.length > 0)
      if (touched.length === 0) {
        return refused('nothing-to-record', 'pass addRelatesTo / removeRelatesTo and/or addBlocks / removeBlocks')
      }

      // The wire patch REPLACES a stored list, which is the one way this edit can
      // silently destroy an edge nobody mentioned. So the complete list is
      // computed here from the record read above: remove first, then append.
      const patch: Record<string, unknown> = {}
      for (const key of touched) {
        const { add, remove } = edits[key]
        const kept = [...new Set([...(before[key] ?? []).filter(id => !remove.includes(id)), ...add])]
        // A list past the ledger's cap would be TRUNCATED on write, and the edge
        // that fell off would be invisible. Refuse with the number instead.
        if (kept.length > IDEA_RELATION_LIMIT) {
          return refused('relation-limit', `a relation list holds at most ${IDEA_RELATION_LIMIT} ids, this edit would make ${kept.length}`)
        }
        if (sameRelationSet(before[key], kept)) continue
        // An empty list CLEARS the stored one — that is the wire contract, and
        // it is why removing the last edge has to send `[]` rather than omit.
        patch[key] = normalizeRelationIds(kept) ?? []
      }
      if (Object.keys(patch).length === 0) {
        // Already stated: answering `changed:false` keeps the model from
        // reporting an edit that never happened.
        const ideas = host.snapshot().ideas
        return json({
          ok: true,
          changed: false,
          idea: ideaSummary(before, ideas),
          relations: relationViewsOf(ideas, before),
          message: 'the named relation is already the stored one; nothing was written',
        })
      }
      const answer = submitAction(host, { kind: 'update', ideaId, patch })
      if (!isOk(answer)) return answer
      const ideas = host.snapshot().ideas
      const after = host.idea(ideaId) ?? before
      return json({
        ok: true,
        changed: true,
        idea: ideaSummary(after, ideas),
        relations: relationViewsOf(ideas, after),
        rankConflicts: rankConflictsIn(ideas, ideaId),
      })
    },
  }
}

/**
 * Duplicate reconciliation over the tool channel: the analyst skill has
 * always carried the `merge` verb over HTTP, but a session with no HTTP
 * route to the ledger (Desktop) could not perform it at all. Same envelope
 * gate as every other write ({@link submitAction}); the ledger keeps the
 * same-workspace refusal and the one-commit reconciliation.
 */
function buildMergeTool(host: IdeasToolHost): IdeasToolDefinition {
  return {
    name: 'ideas_merge',
    description: [
      'Merge a duplicate idea into the one that survives: the sourceId idea folds into the targetId idea and is archived, in one commit.',
      'sourceId is THE DUPLICATE that folds in; targetId is THE SURVIVOR. The direction is the whole point — to say "this card duplicates that one", the card is the sourceId. Both ids must sit in the same workspace or the Host refuses the merge.',
      'The survivor keeps its own title, body and summary; the loser contributes its tags (unioned on), its follow-up lineage and, with mode takeSourceRank, its position. mode defaults to keepTargetRank.',
      'Answers with the survivor and the archived source, plus any rank conflicts on the survivor.',
      'Triggers: 合并想法, 重复想法, merge ideas, duplicate idea, 去重.',
    ].join(' '),
    parameters: {
      type: 'object',
      properties: {
        sourceId: { type: 'string', description: 'The DUPLICATE idea id: it folds into the survivor and is archived.' },
        targetId: { type: 'string', description: 'The SURVIVOR idea id: it stays open with its own content.' },
        mode: { type: 'string', enum: [...IDEAS_MERGE_MODES], description: 'keepTargetRank (default): the survivor stays where it is. takeSourceRank: the survivor takes the duplicate\'s position.' },
      },
      required: ['sourceId', 'targetId'],
    },
    output: { schema: {}, render: renderJson },
    async execute(args) {
      const raw = typeof args === 'object' && args !== null ? args as Record<string, unknown> : {}
      const sourceId = readString(raw, 'sourceId')
      const targetId = readString(raw, 'targetId')
      if (sourceId === undefined) return refused('invalid-arguments', 'sourceId is required')
      if (targetId === undefined) return refused('invalid-arguments', 'targetId is required')
      if (sourceId === targetId) return refused('invalid-arguments', 'sourceId and targetId must be two different ideas')
      if (host.idea(sourceId) === undefined) return refused('idea-not-found', `no idea with id ${sourceId}`)
      if (host.idea(targetId) === undefined) return refused('idea-not-found', `no idea with id ${targetId}`)
      const modeRaw = readString(raw, 'mode')
      const mode: IdeaMergeMode = modeRaw === undefined ? 'keepTargetRank' : modeRaw as IdeaMergeMode
      if (!(IDEAS_MERGE_MODES as readonly string[]).includes(mode)) {
        return refused('invalid-arguments', `mode must be one of ${IDEAS_MERGE_MODES.join(', ')}`)
      }
      const answer = submitAction(host, { kind: 'merge', sourceId, targetId, mode })
      if (!isOk(answer)) return answer
      const ideas = host.snapshot().ideas
      const survivor = ideas.find(entry => entry.id === targetId)
      const source = ideas.find(entry => entry.id === sourceId)
      if (survivor === undefined) return refused('not-found', 'the merge was accepted but the survivor could not be read back')
      return json({
        ok: true,
        idea: ideaSummary(survivor, ideas),
        ...(source === undefined ? {} : { source: ideaSummary(source, ideas) }),
        relations: relationViewsOf(ideas, survivor),
        rankConflicts: rankConflictsIn(ideas, targetId),
      })
    },
  }
}

function buildLaunchTool(host: IdeasToolHost): IdeasToolDefinition {
  return {
    name: 'ideas_launch',
    description: [
      'Start an execution of an idea: the Host resolves the backend — the mirrored TaskBoard card when the task-board plugin is present, otherwise a fresh session — and the run keeps going after this call returns.',
      'A finished run moves the idea to the review gate automatically; nothing polls from the tool side.',
      'A declared dependency is REPORTED, never enforced: the answer names the open ideas this one waits for, and marks the ones the ranking schedules below it. A run is never refused for that — tell the human instead.',
      'A domain refusal (disabled mirror, board absent, unknown model) comes back as ok:false with its own reason.',
      'Triggers: 启动执行, 运行想法, launch idea, run this idea, 实现这个想法.',
    ].join(' '),
    parameters: {
      type: 'object',
      properties: {
        ideaId: { type: 'string', description: 'Idea id to run.' },
        model: { type: 'string', description: 'Model target as "provider/model" for THIS run. Omit it and the run takes the workspace\'s default launch model, then the session default — the same order the board itself uses.' },
      },
      required: ['ideaId'],
    },
    output: { schema: {}, render: renderJson },
    async execute(args) {
      const raw = typeof args === 'object' && args !== null ? args as Record<string, unknown> : {}
      const ideaId = readString(raw, 'ideaId')
      if (ideaId === undefined) return refused('invalid-arguments', 'ideaId is required')
      // The launch body goes through the launch route's own parser, so an
      // unknown key or an over-long model is refused exactly as over HTTP.
      const body = parseLaunchBody({ ideaId, model: readString(raw, 'model'), requestId: newRequestId() })
      if (body === undefined) return refused('invalid-arguments', 'ideaId is required and model must be a string')
      try {
        const result = await host.launchIdea(body.ideaId, body.model, body.requestId)
        return json({
          ok: true,
          ...(result as Record<string, unknown>),
          // Read AFTER the run started, from the same committed state the launch
          // acted on: the dependency is context for the human, not a gate.
          blockedBy: openBlockersIn(host.snapshot().ideas, body.ideaId),
          rankConflicts: rankConflictsIn(host.snapshot().ideas, body.ideaId),
        })
      } catch (error) {
        return refused('refused', messageOf(error))
      }
    },
  }
}

/** The three review-gate verdicts, in the vocabulary the board itself uses. */
const REVIEW_VERDICTS = ['approve', 'followUp', 'decline'] as const

function buildReviewTool(host: IdeasToolHost): IdeasToolDefinition {
  return {
    name: 'ideas_review',
    description: [
      'Decide the review gate of an idea that finished its work.',
      'approve delivers it (archived and stamped). followUp archives it and creates a linked OPEN child whose body carries the parent summary plus your justification. decline refuses it outright and records the decision.',
      'Record the commits, the verification and anything the next reader needs in the child body or the decision text — the board stores them verbatim.',
      'Triggers: 验收, 通过, 拒绝, 需要跟进, review, approve, follow-up, decline, 想法验收.',
    ].join(' '),
    parameters: {
      type: 'object',
      properties: {
        ideaId: { type: 'string', description: 'The under-review idea id.' },
        verdict: { type: 'string', enum: [...REVIEW_VERDICTS], description: 'approve, followUp or decline.' },
        decision: { type: 'string', description: 'Decision note (decline reads it as the reason).' },
        childTitle: { type: 'string', description: 'Title of the follow-up idea (followUp only).' },
        childBody: { type: 'string', description: 'Body of the follow-up idea (followUp only): parent summary + justification.' },
      },
      required: ['ideaId', 'verdict'],
    },
    output: { schema: {}, render: renderJson },
    async execute(args) {
      const raw = typeof args === 'object' && args !== null ? args as Record<string, unknown> : {}
      const ideaId = readString(raw, 'ideaId')
      if (ideaId === undefined) return refused('invalid-arguments', 'ideaId is required')
      const verdict = readString(raw, 'verdict')
      if (verdict === undefined || !(REVIEW_VERDICTS as readonly string[]).includes(verdict)) {
        return refused('invalid-arguments', `verdict must be one of ${REVIEW_VERDICTS.join(', ')}`)
      }
      const before = host.idea(ideaId)
      if (before === undefined) return refused('idea-not-found', `no idea with id ${ideaId}`)
      const decision = readString(raw, 'decision')
      // Each branch re-reads the snapshot AFTER its write, so the projected row
      // and the relations derived from it belong to the same committed state.
      const committed = (fallback: IdeaRecord): { idea: Record<string, unknown>; all: IdeaRecord[] } => {
        const all = host.snapshot().ideas
        return { idea: ideaSummary(all.find(entry => entry.id === ideaId) ?? fallback, all), all }
      }
      if (verdict === 'approve') {
        const answer = submitAction(host, { kind: 'deliver', ideaId })
        if (!isOk(answer)) return answer
        return json({ ok: true, verdict, idea: committed(before).idea })
      }
      if (verdict === 'decline') {
        const answer = submitAction(host, { kind: 'decline', ideaId, ...(decision === undefined ? {} : { decision }) })
        if (!isOk(answer)) return answer
        return json({ ok: true, verdict, idea: committed(before).idea })
      }
      const childTitle = readString(raw, 'childTitle')
      if (childTitle === undefined) return refused('invalid-arguments', 'a follow-up needs a childTitle')
      const childBody = typeof raw.childBody === 'string' ? raw.childBody : ''
      const answer = submitAction(host, {
        kind: 'followUp',
        ideaId,
        input: { title: childTitle, body: childBody },
      })
      if (!isOk(answer)) return answer
      const after = committed(before)
      const child = after.all.find(entry => entry.followUpOfId === ideaId)
      return json({
        ok: true,
        verdict,
        idea: after.idea,
        ...(child === undefined ? {} : { followUp: ideaSummary(child, after.all) }),
      })
    },
  }
}

/** Whether a submission answered `{ok:true}`. */
function isOk(answer: Json): boolean {
  return typeof answer === 'object' && answer !== null && !Array.isArray(answer) && (answer as { ok?: unknown }).ok === true
}

/**
 * Build the nine ideas tools for one Host service.
 * @param host - the Host service face (satisfied by `IdeasHostService`).
 * @returns the tool definitions, in {@link IDEAS_TOOL_NAMES} order.
 */
export function buildIdeasTools(host: IdeasToolHost): IdeasToolDefinition[] {
  return [
    buildListTool(host),
    buildGetTool(host),
    buildCaptureTool(host),
    buildUpdateTool(host),
    buildTriageTool(host),
    buildRelateTool(host),
    buildMergeTool(host),
    buildLaunchTool(host),
    buildReviewTool(host),
  ]
}

/* --- registration --------------------------------------------------------- */

/** The registry face the agent tools register into. */
export interface IdeasToolRegistry {
  register(definition: IdeasToolDefinition): () => void
}

/**
 * Resolve the optional agent-tool registry. The board deliberately does not
 * INJECT it: a deployment whose runtime serves no tools service must still
 * mount the whole board and lose only the agent-tool surface — the same
 * tolerance the optional session gateway gets.
 * @param ctx - the plugin context.
 * @returns the registry, or undefined when this deployment serves none.
 */
export function resolveToolRegistry(ctx: Context): IdeasToolRegistry | undefined {
  try {
    const tools = ctx.get('tools') as IdeasToolRegistry | undefined
    return tools !== undefined && typeof tools.register === 'function' ? tools : undefined
  } catch {
    return undefined
  }
}

/**
 * Register the nine `ideas_*` tools, and only when the board is enabled.
 *
 * Registration is idempotent per registry and disposed with the fiber that owns
 * it: a `tools` service that activates (or is replaced) after this row is
 * followed through scoped injection where the runtime serves one, and a
 * capture-only context registers through the direct resolution. A missing
 * registry is a downgrade to "no agent tools", never a boot failure — the board
 * and its routes keep working exactly as before.
 *
 * @param ctx - the plugin context.
 * @param host - the Host service face the tools drive.
 * @param isEnabled - live master switch; a disabled board answers no tool call.
 */
export function installIdeasAgentTools(ctx: Context, host: IdeasToolHost, isEnabled: () => boolean): void {
  let disposeTools: (() => void) | undefined
  const setToolsEnabled = (active: boolean): void => {
    if (!active) {
      disposeTools?.()
      disposeTools = undefined
      return
    }
    if (disposeTools !== undefined) return
    const registry = resolveToolRegistry(ctx)
    if (registry === undefined) return
    let tools: IdeasToolDefinition[]
    try {
      tools = buildIdeasTools(host)
    } catch (error) {
      console.error(`[dsh-plugin-ideas-manager] agent tools could not be built: ${messageOf(error)}`)
      return
    }
    const disposers: Array<() => void> = []
    for (const tool of tools) {
      try {
        disposers.push(registry.register(tool))
      } catch (error) {
        console.error(`[dsh-plugin-ideas-manager] agent tool ${tool.name} could not be registered: ${messageOf(error)}`)
      }
    }
    disposeTools = () => {
      for (const dispose of disposers.splice(0)) dispose()
    }
  }

  setToolsEnabled(isEnabled())
  const scopedInject = (ctx as { inject?: (names: readonly string[], callback: (scoped: Context) => unknown) => unknown }).inject
  if (typeof scopedInject === 'function') {
    scopedInject.call(ctx, ['tools'], () => {
      setToolsEnabled(isEnabled())
      // Cordis unloads and re-runs this callback when the injected service's
      // provider fiber changes, and the old registry dies with its provider.
      // Releasing the guard here is what lets the callback register into the
      // NEW registry instead of short-circuiting on the stale disposer.
      return () => {
        disposeTools?.()
        disposeTools = undefined
      }
    })
  } else if (typeof ctx.inject === 'function') {
    ctx.inject(['tools'], () => {
      setToolsEnabled(isEnabled())
      return () => {
        disposeTools?.()
        disposeTools = undefined
      }
    })
  }
}