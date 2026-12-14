/**
 * The agent bridge: a loopback HTTP channel for idea agents that run on a
 * DIFFERENT harness than DSH.
 *
 * Why it exists, in one paragraph. A board can be served two ways, and an
 * outside agent may assume neither: by `dsh web` on a configurable loopback
 * port (its historical default proves nothing about any given deployment),
 * or by the Desktop shell, whose embedded Host listens on a dynamic
 * loopback port behind the shell's auth gate — a cookie deliberately never
 * handed to a page or an agent process. A DSH session writes through the
 * in-process `ideas_*` tools and meets neither problem — but an agent on
 * another harness has no such tools, never knows the port without
 * discovery, and behind the Desktop gate its direct HTTP to the board Host
 * answers 401 before this plugin's fence is even reached. Handing that
 * agent the shell cookie would widen a
 * shell-only credential into every subprocess it spawns, so this plugin
 * does not do that. Instead the bridge is the plugin's OWN listener: a
 * separate loopback port, owned by this plugin process, authenticated by a
 * per-host token file, serving the same bounded reads and the same frozen
 * action envelope through the same in-process Host service. One writer,
 * one ledger, one wire gate — a second transport, not a second authority.
 *
 * Security shape, stated plainly:
 *  - binds 127.0.0.1 only, on an ephemeral port (no fixed port to guess or
 *    squat; the port is published in a discovery file, below);
 *  - every state/action/idea/launch call requires the per-host token
 *    (`Authorization: Bearer <token>` or `X-Ideas-Bridge-Token`), compared
 *    in constant time. The token lives in `<ledger dir>/agent-bridge-token`
 *    (created 0600 where the filesystem honours it) and is NEVER written to
 *    the discovery file, logged, or returned by an endpoint;
 *  - the trust boundary is therefore "a process running as this user on
 *    this machine can read one file in the user's own DSH home" — the same
 *    boundary the web transport's same-origin markers already assume. A
 *    caller who should lose access loses it by deleting the token file and
 *    restarting the Host (a fresh token is minted); there is no other
 *    rotation story, and none is pretended;
 *  - writes always carry an initiator (the caller's, or
 *    `agent-bridge:external`), so a bridge write can never pose as a human
 *    write in the activity log;
 *  - the board's own routes, fence and Desktop shell path are untouched.
 *    This listener is additive: stop the plugin and it is gone, discovery
 *    file included.
 *
 * Discovery: on listen the bridge atomically writes
 * `<ledger dir>/agent-bridge.json` ({format, version, port, url, pid,
 * startedAt} — no token). `scripts/find-ideas-host.mjs` reads it first, so
 * an outside agent's one command finds both the port and the token path.
 * On close the file is removed — but only the one this instance wrote
 * (matched on port), so a restart race cannot delete a successor's file.
 *
 * Best-effort by design, like the skill install: a bridge that cannot
 * start (unwritable home, listen refused) logs once and returns undefined;
 * the board, routes and tools are unaffected.
 *
 * @module dsh-plugin-ideas-manager/agent-bridge
 */

