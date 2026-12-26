/**
 * Direct-session execution backend — the fallback for a Host
 * that serves NO task-board plugin.
 *
 * It speaks the same Host RPC dialect the task-board's own runner speaks
 * (`session/create`, `session/rename`, `session/selectModel`, `session/prompt`
 * and `session/list`), reached through the injected `typertGateway`, and
 * deliberately NOT through the browser: a direct run keeps going after the tab
 * is closed, so accepting it and settling it must live in the Host too.
 *
 * Scope, honestly stated:
 *  - one FRESH session per launch (the card backend's `reuseSession` has no
 *    equivalent here; `runSessionId` still records the session so a restarted
 *    Host re-attaches to a run already in flight);
 *  - the model is pinned per launch exactly like the card backend pins it on
 *    the task, and a REJECTED model fails the launch loudly rather than
 *    silently falling back (the human chose it explicitly in the modal);
 *  - the new session inherits the Host's default permission unless the caller
 *    pins one (`directRunPermission`, default `workspace-write`): the run
 *    prompt asks for implementation, so a fenced session would answer with a
 *    plan and settle `done` having written nothing. There is no permission
 *    field on `session/create` — the level is applied by dispatching the
 *    Host's own `/permission` command into the fresh session, exactly what the
 *    task-board's runner does on a card, and it is applied BEFORE the prompt is
 *    queued so the very first turn already carries the sandbox. A failed
 *    elevation fails the launch loudly rather than running fenced;
 *  - settling is read off the roster (`session/list` -> per-session `running`
 *    bit): a session that stops running settles `done`, one that disappears
 *    settles `failed`. A run that ends in an error therefore settles `done`
 *    too — the card backend's history scan distinguishes the two and this
 *    backend deliberately does not;
 *  - a finished run leaves a delivery note: `readDeliveryNote`
 *    walks back to its last assistant message so the review gate has something
 *    to decide on. Best-effort like the rest of this file;
 *  - every call names the Peer it speaks for. A Host that enforces the rule
 *    refuses a call that names none, so this backend owns exactly ONE
 *    in-process owner Peer, created from the Host connection service, and
 *    hands its identity to every `session/*` request. One peer per backend
 *    (per service), never disposed by us: the Context that read
 *    `createPeer` disposes it when the plugin goes away, and a disposed peer
 *    answers `gateway/peer-disposed` for the rest of its life.
 */

import type { IdeaRecord } from './core/ideas.ts'
import { DELIVERY_NOTE_PAGE_MESSAGES, deliveryNoteOfRecords } from './delivery-note.ts'
import { runPromptOf } from './run-prompt.ts'

/**
 * The slice of the Host `typertGateway` this backend uses. Duck-typed on
 * purpose: the gateway is an injected service (the task-board plugin declares
 * it in its own `inject`), so feature detection is "is the face there", never
 * a hard import of another plugin.
 */
export interface HostSessionGateway {
  invoke(request: {
    namespace: string
    method: string
    args?: unknown
    /** The Peer this call speaks for; required by Hosts that enforce it. */
    peer?: HostPeerFace
    signal?: AbortSignal
  }): Promise<unknown>
}

/** The principal this plugin speaks as when it starts a run on the author's behalf. */
export interface HostPeerPrincipal {
  readonly kind: 'owner'
}

/** The live Peer slice the gateway reads — every call touches `peer.signal`. */
export interface HostPeerFace {
  readonly signal: AbortSignal
}

/**
 * The slice of the Host connection service this backend uses, duck-typed on
 * purpose (the face is a cordis SERVICE read through `ctx.get('connection')`,
 * never an import). The documented contract: `createPeer(options)` creates one
 * in-process Peer owned by the Context that read this service, disposed with
 * that Context and not before.
 */
export interface HostConnectionFace {
  createPeer?(options: { readonly principal: HostPeerPrincipal }): HostPeerFace
}

/** Resolves a host service face AT CALL TIME — cordis answers `undefined` until
 *  the owning fiber is active, so this is a function, never a captured object. */
export type HostServiceReader = (name: string) => unknown

/**
 * Runs one command line in a live session — here, the Host's `/permission`
 * preset command. Duck-typed and optional: a Host that serves no command
 * service (or a dispatcher that refuses) simply leaves the session at the
 * Host's own default.
 */
