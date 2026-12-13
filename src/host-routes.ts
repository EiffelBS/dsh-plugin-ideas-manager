/**
 * Ideas host routes: GET /api/ideas/state, POST /api/ideas/action,
 * POST /api/ideas/launch, and the SSE /api/ideas/events stream,
 * all behind the loopback + browser same-origin fence. Follows the
 * dsh-task-board route discipline (same error ids, same body limits, same
 * guard semantics) without importing any of its code.
 */

import type { IncomingMessage, ServerResponse } from 'node:http'
import type { WebRoute } from '@deepseek-ai/dsh-host-webserver'
import { TaskBoardMirrorDisabledError, type IdeasHostService } from './host-service.ts'
import { TaskBoardUnavailableError } from './taskboard-bridge.ts'
import { decodeRequestBody, writeJson } from './http.ts'
import { isLoopbackRequest } from './loopback.ts'
import {
  buildIdeasReadSnapshot,
  parseActionEnvelope,
  parseIdeasReadQuery,
  parseIdeasStatsQuery,
  parseLaunchBody,
  parseRestoreRequest,
  parseSettingsBody,
  toListSnapshot,
  IDEAS_API_PREFIX,
  IDEAS_LAUNCH_MODEL_MAX_LENGTH,
  IDEAS_RESTORE_LIMIT,
  IDEAS_RESTORE_CONFLICT,
  IDEAS_SETTINGS_DEFAULTS,
  type IdeasSettingsPatch,
  type IdeasSettingsView,
  type IdeasSnapshotReason,
} from './protocol.ts'
import {
  parseIdeasSyncExportRequest,
  parseIdeasSyncImportRequest,
  parseIdeasSyncPlanRequest,
  parseIdeasSyncWorkspaceRequest,
  type IdeasSyncErrorCode,
} from './sync.ts'

const ACTION_LIMIT = 64 * 1024
const IMPORT_LIMIT = 2 * 1024 * 1024
const HEARTBEAT_MS = 15_000
/** Cap of the snapshot-download route (a local file, read once per download). */
const SNAPSHOT_CONTENT_LIMIT = 64 * 1024 * 1024
/** Sync packages carry full bodies and share the restore route's document budget. */
const SYNC_PACKAGE_LIMIT = IDEAS_RESTORE_LIMIT
/** State refusals: retrying unchanged fails until the human changes the mapping or content. */
const SYNC_CONFLICT_CODES = new Set<IdeasSyncErrorCode>([
  'sync-workspace-unconfirmed',
  'sync-key-conflict',
  'sync-workspace-conflict',
  'sync-preview-stale',
  'sync-idea-conflict',
  'sync-reference-missing',
  'sync-relation-invalid',
  'sync-resolution-invalid',
  'sync-snapshot-failed',
  'sync-apply-failed',
])

/**
 * Harness browser-auth cookie names, by Host generation:
 *
 *  - `dsh-auth-<authority>` (Host <= 0.2.x): the authority-bound signed cookie
 *    the Host mints in exchange for its launch token (dsh-client-connection).
 *    dsh-web's remote channel redeems that token before re-issuing paired
 *    traffic to 127.0.0.1, and the Desktop shell attached the same cookie to
 *    every request it forwarded for the dsh-app://app/ page.
 *  - `dsh-desktop-session` (Host >= 0.3.0): the Electron main process generates
 *    a per-HOST secret, hands it to its owned Host out of band, and attaches
 *    `dsh-desktop-session=<secret>` to every forwarded request (the shell also
 *    deletes any legacy `dsh-auth-*` cookies from its store).
 *
 * Both name the same fact — a credential only a local application holds — so
 * they are accepted together and either generation keeps working.
 */
const BROWSER_AUTH_COOKIE_PREFIX = 'dsh-auth-'
const DESKTOP_SESSION_COOKIE_NAME = 'dsh-desktop-session'

