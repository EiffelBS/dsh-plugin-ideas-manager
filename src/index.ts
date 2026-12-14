/**
 * Host loader entry for the dsh-plugin-ideas-manager plugin.
 *
 * The Host owns the (P0 in-memory) ideas ledger, the /api/ideas routes, and
 * the discrete system-prompt announcement. The browser is a same-origin
 * asynchronous view over that service, mounted through the ./client entry.
 */

import type { Context } from '@deepseek-ai/cordis'
import type {} from '@deepseek-ai/dsh-host-webserver'
import z from 'schemastery'
import type {} from '@deepseek-ai/dsh-system-prompt'
import { IdeasHostService } from './host-service.ts'
import { installIdeasAgentTools } from './agent-tools.ts'
import { startAgentBridge, type AgentBridgeHandle } from './agent-bridge.ts'
import { createCommandDispatcher } from './command-dispatch.ts'
import { SessionRunner, type HostCommandDispatcher, type HostSessionGateway } from './session-runner.ts'
import { installIdeasAnalystSkill } from './skill-install.ts'
import { HttpTaskBoardTransport, TaskBoardMirror } from './taskboard-bridge.ts'
import { makeIdeasRoutes, type IdeasConfigPort } from './host-routes.ts'
import { createIdeasConfigPort } from './host-settings.ts'
import { mountOnce } from './mount-once.ts'

/** Order of the announcement section within the tool-guidance band. */
const SECTION_ORDER = 210

export const inject = ['webServer', 'systemPrompt']

/** Model-facing announcement: plugin presence, capabilities, and limits. */
export const IDEAS_GUIDANCE = `dsh-plugin-ideas-manager is installed (generic idea manager, "Ideas" board in the sidebar under New Session): a Host-authoritative /api/ideas ledger, one idea record per workspace (workspaceId; absent = generic), rendered as a 4-column kanban (open / under review / archived / declined) with an Overview tab and a ranked Priorities tab. The ledger is the SOURCE OF TRUTH for ideas — it replaces any IDEAS.md / IDEAS-ARCHIVE.md file convention; the markdown export is a generated view only (ledger -> IDEAS.md / IDEAS-ARCHIVE.md), never parsed back. When the user mentions ideas / backlog / idees / notes, collaborate through this board.

Workflow: (1) CAPTURE into the ledger, never into a markdown file: title + a body holding the analysis as markdown (context, value, effort, first-step sketch / execution info, risks). (2) On capture, record a PRIORITY OPINION: set value + effort levels and suggest a rank. (3) RE-RANK the whole open backlog against the current project state on every material change (new idea, delivery, scope change): the Priorities ranking stays the current best ordering, never a plain append; re-rank only on material change and ranks stay advisory (scheduling is the author's call). (4) LIFECYCLE: finished work moves to UNDER REVIEW (the review gate; automatically when its task-board card reaches done); an approved review delivers the idea (archived, stamped), a rejected review raises a linked follow-up idea (child, open) and archives the parent, or declines it. (5) TaskBoard mirror (when the task-board plugin is present; one-way, best-effort): capture -> backlog card, updates -> card update, decline -> archive; delivered cards are closed by the author's closure run (done is runner-owned — never automate idea -> done from here). The board is autonomous without the task-board plugin.

TOOLS (when this deployment serves them): prefer the ideas_* tools over hand-building an /api/ideas envelope — ideas_list and ideas_get to read (ideas_get also returns the idea's activity log and its relations), ideas_capture to capture with a priority opinion, ideas_update to rewrite an existing idea in place (title/body/summary/tags/workspace — the re-analysis write-back; relations and ranked moves stay with their own tools), ideas_triage to record value/effort/rationale/rank and re-rank a workspace group (send rank to move the card; omit it to record the opinion where it stands), ideas_relate to declare or drop the relations between ideas (addRelatesTo/removeRelatesTo, addBlocks/removeBlocks; blockedBy is derived on every read and never written), ideas_merge to fold a duplicate into its survivor, ideas_launch to start the execution (its answer names the open ideas the card waits for and any rank contradiction, but never refuses a run for them), ideas_review to settle the gate (approve / followUp / decline). They drive the same ledger, so a board written from a tool is immediately visible in the GUI, and every write it makes shows up in the idea's activity log under your own initiator label. If the tools are absent this deployment only serves the HTTP channel.`

