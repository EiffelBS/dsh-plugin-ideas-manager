/**
 * Ideas client plugin: wires the framework-free ideas client to the real
 * client runtime and registers the board as a native shell panel (a sidebar
 * row in `sidebar.panellist` and a page in the keyed `main` slot), plus the
 * Settings-modal section.
 *
 * Failure policy: registration problems are logged, never thrown — the web
 * shell fails the whole boot when a plugin apply throws, and an external
 * plugin must not take the GUI down.
 */

import type { Context as ClientContext } from '@deepseek-ai/cordis'
import { IdeasClient } from './ideas-client.ts'
import { HttpIdeasHostTransport } from './host-api.ts'
import { registerIdeasPanel } from './panel-registration.tsx'
import { resolvePanelNavigator } from './panel-navigation.ts'
import { ensureIdeasStyle } from './style.ts'
import { registerIdeasSettingsSection } from './settings-section.tsx'
import { resolveWorkspacesSource, WORKSPACES_SERVICE } from './workspaces.ts'
import { resolveActiveWorkspaceSource, SESSIONS_SERVICE } from './session-context.ts'
import { resolveSessionLauncher } from './session-queue.ts'
import { navigationFaces, resolveSessionOpener, serviceNames } from './session-opener.ts'
import { createIdeasBoardService, IDEAS_BOARD_SERVICE } from './deeplink-service.ts'

/**
 * Cordis services this plugin consumes. Declared so apply runs once the DSH
 * shell Workspace registry (dsh-api-workspace-controller), the session
 * controller and the typed remote namespaces are up; the board still works
 * without them (ledger-derived workspace ids only, scope-or-generic capture
 * default). `remote` / `remote.session` are required so the model picker can
 * select a model; without them the AI capture stays functional but the model
 * selector is hidden. The catalog itself is probed BY NAME (`ctx.get`), never
 * injected: `remote.models.catalog` on Host >= 0.2.3-alpha.3, the legacy
 * `remote.session.modelCatalog` before — injecting `remote.models` would keep
 * this client from ever applying on an older Host that lacks the namespace,
 * and reading it as a property without the inject declaration is refused by
 * cordis, which is exactly how the picker stayed hidden on current Hosts.
 * `slots` is the shell slot
 * registry (settings.section...): cordis REFUSES ctx.slots access without the
 * declaration ("cannot get property without inject") — same inject the Side
 * card plugin declares; the web shell bundle provides the service.
 */
export const inject = ['slots', WORKSPACES_SERVICE, SESSIONS_SERVICE, 'remote', 'remote.session'] as const

// Programmatic client surface: the board consumes these classes,
// while agents and integrations can use the same bounded read/query contract
// without reaching into private client modules.
export { HttpIdeasHostTransport } from './host-api.ts'
export type { IdeasHostTransport } from './host-api.ts'
export { IdeasClient } from './ideas-client.ts'
export type { IdeaClientPatch } from './ideas-client.ts'

// Deep-link to an idea: the reference grammar and the published
// service name are part of the plugin's client surface, so a caller can feature-
// detect the board without importing a private module.
export { IDEAS_BOARD_SERVICE, createIdeasBoardService } from './deeplink-service.ts'
export type { IdeasBoardService } from './deeplink-service.ts'
export { parseIdeaRef, resolveIdeaRef, focusReadQuery } from './deeplink.ts'
export type { IdeaRef, FocusableIdea } from './deeplink.ts'
export type { IdeaFocusOutcome } from './ideas-client.ts'

// A duplicated client injection (module factory executed twice in one page
// lifetime) would otherwise register a second sidebar row and board page.
// First application wins; later calls become no-ops until the fiber unloads
// (hot-reload), when the claim is released so a rebuilt bundle can register.
let claimed = false
const releaseClaim = (): void => { claimed = false }
/** The missing-navigation warning is emitted once per page, not per state update. */
let warnedAboutNavigation = false
/**
 * How many state updates the navigation probe is given before it is believed.
 * The shell can provide `uiWorkspace` after this half mounts; two and a half
 * seconds per update, so this is roughly eight seconds of grace — long enough for
 * the workspace UI to load, short enough that a truly absent face is reported
 * while the reader is still looking.
 */
const NAVIGATION_GRACE = 3