import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http'
import { randomBytes, timingSafeEqual } from 'node:crypto'
import { chmodSync, existsSync, mkdirSync, readFileSync, renameSync, unlinkSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { dshHome } from './dsh-home.ts'
import { decodeRequestBody, writeJson } from './http.ts'
import {
  buildIdeasReadSnapshot,
  parseActionEnvelope,
  parseIdeasReadQuery,
  parseIdeasStatsQuery,
  parseLaunchBody,
  toListSnapshot,
  IDEAS_LAUNCH_MODEL_MAX_LENGTH,
  IDEAS_API_PREFIX,
  type IdeasSnapshot,
  type IdeasStatsOptions,
} from './protocol.ts'
import { TaskBoardMirrorDisabledError } from './host-service.ts'
import { TaskBoardUnavailableError } from './taskboard-bridge.ts'
import type { IdeaRecord } from './core/ideas.ts'

/** Discovery file name (beside the ledger; carries NO token). */
export const AGENT_BRIDGE_INFO_FILE = 'agent-bridge.json'
/** Token file name (beside the ledger; the only copy of the secret). */
export const AGENT_BRIDGE_TOKEN_FILE = 'agent-bridge-token'
/** Wire prefix of every bridge route (sibling of the board's own prefix). */
export const AGENT_BRIDGE_PREFIX = '/api/ideas-bridge'

const ACTION_LIMIT = 64 * 1024
const IMPORT_LIMIT = 2 * 1024 * 1024
/** Initiator stamped when an outside caller sends none. */
export const AGENT_BRIDGE_DEFAULT_INITIATOR = 'agent-bridge:external'

/**
 * The narrow Host face the bridge drives. `IdeasHostService` satisfies it
 * structurally, so tests and the plugin mount the same surface.
 */
export interface AgentBridgeHost {
  snapshot(): IdeasSnapshot
  idea(id: string): IdeaRecord | undefined
  apply(requestId: string, action: unknown, initiator?: string): unknown
  launchIdea(ideaId: string, model?: string, requestId?: string, reasoningEffort?: string): Promise<unknown>
  ideasStats(options?: IdeasStatsOptions): unknown
  isActive(): boolean
}

/** A running bridge: where it listens, where its files live, how to stop it. */
export interface AgentBridgeHandle {
  readonly port: number
  readonly url: string
  readonly dir: string
  readonly tokenPath: string
  readonly infoPath: string
  close(): Promise<void>
}

/** Constant-time token comparison (length-equal guard first, as the API requires). */
export function bridgeTokenMatches(provided: string | undefined, expected: string): boolean {
  if (provided === undefined || provided === '') return false
  const left = Buffer.from(provided)
  const right = Buffer.from(expected)
  return left.length === right.length && timingSafeEqual(left, right)
}

/** The caller's token: `Authorization: Bearer …` first, the dedicated header second. */
function presentedToken(req: IncomingMessage): string | undefined {
  const authorization = req.headers.authorization
  if (typeof authorization === 'string' && authorization.toLowerCase().startsWith('bearer ')) {
    return authorization.slice('bearer '.length).trim()
  }
  const dedicated = req.headers['x-ideas-bridge-token']
  return typeof dedicated === 'string' && dedicated.trim() !== '' ? dedicated.trim() : undefined
}

/**
 * Read (or mint) the per-host bridge token. A present file whose content is
 * not exactly one 64-hex secret is treated as damaged and replaced: a
 * half-written token must fail closed at the next start, not authenticate
 * with a value nobody chose.
 */
function bridgeTokenAt(dir: string): string {
  const tokenPath = join(dir, AGENT_BRIDGE_TOKEN_FILE)
  if (existsSync(tokenPath)) {
    const existing = readFileSync(tokenPath, 'utf8').trim()
    if (/^[a-f0-9]{64}$/.test(existing)) return existing
  }
  const token = randomBytes(32).toString('hex')
  writeFileSync(tokenPath, `${token}\n`, { encoding: 'utf8', mode: 0o600 })
  try { chmodSync(tokenPath, 0o600) } catch { /* best effort on filesystems without modes */ }
  return token
}

/** Write the discovery file atomically (tmp + rename, the ledger's own discipline). */
function writeBridgeInfo(dir: string, info: Record<string, unknown>): string {
  const infoPath = join(dir, AGENT_BRIDGE_INFO_FILE)
  const tmpPath = `${infoPath}.tmp-${process.pid}`
  writeFileSync(tmpPath, `${JSON.stringify(info, null, 2)}\n`, 'utf8')
  renameSync(tmpPath, infoPath)
  return infoPath
}

/** Remove the discovery file only when it still names THIS bridge's port. */
function removeBridgeInfo(infoPath: string, port: number): void {
  try {
    const current = JSON.parse(readFileSync(infoPath, 'utf8')) as { port?: unknown }
    if (current.port === port) unlinkSync(infoPath)
  } catch { /* already gone or unreadable: nothing to clean */ }
}

/** Read a request body under a hard byte cap (the route discipline's own reader). */
async function readBridgeBody(req: IncomingMessage, limit: number): Promise<{ value: unknown; byteLength: number }> {
  const chunks: Buffer[] = []
  let size = 0
  for await (const chunk of req) {
    const buffer = chunk as Buffer
    size += buffer.length
    if (size > limit) throw new Error('body-too-large')
    chunks.push(buffer)
  }
  return { value: JSON.parse(decodeRequestBody(Buffer.concat(chunks))), byteLength: size }
}

function deny(res: ServerResponse, status: number, error: string, message?: string): void {
  writeJson(res, status, { ok: false, error, ...(message === undefined ? {} : { message }) }, { 'cache-control': 'no-store' })
}

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}