/**
 * Settings namespace of the ideas announcement capability — the section the
 * web settings surface edits (P1). Owned by the host-settings wiring (both
 * host contracts) and re-exported here so the public entry surface of the
 * plugin stays put.
 */
export { IDEAS_SETTINGS_NAMESPACE } from './host-settings.ts'

// Public read-query contract. The frozen full state/action protocol
// is unchanged; these additive helpers let integrations build bounded reads
// without depending on a board snapshot or a parallel cache.
export {
  buildIdeasReadSnapshot,
  ideasReadSearchParams,
  parseIdeasReadQuery,
  IDEAS_API_PREFIX,
  IDEAS_READ_DEFAULT_LIMIT,
  IDEAS_READ_MAX_BODY_BYTES,
  IDEAS_READ_MAX_LIMIT,
  IDEAS_READ_MAX_RESPONSE_BYTES,
} from './protocol.ts'
export type {
  IdeasReadField,
  IdeasReadMetadata,
  IdeasReadQuery,
  IdeasReadRow,
  IdeasReadSnapshot,
  IdeasReadView,
  NormalizedIdeasReadQuery,
} from './protocol.ts'

// Portable synchronization is additive and separate from the frozen state/action
// contract and from disaster-recovery snapshots.
export {
  IDEAS_SYNC_FORMAT,
  IDEAS_SYNC_ID_MAX_LENGTH,
  IDEAS_SYNC_LOCAL_IDEA_FIELDS,
  IDEAS_SYNC_MAPPING_LIMIT,
  IDEAS_SYNC_PORTABLE_IDEA_FIELDS,
  IDEAS_SYNC_SNAPSHOT_CACHE_LIMIT,
  IDEAS_SYNC_SNAPSHOT_MAX_BYTES,
  IDEAS_SYNC_VERSION,
  IDEAS_SYNC_WORKSPACE_ID_MAX_LENGTH,
  buildIdeasSyncPackage,
  cacheIdeasSyncSnapshot,
  parseIdeasSyncConflictResolutions,
  parseIdeasSyncExportRequest,
  parseIdeasSyncImportRequest,
  parseIdeasSyncPackage,
  parseIdeasSyncPlanRequest,
  parseIdeasSyncState,
  parseIdeasSyncWorkspaceRequest,
  portableIdeaOf,
} from './sync.ts'
export type {
  IdeasSyncConflictResolution,
  IdeasSyncErrorCode,
  IdeasSyncExportRequest,
  IdeasSyncExportResponse,
  IdeasSyncImportRequest,
  IdeasSyncImportResponse,
  IdeasSyncIdea,
  IdeasSyncMappingResponse,
  IdeasSyncOverview,
  IdeasSyncPackage,
  IdeasSyncPlanRequest,
  IdeasSyncPlanResponse,
  IdeasSyncRefusal,
  IdeasSyncSnapshotCache,
  IdeasSyncState,
  IdeasSyncWorkspaceMapping,
  IdeasSyncWorkspaceRequest,
  IdeasSyncWorkspaceView,
} from './sync.ts'
export { ideasSyncAncestor, planIdeasSyncMerge } from './sync-merge.ts'
export type {
  IdeasSyncConflict,
  IdeasSyncConflictKind,
  IdeasSyncDuplicateCandidate,
  IdeasSyncMergeField,
  IdeasSyncMergeInput,
  IdeasSyncMergeMode,
  IdeasSyncMergePlan,
  IdeasSyncPlanAction,
  IdeasSyncPlanOperation,
} from './sync-merge.ts'

/** Plugin config, validated by the same-named schemastery schema. */
export interface Config {
  /** Master switch for the plugin (browser half + host routes). */
  enabled?: boolean
  /**
   * When true, a system-prompt section announces the board to every agent.
   * Set false (default) to keep the board silent in prompts.
   */
  announceToAgent?: boolean
  /**
   * Deployment-level kill switch for the TaskBoard mirror (P2). False disables
   * the bridge for every idea, whatever the user's `useTaskBoard` setting says;
   * true leaves the choice to that setting (default on), which the settings
   * section exposes.
   */
  autoMirror?: boolean
}

export const Config: z<Config> = z.object({
  enabled: z.boolean().default(true),
  announceToAgent: z.boolean().default(false),
  autoMirror: z.boolean().default(true),
})

/** Schema default, re-read for hand-built test contexts. */
const DEFAULT_ANNOUNCE = false