export type HostCommandDispatcher = (sessionId: string, line: string) => Promise<unknown>

/** Raised when the Host answers but the session could not be started. */
export class SessionLaunchError extends Error {
  constructor(
    message: string,
    /** The session the run was already accepted into, when known. */
    readonly sessionId: string | undefined,
  ) {
    super(message)
    this.name = 'SessionLaunchError'
  }
}

/**
 * Wire-shape quirk of the DSH RPC surface: `session/list` declares its
 * argument under `_request` while every other method used here declares it
 * under `request`. Getting this wrong fails at runtime with an opaque
 * "invalid request", so it lives in one place.
 */
function invokeWireArgs(namespace: string, method: string, request: unknown): unknown {
  if (namespace === 'session' && method === 'list') return { _request: request }
  return { request }
}

/** The readable part of a gateway failure, so the modal can show what refused. */
function sessionErrorOf(error: unknown): string {
  if (typeof error === 'object' && error !== null) {
    const record = error as { message?: unknown; code?: unknown }
    if (typeof record.message === 'string' && record.message.trim() !== '') return record.message.trim()
    if (typeof record.code === 'string' && record.code.trim() !== '') return record.code.trim()
  }
  if (typeof error === 'string' && error.trim() !== '') return error.trim()
  return 'session request failed'
}

/** One roster row: the only thing settling a direct run needs. */
interface SessionRosterItem {
  sessionId: string
  running: boolean
}

/**
 * Read the connection SERVICE at call time, never as a property. cordis refuses
 * an undeclared property read (see `panel-navigation.ts`), and the face answers
 * `undefined` until the connection's own fiber is active — which is why this is
 * a function called on every need, not an object captured at mount. A reader
 * that throws (an accessor refusing the name) is reported as no face, loudly.
 */
function readConnectionFace(reader: HostServiceReader | undefined): HostConnectionFace | undefined {
  if (reader === undefined) return undefined
  try {
    const candidate = reader('connection')
    return typeof candidate === 'object' && candidate !== null ? candidate as HostConnectionFace : undefined
  } catch {
    return undefined
  }
}

/** The gateway's own words for "this peer is not valid": every refusal names it. */
function peerRefusalOf(error: unknown): boolean {
  if (typeof error === 'string') return error.toLowerCase().includes('peer')
  if (typeof error !== 'object' || error === null) return false
  const record = error as { message?: unknown; code?: unknown }
  for (const value of [record.code, record.message]) {
    if (typeof value === 'string' && value.toLowerCase().includes('peer')) return true
  }
  return false
}

export class SessionRunner {
  constructor(
    private readonly gateway: HostSessionGateway,
    private readonly dispatch?: HostCommandDispatcher,
    /** Reads host services at CALL time (`ctx.get(name)`) — never a captured face. */
    private readonly readService?: HostServiceReader,
  ) {}

  /** The ONE owner peer this backend speaks as. Created on first use, never disposed here. */
  private peer: HostPeerFace | undefined
  /** Set only when the mount probe proves this host will not accept a named peer. */
  private peerRefused = false
  /** One diagnostic per kind: a warning that repeats teaches the reader to ignore it. */
  private warnedNoConnection = false
  private warnedNoPeer = false

  /**
   * The Peer this backend speaks as, created ONCE from the Host connection
   * service through its documented face (`createPeer({ principal })`), disposed
   * WITH the Context that read that service — so we never dispose it here and
   * it is never disposed before the end of that context. A peer answers every
   * call by its `signal`, so a face without one is not usable: that case says
   * so once and leaves direct launch to fail on the host's own rule, not on a
   * silent default we cannot supply.
   */
  private ownerPeer(): HostPeerFace | undefined {
    if (this.peer !== undefined) return this.peer
    const connection = readConnectionFace(this.readService)
    if (connection === undefined) {
      if (!this.warnedNoConnection) {
        this.warnedNoConnection = true
        console.warn('[dsh-plugin-ideas-manager] the host serves no connection service (ctx.get("connection")): a direct launch cannot name the peer it speaks as')
      }
      return undefined
    }
    let created: HostPeerFace | undefined
    try {
      const face = connection.createPeer?.({ principal: { kind: 'owner' } })
      if (typeof face === 'object' && face !== null) created = face
    } catch (error) {
      console.warn('[dsh-plugin-ideas-manager] the host refused to create this peer:', error)
    }
    if (created === undefined || typeof created.signal?.aborted !== 'boolean') {
      if (!this.warnedNoPeer) {
        this.warnedNoPeer = true
        console.warn('[dsh-plugin-ideas-manager] no usable owner peer from the connection service: a direct launch cannot name the peer it speaks as')
      }
      return undefined
    }
    this.peer = created
    return created
  }