/**
 * Whether a Cookie header carries the Host's browser-auth credential. Only an
 * application on this machine can hold it: the desktop shell never lets it
 * reach the page's cookie jar, and SameSite=Strict keeps a cross-site page
 * from attaching it.
 * @param header - the raw Cookie header value.
 */
function carriesBrowserAuthCookie(header: string | undefined): boolean {
  if (header === undefined) return false
  return header.split(';').some(segment => {
    const name = segment.split('=', 1)[0]?.trim() ?? ''
    return name === DESKTOP_SESSION_COOKIE_NAME || name.startsWith(BROWSER_AUTH_COOKIE_PREFIX)
  })
}

/**
 * Browser-signal tripwire, NOT an authority check: a bare curl sends neither
 * header and is refused, but a curl with a forged Origin passes this too.
 * The real boundary is the loopback socket + Host + origin-equality checks in
 * isTrustedIdeasRequest below; do not rely on this marker alone.
 *
 * A first-party client that presents NEITHER header must still pass. The DSH
 * Desktop shell serves the Web GUI from dsh-app://app/ and forwards that
 * page's Host requests itself, deleting origin and sec-fetch-site on the
 * way (dsh-desktop-host's forwardWebRequest), so the board's own fetch
 * arrives marker-less and every route behind this guard answered 403 - which
 * the board renders as its hostError message. The shell does attach the
 * Host's browser-auth cookie, redeemed from the Host's launch URL at startup
 * and deliberately withheld from the page. That credential, not a header the
 * shell strips, is the browser signal of an application on this machine; a
 * marker-less, credential-less request stays refused.
 */
function browserSameOriginMarker(req: IncomingMessage): boolean {
  const site = req.headers['sec-fetch-site']
  if (site === 'same-origin') return true
  if (typeof req.headers.origin === 'string') return true
  return carriesBrowserAuthCookie(req.headers.cookie)
}

/**
 * Ideas route fence. Direct desktop access uses the loopback socket + Host
 * guard and additionally requires a browser same-origin marker: a bare local
 * curl without any browser signal cannot exercise the agent control plane.
 */
export function isTrustedIdeasRequest(req: IncomingMessage): boolean {
  if (!browserSameOriginMarker(req)) return false
  return isLoopbackRequest(req)
}

/**
 * Read and decode the request body. The decode is robust (see
 * {@link decodeRequestBody}): a valid UTF-8 body is decoded byte-for-byte as
 * before, while a raw ANSI-codepage body (the PowerShell 5.1 string-body trap)
 * is re-decoded as windows-1252 instead of being corrupted to U+FFFD. The
 * received byte count is returned so the caller can cap on wire bytes rather
 * than the (re-encoded) length of the decoded text.
 */
async function readBody(req: IncomingMessage, limit: number = IMPORT_LIMIT): Promise<{ raw: string; value: unknown; byteLength: number }> {
  const chunks: Buffer[] = []
  let size = 0
  for await (const chunk of req) {
    const buffer = chunk as Buffer
    size += buffer.length
    if (size > limit) throw new Error('body-too-large')
    chunks.push(buffer)
  }
  const raw = decodeRequestBody(Buffer.concat(chunks))
  return { raw, value: JSON.parse(raw), byteLength: size }
}

/**
 * Settings seam the config route calls in-process — the DSH settings RPC
 * domain does not serve third-party namespaces to configuration clients (the
 * Side card lesson), so the plugin exposes its own fenced route instead. The
 * getter form lets the routes mount before `ctx.inject(['settings'])` fills
 * the face, and a deployment without a settings service answers
 * `available: false` forever (the client keeps the spelled defaults).
 */
export interface IdeasConfigPort {
  /** Current resolved view (clamped value + revision fence). */
  read(): IdeasSettingsView
  /** Merge an already-clamped patch; rejects with code SETTINGS_CONFLICT on a stale revision. */
  write(patch: IdeasSettingsPatch, expectedRevision: number | undefined): Promise<IdeasSettingsView>
}