/**
 * Register the ideas host: ledger + routes, plus the announcement section
 * gated on the composition entry's `announceToAgent`.
 * @param ctx - the plugin context (webServer + systemPrompt injected).
 * @param config - resolved plugin config (schema defaults applied by the loader).
 */
export const apply = mountOnce('dsh-plugin-ideas-manager', applyImpl)

function applyImpl(ctx: Context, config?: Config): void {
  // P3 refinement: install the ideas-analyst skill into the user-dsh skill
  // root so any analysing session loads it from the catalog (best-effort and
  // first-wins — a hand-edited file is kept; see src/skill-install.ts).
  installIdeasAnalystSkill()

  // P2: the optional TaskBoard mirror. Feature-detected at runtime against the
  // Host's own origin over loopback — no hard import of the task-board plugin.
  const mirror = new TaskBoardMirror({
    transport: new HttpTaskBoardTransport(() => `http://127.0.0.1:${ctx.webServer.port}`),
  })
  const host = new IdeasHostService({ mirror, autoMirror: config?.autoMirror ?? true })
  host.setActive(config?.enabled ?? true)
  // The run poll: it settles card-backed runs (mirrored card reaching `done`
  // moves the linked idea to underReview) and direct-session runs. It arms
  // itself only when at least one backend is available, so a
  // deployment with neither runs no timer — and `attachSessions` re-arms it
  // when the session gateway shows up after the plugin applied.
  host.startUnderReviewPoll()

  // v2 execution backend: the Host `typertGateway` is an OPTIONAL injected
  // service (the task-board plugin declares it in its own inject list), so it
  // is requested reactively rather than declared in `inject` — a Host that
  // serves no session gateway simply never fires this, and the board keeps
  // working with the card backend alone. No hard import of another plugin.
  // `connection` rides along for one reason: since DSH core added the rule that
  // EVERY call names the Peer it speaks for (required on both `invoke` and
  // `wireStream.open()`, never defaulted), a launch that names no peer dies
  // before any session is created. So this backend owns exactly ONE in-process
  // owner peer, made through the connection service's own documented face, and
  // hands it to every call; see SessionRunner. The face is read at CALL time —
  // a mount-time snapshot of `ctx.get('connection')` is undefined on a Host
  // whose connection fiber has not finished booting, and that verdict would be
  // cached for the whole session.
  ctx.inject(['typertGateway', 'connection'], (gatewayCtx) => {
    const gateway = (gatewayCtx as unknown as { typertGateway?: unknown }).typertGateway
    if (typeof gateway !== 'object' || gateway === null || typeof (gateway as HostSessionGateway).invoke !== 'function') return
    const readService = (name: string): unknown => {
      // The service accessor, not a property: cordis refuses an undeclared
      // property read, and `connection` is not readable this way on every core.
      const get = (gatewayCtx as unknown as { get?: unknown }).get
      if (typeof get !== 'function') return undefined
      return (get as (name: string) => unknown).call(gatewayCtx, name)
    }
    const runner = new SessionRunner(gateway as HostSessionGateway, (sessionId, line) => {
      // Forwarded through a mutable cell rather than captured directly: the
      // command service below may arrive after this runner was built.
      if (directDispatch === undefined) throw new Error('the host serves no command service')
      return directDispatch(sessionId, line)
    }, readService)
    host.attachSessions(runner)
    // Feature detection at mount: ask the Host once, through a call that
    // creates nothing, whether it accepts a named peer. No version comparison —
    // this plugin is compatible from 0.1.5-rc.1 and every supported core has to
    // answer for itself. A probe failure says nothing here: the runner warns on
    // its own face, and a launch surfaces whatever the Host refused.
    void runner.probePeer()
  })

  // The direct-launch elevation rides on the Host's OWN command service — the
  // same two faces the task-board's runner drives. `session/create` carries no
  // permission field, so the level is dispatched INTO the fresh session as
  // `/permission <level>` (SessionRunner applies it before queuing the prompt).
  // Requested reactively and duck-typed: no hard import, and a Host that serves
  // neither service simply leaves direct sessions at its own default.
  let directDispatch: HostCommandDispatcher | undefined
  ctx.inject(['agents', 'commands'], (cmdCtx) => {
    directDispatch = createCommandDispatcher(
      (cmdCtx as unknown as { agents?: unknown }).agents,
      (cmdCtx as unknown as { commands?: unknown }).commands,
    )
    // Observable on purpose: without these faces a direct launch would run at the
    // session's default permission SILENTLY, and "I asked for
    // danger-full-access and got read-only" is the worst possible answer to give.
    if (directDispatch === undefined) {
      console.warn('[dsh-plugin-ideas-manager] the host serves no agents/commands service: a direct launch will keep the session default permission')
    }
  })

  ctx.effect(() => {
    const disposers: Array<() => void> = []
    try {
      // The config port getter is late-bound: the routes mount before (or
      // without) the settings service and answer `available: false` until
      // ctx.inject(['settings']) fills the face further down.
      for (const route of makeIdeasRoutes(host, () => configPort)) disposers.push(ctx.webServer.register(route))
    } catch (error) {
      for (const dispose of disposers) dispose()
      host.dispose()
      throw error
    }
    return () => {
      for (const dispose of disposers) dispose()
      host.dispose()
    }
  }, 'ideas: host ledger and routes')

  // Agent tools: the `ideas_*` family any session can drive, against
  // the very ledger and launch path the browser uses. The tools registry is an
  // OPTIONAL service — feature-detected and followed reactively, never declared
  // in `inject` above — so a Host that serves none simply loses this surface:
  // the board, its routes and its announcement are untouched. The tools module
  // depends on nothing but this plugin's own code (no `@deepseek-ai/dsh-tools`
  // import), so loading it can never drag a missing package into boot.
  installIdeasAgentTools(ctx, host, () => host.isActive())

  // Agent bridge: a token-gated loopback listener for idea agents running
  // on ANOTHER harness (no ideas_* tools, and behind the Desktop shell's
  // cookie gate no HTTP route to the board either). It drives the same
  // in-process Host service, so the ledger stays single-writer; the token
  // and discovery files live beside the ledger (see src/agent-bridge.ts).
  // Best-effort: a bridge that cannot start leaves every other transport
  // untouched. The start is async against a sync disposer, so a fiber
  // disposed mid-start closes the late handle instead of leaking it.
  ctx.effect(() => {
    let disposed = false
    let bridge: AgentBridgeHandle | undefined
    void startAgentBridge(host).then(started => {
      if (disposed) void started?.close()
      else bridge = started
    })
    return () => {
      disposed = true
      void bridge?.close()
    }
  }, 'ideas: agent bridge')

  // User-facing display settings (the DSH Settings modal section). The port
  // the /api/ideas/config route serves is chosen by CONTRACT DETECTION at
  // injection time (see src/host-settings.ts):
  //  - host <= 0.1.5 (`settings.register` present): the legacy namespace port,
  //    byte-identical to 0.3.3;
  //  - host >= 0.1.7 (SettingsForms refactor, no `register`): the plugin-owned
  //    versioned document under DSH_HOME — no call into the refactored
  //    service, so boot logs stay clean on 0.1.7.
  // The browser half keeps reading and writing through its own fenced
  // /api/ideas/config route either way (the DSH settings RPC domain serves
  // only allowlisted namespaces to configuration clients — the Side card
  // lesson). A deployment without a settings service never fills the face and
  // the client keeps the spelled defaults.
  let configPort: IdeasConfigPort | undefined
  ctx.inject(['settings'], (sctx) => {
    const settings = (sctx as unknown as { settings?: unknown }).settings
    configPort = createIdeasConfigPort(settings)
    return () => { configPort = undefined }
  })

  // The launch-time settings reader: the direct-launch permission and the
  // per-workspace default launch model are both read AT LAUNCH TIME, so a
  // settings write takes effect on the next run with no restart. Late-bound
  // (the port appears when ctx.inject fills the face) and total: a Host with no
  // settings service yields undefined, which leaves every launch preference at
  // its documented default — the behaviour before either option existed.
  host.setSettingsReader(() => {
    try {
      return configPort?.read().value
    } catch {
      return undefined
    }
  })

  // P0: the announcement reads the composition entry only. The settings
  // namespace surface (P1) swaps `current` when the web settings are served,
  // exactly like the task-board plugin's installSection hook.
  let current: () => Config = () => config ?? {}
  let disposeSection: (() => void) | undefined
  const sync = (): void => {
    if (disposeSection !== undefined) {
      disposeSection()
      disposeSection = undefined
    }
    const active = current().enabled ?? true
    host.setActive(active)
    if (!active) return
    if ((current().announceToAgent ?? DEFAULT_ANNOUNCE) === false) return
    disposeSection = ctx.systemPrompt.section({
      name: 'plugin:ideas',
      order: SECTION_ORDER,
      text: IDEAS_GUIDANCE,
    })
  }
  sync()
}