/**
 * Start the bridge for one Host service. Resolves undefined (with one log
 * line) when the bridge cannot start — a missing bridge degrades the board
 * to its previous transports, it never breaks the mount.
 *
 * @param host - the Host service face (satisfied by `IdeasHostService`).
 * @param options - `dir` override (the ledger directory; tests pass a temp
 *   home), `log` seam for the one diagnostic line.
 */
export async function startAgentBridge(
  host: AgentBridgeHost,
  options: { dir?: string; log?: (line: string) => void } = {},
): Promise<AgentBridgeHandle | undefined> {
  const log = options.log ?? ((line: string): void => { console.warn(`[dsh-plugin-ideas-manager] ${line}`) })
  let server: Server
  let token: string
  let dir: string
  try {
    dir = options.dir ?? join(dshHome(), 'ideas')
    mkdirSync(dir, { recursive: true })
    token = bridgeTokenAt(dir)
    server = createServer((req, res) => { void handleBridgeRequest(host, token, req, res) })
  } catch (error) {
    log(`agent bridge could not start (${messageOf(error)}); the board keeps its existing transports`)
    return undefined
  }

  try {
    await new Promise<void>((resolve, reject) => {
      server.once('error', reject)
      server.listen(0, '127.0.0.1', () => resolve())
    })
  } catch (error) {
    log(`agent bridge could not listen (${messageOf(error)}); the board keeps its existing transports`)
    return undefined
  }

  const address = server.address()
  const port = typeof address === 'object' && address !== null ? address.port : 0
  const url = `http://127.0.0.1:${port}`
  let infoPath: string
  try {
    infoPath = writeBridgeInfo(dir, {
      format: 'dsh-ideas-agent-bridge',
      version: 1,
      port,
      url,
      pid: process.pid,
      startedAt: new Date().toISOString(),
    })
  } catch (error) {
    // Listening but undiscoverable would strand outside agents on a port
    // nobody can find; a bridge nobody can find is worse than none.
    log(`agent bridge could not publish its discovery file (${messageOf(error)}); closing it`)
    server.close()
    return undefined
  }

  let closed = false
  return {
    port,
    url,
    dir,
    tokenPath: join(dir, AGENT_BRIDGE_TOKEN_FILE),
    infoPath,
    async close(): Promise<void> {
      if (closed) return
      closed = true
      removeBridgeInfo(infoPath, port)
      await new Promise<void>((resolve) => {
        server.close(() => resolve())
        server.closeAllConnections()
      })
    },
  }
}

/** One bridge request: health is tokenless, everything else is token-gated. */
async function handleBridgeRequest(host: AgentBridgeHost, token: string, req: IncomingMessage, res: ServerResponse): Promise<void> {
  try {
    const url = new URL(req.url ?? '/', 'http://127.0.0.1')
    const path = url.pathname
    if (path === `${AGENT_BRIDGE_PREFIX}/health`) {
      if (req.method !== 'GET') return deny(res, 405, 'method-not-allowed')
      return writeJson(res, 200, { ok: true, bridge: 'ideas-agent-bridge', boardPrefix: IDEAS_API_PREFIX }, { 'cache-control': 'no-store' })
    }
    if (!path.startsWith(`${AGENT_BRIDGE_PREFIX}/`)) return deny(res, 404, 'not-found')
    if (!bridgeTokenMatches(presentedToken(req), token)) return deny(res, 401, 'unauthorized')
    if (!host.isActive()) return deny(res, 409, 'ideas plugin is disabled')

    if (path === `${AGENT_BRIDGE_PREFIX}/state`) return handleBridgeState(host, req, res, url)
    if (path === `${AGENT_BRIDGE_PREFIX}/idea`) return handleBridgeIdea(host, req, res, url)
    if (path === `${AGENT_BRIDGE_PREFIX}/action`) return await handleBridgeAction(host, req, res)
    if (path === `${AGENT_BRIDGE_PREFIX}/launch`) return await handleBridgeLaunch(host, req, res)
    return deny(res, 404, 'not-found')
  } catch (error) {
    if (!res.headersSent) deny(res, 500, 'internal', messageOf(error))
  }
}