export function apply(ctx: ClientContext): void {
  if (claimed) return
  claimed = true
  ctx.effect(() => releaseClaim, 'ideas: apply claim')

  ctx.effect(() => {
    ensureIdeasStyle()
    const workspaces = resolveWorkspacesSource(ctx)
    // T3: read-only session-context hint (current session's workspace); when
    // either the session service or the registry is absent this is undefined
    // and the capture default stays the board scope (else generic).
    const activeWorkspace = resolveActiveWorkspaceSource(ctx)
    const client = new IdeasClient(new HttpIdeasHostTransport(), workspaces, activeWorkspace)
    // The jump back into the run a card was worked on. The navigation
    // face is optional, so the resolver degrades to undefined — and a missing
    // face is WARNED, never swallowed: a link that is absent because the name is
    // wrong looks exactly like a link that is absent because the deployment does
    // not support it, and only one of those is a bug.
    client.sessionOpener = resolveSessionOpener(ctx)
    // Phase 3: the AI-capture launcher rides the same "sessions" service;
    // absent/malformed degrades to the plain manual Create. It also REVEALS the
    // session the capture just started, and that is the whole difference between
    // a feature that works and one that looks dead: a current host groups the
    // session tree per Workspace and draws only a bounded window of each group,
    // so a session created in the background behind the board can stay invisible
    // while it runs for minutes and creates the card. The reveal reads the
    // opener at CALL time, because the shell can provide `uiWorkspace` after
    // this half mounts (see the re-probe below).
    client.sessionLauncher = resolveSessionLauncher(ctx, sessionId => { client.sessionOpener?.open(sessionId) })
    // The probe is REPEATED on every state update, and that is not belt-and-braces:
    // the shell provides `uiWorkspace` when the workspace UI loads, which can be
    // AFTER this half mounts. A one-shot probe at mount therefore reported the
    // face missing on a page that serves it — a link that appears late on its own
    // is the difference between "the feature is dead" and "the feature is late".
    // The warning waits for that grace instead of crying wolf on first sight.
    let navigationMisses = 0
    client.subscribe(() => {
      if (client.sessionOpener !== undefined) return
      navigationMisses += 1
      const found = resolveSessionOpener(ctx)
      if (found !== undefined) {
        client.sessionOpener = found
        return
      }
      if (navigationMisses < NAVIGATION_GRACE || warnedAboutNavigation) return
      // ONE line, ONCE per page, after the grace: a warning that repeats (or
      // fires early) teaches the reader to ignore it. The diagnostic is the point
      // — a missing link that names what the page DOES offer is actionable, and
      // "wrong name" stops being indistinguishable from "unsupported deployment".
      warnedAboutNavigation = true
      const faces = navigationFaces(ctx)
      const names = serviceNames(ctx)
      console.warn(
        `[dsh-plugin-ideas-manager] no session navigation face on this page (tried uiWorkspace.openSession, sessions.open): the "Open session" link will not be shown${faces.length === 0 ? '; no navigation face could be enumerated on this context' : `; pages offering one: ${faces.join(', ')}`}${names.length === 0 ? '' : `; page services: ${names.join(', ')}`}`,
      )
    })
    // Panel navigation is read DEFENSIVELY, not declared in `inject`: cordis
    // refuses an undeclared property, and declaring a service a deployment may
    // not have would keep this whole plugin from booting.
    client.panelNavigator = resolvePanelNavigator(ctx)
    client.start()
    const disposers: Array<() => void> = []
    // The panel registration FIRST: whatever happens to the settings glue
    // below must never cost the sidebar row or the board (live regression: an
    // undeclared ctx.slots getter threw inside this try before the mounts
    // ran and the Ideas entry vanished).
    try {
      disposers.push(registerIdeasPanel(ctx, client))
    } catch (error) {
      // Registration failures degrade the board, never the GUI.
      console.error('[dsh-plugin-ideas-manager] panel registration failed:', error)
    }
    // Deep-link surface: the one entry point another plugin can
    // reach this board through. Provided AFTER the panel so a consumer that
    // focuses immediately already finds the seats registered. The name is ours,
    // so a collision is a real error — logged, never thrown, because the web
    // shell fails the whole boot when a plugin apply throws.
    try {
      disposers.push(ctx.provide(IDEAS_BOARD_SERVICE, createIdeasBoardService(client)))
    } catch (error) {
      console.error('[dsh-plugin-ideas-manager] deep-link service registration failed:', error)
    }
    // Settings glue LAST and isolated: push tagRows onto the document on every
    // config change (the CSS default of 3 covers the gap before the first
    // answer) and register the Settings-modal section. The helper swallows its
    // own failures; this belt catches anything it might still throw.
    try {
      disposers.push(registerIdeasSettingsSection(ctx, client))
    } catch (error) {
      console.error('[dsh-plugin-ideas-manager] settings glue failed:', error)
    }
    return () => {
      for (const dispose of disposers.splice(0)) dispose()
      client.dispose()
    }
  }, 'ideas: panel registration and settings section')
}
