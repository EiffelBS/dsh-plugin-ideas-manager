/**
 * Host loader entry for the dsh-plugin-ideas-manager plugin.
 *
 * The Host owns the (P0 in-memory) ideas ledger, the /api/ideas routes, and
 * the discrete system-prompt announcement. The browser is a same-origin
 * asynchronous view over that service, mounted through the ./client entry.
 */
import type { Context } from '@deepseek-ai/cordis';
import z from 'schemastery';
export declare const inject: string[];
/** Model-facing announcement: plugin presence, capabilities, and limits. */
export declare const IDEAS_GUIDANCE = "dsh-plugin-ideas-manager is installed (generic idea manager, \"Ideas\" board in the sidebar under New Session): a Host-authoritative /api/ideas ledger, one idea record per workspace (workspaceId; absent = generic), rendered as a 4-column kanban (open / under review / archived / declined) with an Overview tab and a ranked Priorities tab. The ledger is the SOURCE OF TRUTH for ideas \u2014 it replaces any IDEAS.md / IDEAS-ARCHIVE.md file convention; the markdown export is a generated view only (ledger -> IDEAS.md / IDEAS-ARCHIVE.md), never parsed back. When the user mentions ideas / backlog / idees / notes, collaborate through this board.\n\nWorkflow: (1) CAPTURE into the ledger, never into a markdown file: title + a body holding the analysis as markdown (context, value, effort, first-step sketch / execution info, risks). (2) On capture, record a PRIORITY OPINION: set value + effort levels and suggest a rank. (3) RE-RANK the whole open backlog against the current project state on every material change (new idea, delivery, scope change): the Priorities ranking stays the current best ordering, never a plain append; re-rank only on material change and ranks stay advisory (scheduling is the author's call). (4) LIFECYCLE: finished work moves to UNDER REVIEW (the review gate; automatically when its task-board card reaches done); an approved review delivers the idea (archived, stamped), a rejected review raises a linked follow-up idea (child, open) and archives the parent, or declines it. (5) TaskBoard mirror (when the task-board plugin is present; one-way, best-effort): capture -> backlog card, updates -> card update, decline -> archive; delivered cards are closed by the author's closure run (done is runner-owned \u2014 never automate idea -> done from here). The board is autonomous without the task-board plugin.\n\nTOOLS (when this deployment serves them): prefer the ideas_* tools over hand-building an /api/ideas envelope \u2014 ideas_list and ideas_get to read (ideas_get also returns the idea's activity log and its relations), ideas_capture to capture with a priority opinion, ideas_update to rewrite an existing idea in place (title/body/summary/tags/workspace \u2014 the re-analysis write-back; relations and ranked moves stay with their own tools), ideas_triage to record value/effort/rationale/rank and re-rank a workspace group (send rank to move the card; omit it to record the opinion where it stands), ideas_relate to declare or drop the relations between ideas (addRelatesTo/removeRelatesTo, addBlocks/removeBlocks; blockedBy is derived on every read and never written), ideas_merge to fold a duplicate into its survivor, ideas_launch to start the execution (its answer names the open ideas the card waits for and any rank contradiction, but never refuses a run for them), ideas_review to settle the gate (approve / followUp / decline). They drive the same ledger, so a board written from a tool is immediately visible in the GUI, and every write it makes shows up in the idea's activity log under your own initiator label. If the tools are absent this deployment only serves the HTTP channel.";
/**
 * Settings namespace of the ideas announcement capability — the section the
 * web settings surface edits (P1). Owned by the host-settings wiring (both
 * host contracts) and re-exported here so the public entry surface of the
 * plugin stays put.
 */
export { IDEAS_SETTINGS_NAMESPACE } from './host-settings.ts';
export { buildIdeasReadSnapshot, ideasReadSearchParams, parseIdeasReadQuery, IDEAS_API_PREFIX, IDEAS_READ_DEFAULT_LIMIT, IDEAS_READ_MAX_BODY_BYTES, IDEAS_READ_MAX_LIMIT, IDEAS_READ_MAX_RESPONSE_BYTES, } from './protocol.ts';
export type { IdeasReadField, IdeasReadMetadata, IdeasReadQuery, IdeasReadRow, IdeasReadSnapshot, IdeasReadView, NormalizedIdeasReadQuery, } from './protocol.ts';
export { IDEAS_SYNC_FORMAT, IDEAS_SYNC_ID_MAX_LENGTH, IDEAS_SYNC_LOCAL_IDEA_FIELDS, IDEAS_SYNC_MAPPING_LIMIT, IDEAS_SYNC_PORTABLE_IDEA_FIELDS, IDEAS_SYNC_SNAPSHOT_CACHE_LIMIT, IDEAS_SYNC_SNAPSHOT_MAX_BYTES, IDEAS_SYNC_VERSION, IDEAS_SYNC_WORKSPACE_ID_MAX_LENGTH, buildIdeasSyncPackage, cacheIdeasSyncSnapshot, parseIdeasSyncConflictResolutions, parseIdeasSyncExportRequest, parseIdeasSyncImportRequest, parseIdeasSyncPackage, parseIdeasSyncPlanRequest, parseIdeasSyncState, parseIdeasSyncWorkspaceRequest, portableIdeaOf, } from './sync.ts';
export type { IdeasSyncConflictResolution, IdeasSyncErrorCode, IdeasSyncExportRequest, IdeasSyncExportResponse, IdeasSyncImportRequest, IdeasSyncImportResponse, IdeasSyncIdea, IdeasSyncMappingResponse, IdeasSyncOverview, IdeasSyncPackage, IdeasSyncPlanRequest, IdeasSyncPlanResponse, IdeasSyncRefusal, IdeasSyncSnapshotCache, IdeasSyncState, IdeasSyncWorkspaceMapping, IdeasSyncWorkspaceRequest, IdeasSyncWorkspaceView, } from './sync.ts';
export { ideasSyncAncestor, planIdeasSyncMerge } from './sync-merge.ts';
export type { IdeasSyncConflict, IdeasSyncConflictKind, IdeasSyncDuplicateCandidate, IdeasSyncMergeField, IdeasSyncMergeInput, IdeasSyncMergeMode, IdeasSyncMergePlan, IdeasSyncPlanAction, IdeasSyncPlanOperation, } from './sync-merge.ts';
/** Plugin config, validated by the same-named schemastery schema. */
export interface Config {
    /** Master switch for the plugin (browser half + host routes). */
    enabled?: boolean;
    /**
     * When true, a system-prompt section announces the board to every agent.
     * Set false (default) to keep the board silent in prompts.
     */
    announceToAgent?: boolean;
    /**
     * Deployment-level kill switch for the TaskBoard mirror (P2). False disables
     * the bridge for every idea, whatever the user's `useTaskBoard` setting says;
     * true leaves the choice to that setting (default on), which the settings
     * section exposes.
     */
    autoMirror?: boolean;
}
export declare const Config: z<Config>;
/**
 * Register the ideas host: ledger + routes, plus the announcement section
 * gated on the composition entry's `announceToAgent`.
 * @param ctx - the plugin context (webServer + systemPrompt injected).
 * @param config - resolved plugin config (schema defaults applied by the loader).
 */
export declare const apply: typeof applyImpl;
declare function applyImpl(ctx: Context, config?: Config): void;