/** GET state: the board route's own read contract, spelled on the bridge prefix. */
function handleBridgeState(host: AgentBridgeHost, req: IncomingMessage, res: ServerResponse, url: URL): void {
  if (req.method !== 'GET') return deny(res, 405, 'method-not-allowed')
  const params = url.searchParams
  const view = params.get('view')
  if (view === 'stats') {
    const query = parseIdeasStatsQuery(params)
    if (query === undefined) return deny(res, 400, 'invalid-query')
    return writeJson(res, 200, host.ideasStats({ workspaceId: query.workspaceId, tag: query.tag, range: query.range }), { 'cache-control': 'no-store' })
  }
  if (view === 'summary' || view === 'detail') {
    const query = parseIdeasReadQuery(params)
    if (query === undefined) return deny(res, 400, 'invalid-query')
    return writeJson(res, 200, buildIdeasReadSnapshot(host.snapshot(), query), { 'cache-control': 'no-store' })
  }
  if (view !== null && view !== 'list') return deny(res, 400, 'invalid-query')
  const snapshot = host.snapshot()
  return writeJson(res, 200, view === 'list' ? toListSnapshot(snapshot) : snapshot, { 'cache-control': 'no-store' })
}

/** GET idea: one complete record, the board route's own deferred-body read. */
function handleBridgeIdea(host: AgentBridgeHost, req: IncomingMessage, res: ServerResponse, url: URL): void {
  if (req.method !== 'GET') return deny(res, 405, 'method-not-allowed')
  const id = url.searchParams.get('id')
  if (id === null || id === '') return deny(res, 400, 'id-required')
  const record = host.idea(id)
  if (record === undefined) return deny(res, 404, 'not-found')
  return writeJson(res, 200, record, { 'cache-control': 'no-store' })
}

/**
 * POST action: the SAME frozen envelope as the board route (same parser,
 * same caps, same dedupe), with one provenance rule of its own — a bridge
 * write always carries an initiator, so it can never read as a human
 * write in the activity log.
 */
async function handleBridgeAction(host: AgentBridgeHost, req: IncomingMessage, res: ServerResponse): Promise<void> {
  if (req.method !== 'POST') return deny(res, 405, 'method-not-allowed')
  if (!(req.headers['content-type'] ?? '').toLowerCase().startsWith('application/json')) return deny(res, 415, 'json-required')
  try {
    const body = await readBridgeBody(req, IMPORT_LIMIT)
    const parsed = parseActionEnvelope(body.value)
    if (parsed === undefined) return deny(res, 400, 'invalid-action')
    if (parsed.action.kind !== 'import' && body.byteLength > ACTION_LIMIT) return deny(res, 413, 'body-too-large')
    const result = host.apply(parsed.requestId, parsed.action, parsed.initiator ?? AGENT_BRIDGE_DEFAULT_INITIATOR) as { export?: unknown; state?: unknown }
    return writeJson(res, 200, result.export === undefined ? result.state : { ok: true, export: result.export }, { 'cache-control': 'no-store' })
  } catch (error) {
    const message = messageOf(error)
    return deny(res, message === 'body-too-large' ? 413 : 400, message === 'body-too-large' ? 'body-too-large' : 'invalid-action', message)
  }
}

/** POST launch: the board route's launch contract on the bridge prefix. */
async function handleBridgeLaunch(host: AgentBridgeHost, req: IncomingMessage, res: ServerResponse): Promise<void> {
  if (req.method !== 'POST') return deny(res, 405, 'method-not-allowed')
  if (!(req.headers['content-type'] ?? '').toLowerCase().startsWith('application/json')) return deny(res, 415, 'json-required')
  try {
    const body = await readBridgeBody(req, ACTION_LIMIT)
    const parsed = parseLaunchBody(body.value)
    if (parsed === undefined) return deny(res, 400, 'invalid-launch')
    if (parsed.model !== undefined && parsed.model.length > IDEAS_LAUNCH_MODEL_MAX_LENGTH) return deny(res, 400, 'model-too-long')
    const result = await host.launchIdea(parsed.ideaId, parsed.model, parsed.requestId, parsed.reasoningEffort)
    return writeJson(res, 200, result, { 'cache-control': 'no-store' })
  } catch (error) {
    if (error instanceof TaskBoardMirrorDisabledError) return deny(res, 409, 'taskboard-mirror-disabled')
    if (error instanceof TaskBoardUnavailableError) return deny(res, 503, 'taskboard-unavailable')
    const message = messageOf(error)
    if (message === 'idea not found') return deny(res, 404, 'not-found')
    return deny(res, message === 'ideas plugin is disabled' ? 409 : 400, message)
  }
}