  /**
   * Ask the host ONCE, at mount, whether it takes a named Peer. The probe is
   * `session/list` — a read that creates nothing and mutates nothing. A host
   * below the peer rule ignores an extra field on the request, so naming a peer
   * there costs nothing; a host that requires one is satisfied by the peer this
   * backend now owns. Only a refusal that NAMES the peer flips the decision,
   * and it is memoized for every later call: a launch that keeps sending a
   * peer the host has already refused would fail on every step.
   */
  async probePeer(): Promise<void> {
    try {
      await this.invoke('session', 'list', {})
    } catch (error) {
      if (!peerRefusalOf(error)) return // a booting or unavailable runtime says nothing about peers
      if (this.peer === undefined) return // the host required one and we could not name it: warned above
      this.peerRefused = true
      console.warn('[dsh-plugin-ideas-manager] the host refused the peer this plugin speaks as; direct launches will run without naming one')
    }
  }

  /**
   * One gateway call, named with this backend's own Peer. The peer is attached at
   * THE ONE point where request arguments are built (see `invokeWireArgs`), so no
   * endpoint can be added to this file without carrying it: a missing peer is not
   * a degraded feature, it is every call failing before any session exists.
   */
  private invoke<T>(namespace: string, method: string, request: unknown): Promise<T> {
    const peer = this.peerRefused ? undefined : this.ownerPeer()
    return this.gateway.invoke({
      namespace,
      method,
      args: invokeWireArgs(namespace, method, request),
      ...(peer === undefined ? {} : { peer }),
    }) as Promise<T>
  }

  /**
   * Start the idea's execution in a FRESH session of its workspace: create,
   * name it after the idea, pin the chosen model, queue the run prompt.
   * Returns the session id the run executes in.
   *
   * @throws {SessionLaunchError} when the Host refuses any step. The message
   *   is the Host's own, so the modal shows what actually refused.
   */
  async launchIdea(idea: IdeaRecord, model?: string, permission?: string, reasoningEffort?: string): Promise<string> {
    const workspaceId = idea.workspaceId
    if (workspaceId === undefined || workspaceId === '') {
      throw new SessionLaunchError('idea has no workspace to run in', undefined)
    }
    let sessionId: string
    try {
      const created = await this.invoke<{ sessionId?: string }>('session', 'create', { workspaceId })
      const resolved = created?.sessionId
      if (typeof resolved !== 'string' || resolved === '') {
        throw new Error('the host returned no session id')
      }
      sessionId = resolved
    } catch (error) {
      throw new SessionLaunchError(`session create failed: ${sessionErrorOf(error)}`, undefined)
    }
    try {
      await this.invoke('session', 'rename', { sessionId, title: idea.title })
      // The permission goes FIRST: the prompt asks for implementation, so the
      // session must already carry its sandbox before the first turn starts.
      // There is no `permission` field on `session/create`, hence the Host's own
      // `/permission` command. Failing loudly beats running fenced.
      const level = permission?.trim()
      if (level !== undefined && level !== '' && this.dispatch !== undefined) {
        try {
          await this.dispatch(sessionId, `/permission ${level}`)
        } catch (error) {
          throw new SessionLaunchError(`session permission failed: ${sessionErrorOf(error)}`, sessionId)
        }
      }
      const target = model?.trim()
      if (target !== undefined && target !== '') {
        const slash = target.indexOf('/')
        const provider = slash >= 0 ? target.slice(0, slash).trim() : undefined
        const modelId = slash >= 0 ? target.slice(slash + 1).trim() : target
        // The effort is an adapter-owned id read from the model catalog; it rides
        // the same selectModel call as the model it qualifies, and is omitted
        // entirely when blank (the session then keeps the model's own default).
        const effort = reasoningEffort?.trim()
        await this.invoke('session', 'selectModel', {
          sessionId,
          ...provider === undefined || provider === '' ? {} : { provider },
          model: modelId,
          ...(effort === undefined || effort === '' ? {} : { reasoningEffort: effort }),
        })
      }
      await this.invoke('session', 'prompt', {
        sessionId,
        requestId: `ideas-${crypto.randomUUID()}`,
        mode: 'queue',
        content: [{ type: 'text', text: runPromptOf(idea) }],
      })
    } catch (error) {
      // A step that already named itself (the elevation) keeps its own reason.
      if (error instanceof SessionLaunchError) throw error
      throw new SessionLaunchError(`session run failed: ${sessionErrorOf(error)}`, sessionId)
    }
    return sessionId
  }