export function makeIdeasRoutes(
  service: IdeasHostService,
  configPort?: () => IdeasConfigPort | undefined,
): WebRoute[] {
  const guard = (req: IncomingMessage, res: ServerResponse): boolean => {
    if (isTrustedIdeasRequest(req)) return true
    writeJson(res, 403, { ok: false, error: 'forbidden' }, { 'cache-control': 'no-store' })
    return false
  }
  const state: WebRoute = {
    kind: 'exact',
    path: `${IDEAS_API_PREFIX}/state`,
    handler: (req, res): void => {
      if (req.method !== 'GET') return writeJson(res, 405, { ok: false, error: 'method-not-allowed' }, { 'cache-control': 'no-store' })
      if (!guard(req, res)) return
      // ?view=list serves the deferred-body projection (list fields
      // + a short excerpt) so a 140-card board poll stays a fraction of the
      // full payload. The DEFAULT stays the full snapshot: backups and
      // tooling (restore-3080-ideas, migration scripts) read GET /state and
      // must keep seeing bodies.
      //
      // view=summary|detail is a separate additive contract with
      // workspace/id/number/status filters, field selection, pagination, and
      // explicit truncation metadata. It never mutates or caches the ledger.
      //
      // view=stats is the bounded backlog-health aggregate. It is a
      // THIRD, separate contract — it never runs through parseIdeasReadQuery,
      // so it inherits neither that parser's keys nor its row semantics — and
      // the board's 2.5 s poll has no reason to ask for it.
      const params = new URL(req.url ?? '/', 'http://loopback').searchParams
      const view = params.get('view')
      if (view === 'stats') {
        const query = parseIdeasStatsQuery(params)
        if (query === undefined) {
          writeJson(res, 400, { ok: false, error: 'invalid-query' }, { 'cache-control': 'no-store' })
          return
        }
        writeJson(res, 200, service.ideasStats({ workspaceId: query.workspaceId, tag: query.tag, range: query.range }), { 'cache-control': 'no-store' })
        return
      }
      if (view === 'summary' || view === 'detail') {
        const query = parseIdeasReadQuery(params)
        if (query === undefined) {
          writeJson(res, 400, { ok: false, error: 'invalid-query' }, { 'cache-control': 'no-store' })
          return
        }
        writeJson(res, 200, buildIdeasReadSnapshot(service.snapshot(), query), { 'cache-control': 'no-store' })
        return
      }
      writeJson(res, 200, view === 'list' ? toListSnapshot(service.snapshot()) : service.snapshot(), { 'cache-control': 'no-store' })
    },
  }
  const ideaBody: WebRoute = {
    kind: 'exact',
    path: `${IDEAS_API_PREFIX}/idea`,
    handler: (req, res): void => {
      if (req.method !== 'GET') return writeJson(res, 405, { ok: false, error: 'method-not-allowed' }, { 'cache-control': 'no-store' })
      if (!guard(req, res)) return
      const id = new URL(req.url ?? '/', 'http://loopback').searchParams.get('id')
      if (id === null || id === '') return writeJson(res, 400, { ok: false, error: 'id-required' }, { 'cache-control': 'no-store' })
      const record = service.idea(id)
      if (record === undefined) return writeJson(res, 404, { ok: false, error: 'not-found' }, { 'cache-control': 'no-store' })
      writeJson(res, 200, record, { 'cache-control': 'no-store' })
    },
  }
  const action: WebRoute = {
    kind: 'exact',
    path: `${IDEAS_API_PREFIX}/action`,
    handler: async (req, res): Promise<void> => {
      if (req.method !== 'POST') return writeJson(res, 405, { ok: false, error: 'method-not-allowed' }, { 'cache-control': 'no-store' })
      if (!guard(req, res)) return
      if (!(req.headers['content-type'] ?? '').toLowerCase().startsWith('application/json')) {
        return writeJson(res, 415, { ok: false, error: 'json-required' }, { 'cache-control': 'no-store' })
      }
      try {
        const body = await readBody(req)
        const parsed = parseActionEnvelope(body.value)
        if (parsed === undefined) return writeJson(res, 400, { ok: false, error: 'invalid-action' }, { 'cache-control': 'no-store' })
        if (parsed.action.kind !== 'import' && body.byteLength > ACTION_LIMIT) {
          return writeJson(res, 413, { ok: false, error: 'body-too-large' }, { 'cache-control': 'no-store' })
        }
        const result = service.apply(parsed.requestId, parsed.action, parsed.initiator)
        writeJson(res, 200, result.export === undefined
          ? result.state
          : { ok: true, export: result.export }, { 'cache-control': 'no-store' })
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error)
        writeJson(res, message === 'body-too-large' ? 413 : 400, { ok: false, error: message }, { 'cache-control': 'no-store' })
      }
    },
  }
  const events: WebRoute = {
    kind: 'exact',
    path: `${IDEAS_API_PREFIX}/events`,
    handler: (req, res): void => {
      if (req.method !== 'GET') {
        res.writeHead(405)
        res.end()
        return
      }
      if (!guard(req, res)) return
      res.writeHead(200, {
        'content-type': 'text/event-stream; charset=utf-8',
        'cache-control': 'no-cache',
        connection: 'keep-alive',
      })
      const push = (): void => {
        const payload = service.eventPayload()
        res.write(`data: ${JSON.stringify(payload)}\n\n`)
      }
      const unsubscribe = service.subscribe(push)
      const heartbeat = setInterval(() => { res.write(': ping\n\n') }, HEARTBEAT_MS)
      const close = (): void => {
        clearInterval(heartbeat)
        unsubscribe()
      }
      req.once('close', close)
      res.once('close', close)
      push()
    },
  }
  const config: WebRoute = {
    kind: 'exact',
    path: `${IDEAS_API_PREFIX}/config`,
    handler: async (req, res): Promise<void> => {
      const deny = (status: number, error: string): void => {
        writeJson(res, status, { ok: false, error }, { 'cache-control': 'no-store' })
      }
      if (req.method !== 'GET' && req.method !== 'POST') return deny(405, 'method-not-allowed')
      if (!guard(req, res)) return
      const port = configPort?.()
      if (req.method === 'GET') {
        // Reads always answer: a deployment without the settings service
        // reports `available: false` and the client keeps the defaults.
        writeJson(res, 200, port?.read() ?? { available: false, value: IDEAS_SETTINGS_DEFAULTS }, { 'cache-control': 'no-store' })
        return
      }
      if (!(req.headers['content-type'] ?? '').toLowerCase().startsWith('application/json')) return deny(415, 'json-required')
      let body: { raw: string; value: unknown; byteLength: number }
      try {
        body = await readBody(req)
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error)
        return deny(message === 'body-too-large' ? 413 : 400, message)
      }
      if (body.byteLength > ACTION_LIMIT) return deny(413, 'body-too-large')
      const parsed = parseSettingsBody(body.value)
      if (parsed === undefined) return deny(400, 'invalid-patch')
      if (port === undefined) return deny(503, 'settings-unavailable')
      try {
        const view = await port.write(parsed.patch, parsed.expectedRevision)
        writeJson(res, 200, view, { 'cache-control': 'no-store' })
      } catch (error) {
        const conflict = typeof error === 'object' && error !== null && (error as { code?: unknown }).code === 'SETTINGS_CONFLICT'
        const message = error instanceof Error ? error.message : String(error)
        deny(conflict ? 409 : 400, conflict ? 'settings-conflict' : message)
      }
    },
  }
  /**
   * Launch the idea's execution. A DEDICATED route, not an
   * `IdeasAction` verb (decision D1): a launch is not a ledger mutation — it
   * must not consume the persisted action dedupe cache, and its answer is a
   * small `{ok, runId, runStatus}` instead of a whole board snapshot. The
   * requestId is still accepted and honours a replay inside a short window.
   *
   * Status mapping (every failure is visible, never swallowed — the run gates
   * are the interesting part of this flow):
   *  400 invalid-launch / the backend's own refusal message,
   *  404 not-found, 409 taskboard-mirror-disabled, 413/415/405 discipline.
   */
  const launch: WebRoute = {
    kind: 'exact',
    path: `${IDEAS_API_PREFIX}/launch`,
    handler: async (req, res): Promise<void> => {
      const deny = (status: number, error: string): void => {
        writeJson(res, status, { ok: false, error }, { 'cache-control': 'no-store' })
      }
      if (req.method !== 'POST') return deny(405, 'method-not-allowed')
      if (!guard(req, res)) return
      if (!(req.headers['content-type'] ?? '').toLowerCase().startsWith('application/json')) return deny(415, 'json-required')
      let body: { raw: string; value: unknown; byteLength: number }
      try {
        body = await readBody(req)
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error)
        return deny(message === 'body-too-large' ? 413 : 400, message)
      }
      if (body.byteLength > ACTION_LIMIT) return deny(413, 'body-too-large')
      const parsed = parseLaunchBody(body.value)
      if (parsed === undefined) return deny(400, 'invalid-launch')
      // The SAME bound the stored per-workspace default is sanitized with
      // (IDEAS_LAUNCH_MODEL_MAX_LENGTH): a model this route refuses can never
      // be stored as a default, and vice versa.
      if (parsed.model !== undefined && parsed.model.length > IDEAS_LAUNCH_MODEL_MAX_LENGTH) return deny(400, 'model-too-long')
      try {
        const result = await service.launchIdea(parsed.ideaId, parsed.model, parsed.requestId, parsed.reasoningEffort)
        writeJson(res, 200, result, { 'cache-control': 'no-store' })
      } catch (error) {
        if (error instanceof TaskBoardMirrorDisabledError) return deny(409, 'taskboard-mirror-disabled')
        if (error instanceof TaskBoardUnavailableError) return deny(503, 'taskboard-unavailable')
        const message = error instanceof Error ? error.message : String(error)
        if (message === 'idea not found') return deny(404, 'not-found')
        // Anything else is the chosen backend's own gate message (the card
        // backend relays it from body.error, the session backend composes
        // `session create failed: …`), or an ideas-disabled state.
        deny(message === 'ideas plugin is disabled' ? 409 : 400, message)
      }
    },
  }
  /** Error text of an unknown throwable (every refusal carries its own reason). */
