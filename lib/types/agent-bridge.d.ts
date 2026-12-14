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
import { type IdeasSnapshot, type IdeasStatsOptions } from './protocol.ts';
import type { IdeaRecord } from './core/ideas.ts';
/** Discovery file name (beside the ledger; carries NO token). */
export declare const AGENT_BRIDGE_INFO_FILE = "agent-bridge.json";
/** Token file name (beside the ledger; the only copy of the secret). */
export declare const AGENT_BRIDGE_TOKEN_FILE = "agent-bridge-token";
/** Wire prefix of every bridge route (sibling of the board's own prefix). */
export declare const AGENT_BRIDGE_PREFIX = "/api/ideas-bridge";
/** Initiator stamped when an outside caller sends none. */
export declare const AGENT_BRIDGE_DEFAULT_INITIATOR = "agent-bridge:external";
/**
 * The narrow Host face the bridge drives. `IdeasHostService` satisfies it
 * structurally, so tests and the plugin mount the same surface.
 */
export interface AgentBridgeHost {
    snapshot(): IdeasSnapshot;
    idea(id: string): IdeaRecord | undefined;
    apply(requestId: string, action: unknown, initiator?: string): unknown;
    launchIdea(ideaId: string, model?: string, requestId?: string, reasoningEffort?: string): Promise<unknown>;
    ideasStats(options?: IdeasStatsOptions): unknown;
    isActive(): boolean;
}
/** A running bridge: where it listens, where its files live, how to stop it. */
export interface AgentBridgeHandle {
    readonly port: number;
    readonly url: string;
    readonly dir: string;
    readonly tokenPath: string;
    readonly infoPath: string;
    close(): Promise<void>;
}
/** Constant-time token comparison (length-equal guard first, as the API requires). */
export declare function bridgeTokenMatches(provided: string | undefined, expected: string): boolean;
/**
 * Start the bridge for one Host service. Resolves undefined (with one log
 * line) when the bridge cannot start — a missing bridge degrades the board
 * to its previous transports, it never breaks the mount.
 *
 * @param host - the Host service face (satisfied by `IdeasHostService`).
 * @param options - `dir` override (the ledger directory; tests pass a temp
 *   home), `log` seam for the one diagnostic line.
 */
export declare function startAgentBridge(host: AgentBridgeHost, options?: {
    dir?: string;
    log?: (line: string) => void;
}): Promise<AgentBridgeHandle | undefined>;