  /**
   * The session roster as `sessionId -> running`. One RPC per settle tick,
   * shared by every tracked run, exactly like the card backend reads the card
   * statuses in one call. Throws when the roster is unknown (a booting or
   * unavailable runtime): the caller then keeps the runs `running` rather than
   * inventing a settle.
   */
  async listRunning(): Promise<ReadonlyMap<string, boolean>> {
    const response = await this.invoke<{ items?: SessionRosterItem[] }>('session', 'list', {})
    const items = response?.items
    if (!Array.isArray(items)) return new Map()
    const roster = new Map<string, boolean>()
    for (const item of items) {
      if (typeof item?.sessionId !== 'string' || item.sessionId === '') continue
      roster.set(item.sessionId, item.running === true)
    }
    return roster
  }

  /**
   * The delivery note of a finished run: the text of the session's
   * LAST assistant message, read back through the same `session` RPC surface
   * this backend already speaks.
   *
   * Two calls, because the history page is cursor-addressed and the cursor is
   * the projection watermark:
   *  1. `session/projections` — a non-activating read whose `asOfSeq` is the
   *     session's last committed event sequence;
   *  2. `session/events` at that sequence, one bounded window of the tail.
   *     DSH 0.4.0-rc.1 removed the older `session/page` endpoint, so the
   *     reader probes the current name first and falls back to `page` only
   *     when the Host refuses `events` (a Host that predates the rename).
   *
   * Deliberately two steps and not a follow stream: a harvest must not hold a
   * live subscription open on the settle path of a run that already finished.
   *
   * Returns undefined — never a guess — when the session is gone, has no
   * assistant turn, or answers a shape this reader does not recognise. Throws
   * only on a transport refusal, which the caller catches: a harvest failure
   * must never fail the settle.
   *
   * @param sessionId - the session the run executed in.
   */
  async readDeliveryNote(sessionId: string): Promise<string | undefined> {
    if (sessionId.trim() === '') return undefined
    const baseline = await this.invoke<{ asOfSeq?: unknown } | null>('session', 'projections', { sessionId })
    const asOfSeq = baseline?.asOfSeq
    // A null baseline means "no such session"; anything below zero means the
    // log is empty. Both are "nothing was said".
    if (typeof asOfSeq !== 'number' || !Number.isSafeInteger(asOfSeq) || asOfSeq < 0) return undefined
    const request = {
      address: { kind: 'session', sessionId },
      throughSeq: asOfSeq,
      maxMessages: DELIVERY_NOTE_PAGE_MESSAGES,
    }
    let page: { records?: unknown } | undefined
    try {
      // Current Hosts serve the history here; `session/page` was removed in
      // DSH 0.4.0-rc.1, where this is the only working name.
      page = await this.invoke<{ records?: unknown }>('session', 'events', request)
    } catch (eventsError) {
      try {
        // Older Hosts predate `session/events` and still serve `page`.
        page = await this.invoke<{ records?: unknown }>('session', 'page', request)
      } catch {
        // Report the current endpoint's refusal: it is the one that says what
        // actually went wrong, rather than the legacy name's absence.
        throw eventsError
      }
    }
    return deliveryNoteOfRecords(Array.isArray(page?.records) ? page.records : undefined)
  }
}