function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}

/**
 * The snapshot reason a caller may choose. The only meaningful choice is
 * `export` (a copy taken to be carried to another machine); everything else —
 * including an unknown value — is a plain `manual` snapshot. The `pre-restore`
 * stamp is written by the restore itself and can never be asserted from the
 * wire, so a displaced ledger can never be filed as a routine snapshot.
 */
function parseSnapshotReason(value: unknown): IdeasSnapshotReason {
  const body = value === null || typeof value !== 'object' || Array.isArray(value)
    ? undefined
    : value as Record<string, unknown>
  return body?.reason === 'export' ? 'export' : 'manual'
}

/**
   * The snapshot folder. A DEDICATED route family, not action verbs:
   * a snapshot writes a FILE beside the ledger instead of mutating it, and a
   * restore replaces the whole document — neither may consume the persisted
   * request-id dedupe cache, and neither belongs in the frozen action envelope.
   *
   *  - `GET  /api/ideas/backup`  the folder as it stands (names, times, sizes);
   *  - `POST /api/ideas/backup`  take a snapshot now (`{reason}`);
   *  - `GET  /api/ideas/backup/content?name=<snapshot>` the raw document, for
   *    the portable download;
   *  - `POST /api/ideas/backup/restore` adopt `{name}` or `{document}`.
   *
   * Status mapping (a refusal always says why):
   *  400 invalid-restore / an unusable snapshot (with the reason in `message`),
   *  404 not-found, 409 a run in flight or a disabled plugin,
   *  413/415/405 discipline.
   */
  const backup: WebRoute = {
    kind: 'exact',
    path: `${IDEAS_API_PREFIX}/backup`,
    handler: async (req, res): Promise<void> => {
      const deny = (status: number, error: string): void => {
        writeJson(res, status, { ok: false, error }, { 'cache-control': 'no-store' })
      }
      if (req.method !== 'GET' && req.method !== 'POST') return deny(405, 'method-not-allowed')
      if (!guard(req, res)) return
      if (req.method === 'GET') {
        try {
          writeJson(res, 200, service.backupsView(), { 'cache-control': 'no-store' })
        } catch (error) {
          deny(messageOf(error) === 'ideas plugin is disabled' ? 409 : 500, messageOf(error))
        }
        return
      }
      if (!(req.headers['content-type'] ?? '').toLowerCase().startsWith('application/json')) return deny(415, 'json-required')
      let body: { value: unknown; byteLength: number }
      try {
        body = await readBody(req, ACTION_LIMIT)
      } catch (error) {
        const message = messageOf(error)
        return deny(message === 'body-too-large' ? 413 : 400, message)
      }
      const reason = parseSnapshotReason(body.value)
      try {
        writeJson(res, 200, service.takeSnapshot(reason), { 'cache-control': 'no-store' })
      } catch (error) {
        const message = messageOf(error)
        deny(message === 'ideas plugin is disabled' ? 409 : 500, message)
      }
    },
  }
  const snapshotContent: WebRoute = {
    kind: 'exact',
    path: `${IDEAS_API_PREFIX}/backup/content`,
    handler: (req, res): void => {
      if (req.method !== 'GET') return writeJson(res, 405, { ok: false, error: 'method-not-allowed' }, { 'cache-control': 'no-store' })
      if (!guard(req, res)) return
      const name = new URL(req.url ?? '/', 'http://loopback').searchParams.get('name')
      if (name === null || name === '') return writeJson(res, 400, { ok: false, error: 'name-required' }, { 'cache-control': 'no-store' })
      let text: string | undefined
      try {
        text = service.snapshotContent(name)
      } catch (error) {
        const message = messageOf(error)
        return writeJson(res, message === 'ideas plugin is disabled' ? 409 : 500, { ok: false, error: message }, { 'cache-control': 'no-store' })
      }
      if (text === undefined) return writeJson(res, 404, { ok: false, error: 'not-found' }, { 'cache-control': 'no-store' })
      // The bytes are the same ones the ledger persists, so a downloaded file is
      // a restorable document on the machine it lands on — the portable escape
      // hatch, not a report about the board.
      res.writeHead(200, {
        'content-type': 'application/json; charset=utf-8',
        'content-length': String(Buffer.byteLength(text)),
        'content-disposition': `attachment; filename="${name.replace(/[^A-Za-z0-9._-]/g, '_')}"`,
        'cache-control': 'no-store',
      })
      res.end(text)
    },
  }
  const restore: WebRoute = {
    kind: 'exact',
    path: `${IDEAS_API_PREFIX}/backup/restore`,
    handler: async (req, res): Promise<void> => {
      const answer = (status: number, body: object): void => {
        writeJson(res, status, body, { 'cache-control': 'no-store' })
      }
      if (req.method !== 'POST') return answer(405, { ok: false, error: 'method-not-allowed' })
      if (!guard(req, res)) return
      if (!(req.headers['content-type'] ?? '').toLowerCase().startsWith('application/json')) {
        return answer(415, { ok: false, error: 'json-required' })
      }
      let body: { value: unknown; byteLength: number }
      try {
        body = await readBody(req, IDEAS_RESTORE_LIMIT)
      } catch (error) {
        const message = messageOf(error)
        return answer(message === 'body-too-large' ? 413 : 400, { ok: false, error: message, message })
      }
      const request = parseRestoreRequest(body.value)
      if (request === undefined) return answer(400, { ok: false, error: 'invalid-restore' })
      try {
        const outcome = service.restoreBoard(request)
        if (outcome.ok) return answer(200, outcome)
        // 404: the named snapshot is not there. 409: a STATE refuses the
        // restore (a run in flight, a disabled plugin) and retrying unchanged
        // would fail the same way. Everything else is 400: the document itself.
        const status = outcome.error === 'snapshot-not-found'
          ? 404
          : IDEAS_RESTORE_CONFLICT.has(outcome.error) ? 409 : 400
        answer(status, outcome)
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error)
        answer(message === 'ideas plugin is disabled' ? 409 : 400, { ok: false, error: message, message })
      }
    },
  }
  /**
   * Additive portable-sync route family. None of these routes belongs to the
   * frozen action envelope, and none replaces the disaster-recovery snapshot.
   */
  const syncOverview: WebRoute = {
    kind: 'exact',
    path: `${IDEAS_API_PREFIX}/sync`,
    handler: (req, res): void => {
      if (req.method !== 'GET') return writeJson(res, 405, { ok: false, error: 'method-not-allowed' }, { 'cache-control': 'no-store' })
      if (!guard(req, res)) return
      try {
        writeJson(res, 200, service.syncOverview(), { 'cache-control': 'no-store' })
      } catch (error) {
        const message = messageOf(error)
        writeJson(res, message === 'ideas plugin is disabled' ? 409 : 500, { ok: false, error: message }, { 'cache-control': 'no-store' })
      }
    },
  }
  const syncWorkspaces: WebRoute = {
    kind: 'exact',
    path: `${IDEAS_API_PREFIX}/sync/workspaces`,
    handler: async (req, res): Promise<void> => {
      const deny = (status: number, error: string, message?: string): void => {
        writeJson(res, status, { ok: false, error, ...(message === undefined ? {} : { message }) }, { 'cache-control': 'no-store' })
      }
      if (req.method !== 'POST') return deny(405, 'method-not-allowed')
      if (!guard(req, res)) return
      if (!(req.headers['content-type'] ?? '').toLowerCase().startsWith('application/json')) return deny(415, 'json-required')
      let body: { value: unknown; byteLength: number }
      try {
        body = await readBody(req, ACTION_LIMIT)
      } catch (error) {
        const message = messageOf(error)
        return deny(message === 'body-too-large' ? 413 : 400, message)
      }
      const request = parseIdeasSyncWorkspaceRequest(body.value)
      if (request === undefined) return deny(400, 'invalid-sync-workspace')
      try {
        const outcome = service.confirmSyncWorkspace(request)
        if (outcome.ok) return writeJson(res, 200, outcome, { 'cache-control': 'no-store' })
        writeJson(res, SYNC_CONFLICT_CODES.has(outcome.error) ? 409 : 400, outcome, { 'cache-control': 'no-store' })
      } catch (error) {
        const message = messageOf(error)
        deny(message === 'ideas plugin is disabled' ? 409 : 400, message)
      }
    },
  }
  const syncExport: WebRoute = {
    kind: 'exact',
    path: `${IDEAS_API_PREFIX}/sync/export`,
    handler: async (req, res): Promise<void> => {
      const deny = (status: number, error: string, message?: string): void => {
        writeJson(res, status, { ok: false, error, ...(message === undefined ? {} : { message }) }, { 'cache-control': 'no-store' })
      }
      if (req.method !== 'POST') return deny(405, 'method-not-allowed')
      if (!guard(req, res)) return
      if (!(req.headers['content-type'] ?? '').toLowerCase().startsWith('application/json')) return deny(415, 'json-required')
      let body: { value: unknown; byteLength: number }
      try {
        body = await readBody(req, ACTION_LIMIT)
      } catch (error) {
        const message = messageOf(error)
        return deny(message === 'body-too-large' ? 413 : 400, message)
      }
      const request = parseIdeasSyncExportRequest(body.value)
      if (request === undefined) return deny(400, 'invalid-sync-export')
      try {
        const outcome = service.exportSyncWorkspace(request)
        if (outcome.ok) return writeJson(res, 200, outcome, { 'cache-control': 'no-store' })
        writeJson(res, SYNC_CONFLICT_CODES.has(outcome.error) ? 409 : 400, outcome, { 'cache-control': 'no-store' })
      } catch (error) {
        const message = messageOf(error)
        deny(message === 'ideas plugin is disabled' ? 409 : 400, message)
      }
    },
  }
  const syncPlan: WebRoute = {
    kind: 'exact',
    path: `${IDEAS_API_PREFIX}/sync/plan`,
    handler: async (req, res): Promise<void> => {
      const deny = (status: number, error: string, message?: string): void => {
        writeJson(res, status, { ok: false, error, ...(message === undefined ? {} : { message }) }, { 'cache-control': 'no-store' })
      }
      if (req.method !== 'POST') return deny(405, 'method-not-allowed')
      if (!guard(req, res)) return
      if (!(req.headers['content-type'] ?? '').toLowerCase().startsWith('application/json')) return deny(415, 'json-required')
      let body: { value: unknown; byteLength: number }
      try {
        body = await readBody(req, SYNC_PACKAGE_LIMIT)
      } catch (error) {
        const message = messageOf(error)
        return deny(message === 'body-too-large' ? 413 : 400, message)
      }
      const request = parseIdeasSyncPlanRequest(body.value)
      if (request === undefined) return deny(400, 'invalid-sync-package')
      try {
        const outcome = service.planSyncPackage(request)
        if (outcome.ok) return writeJson(res, 200, outcome, { 'cache-control': 'no-store' })
        writeJson(res, SYNC_CONFLICT_CODES.has(outcome.error) ? 409 : 400, outcome, { 'cache-control': 'no-store' })
      } catch (error) {
        const message = messageOf(error)
        deny(message === 'ideas plugin is disabled' ? 409 : 400, message)
      }
    },
  }
  const syncImport: WebRoute = {
    kind: 'exact',
    path: `${IDEAS_API_PREFIX}/sync/import`,
    handler: async (req, res): Promise<void> => {
      const deny = (status: number, error: string, message?: string): void => {
        writeJson(res, status, { ok: false, error, ...(message === undefined ? {} : { message }) }, { 'cache-control': 'no-store' })
      }
      if (req.method !== 'POST') return deny(405, 'method-not-allowed')
      if (!guard(req, res)) return
      if (!(req.headers['content-type'] ?? '').toLowerCase().startsWith('application/json')) return deny(415, 'json-required')
      let body: { value: unknown; byteLength: number }
      try {
        body = await readBody(req, SYNC_PACKAGE_LIMIT)
      } catch (error) {
        const message = messageOf(error)
        return deny(message === 'body-too-large' ? 413 : 400, message)
      }
      const request = parseIdeasSyncImportRequest(body.value)
      if (request === undefined) return deny(400, 'invalid-sync-package')
      try {
        const outcome = service.importSyncPackage(request.package, request.resolutions ?? [], request.expectedRevision)
        if (outcome.ok) return writeJson(res, 200, outcome, { 'cache-control': 'no-store' })
        writeJson(res, SYNC_CONFLICT_CODES.has(outcome.error) ? 409 : 400, outcome, { 'cache-control': 'no-store' })
      } catch (error) {
        const message = messageOf(error)
        deny(message === 'ideas plugin is disabled' ? 409 : 400, message)
      }
    },
  }
  return [state, ideaBody, action, events, config, launch, backup, snapshotContent, restore, syncOverview, syncWorkspaces, syncExport, syncPlan, syncImport]
}
