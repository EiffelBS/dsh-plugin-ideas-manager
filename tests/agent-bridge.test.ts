/**
 * The agent bridge: a loopback, token-gated HTTP channel for idea agents
 * running on a different harness than DSH.
 *
 * What is pinned here, in order of importance:
 *  - an outside caller with the token can read bounded state and write
 *    through the SAME frozen envelope, landing on the SAME ledger (the
 *    round-trip a Desktop analyst cannot do over board HTTP);
 *  - no token / wrong token is refused before any read or write, and the
 *    token itself never appears in a response or the discovery file;
 *  - the bridge is loopback-only by construction (ephemeral port bound to
 *    127.0.0.1), publishes `agent-bridge.json` beside the ledger, and
 *    removes exactly its own discovery file on close;
 *  - a bridge write always carries an initiator, so it can never pose as
 *    a human write in the activity log;
 *  - a disabled board refuses gated routes (409) while health stays up.
 */

import { afterEach, describe, expect, it } from 'vitest'
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import {
  AGENT_BRIDGE_DEFAULT_INITIATOR,
  bridgeTokenMatches,
  startAgentBridge,
  type AgentBridgeHandle,
} from '../src/agent-bridge.ts'
import { IdeasHostService } from '../src/host-service.ts'

let dir: string | undefined
let service: IdeasHostService | undefined
let bridge: AgentBridgeHandle | undefined

afterEach(async () => {
  await bridge?.close()
  bridge = undefined
  try { service?.dispose() } catch { /* already released */ }
  service = undefined
  if (dir !== undefined) rmSync(dir, { recursive: true, force: true })
  dir = undefined
})

async function freshBridge(): Promise<{ host: IdeasHostService; bridge: AgentBridgeHandle; token: string }> {
  dir = mkdtempSync(join(tmpdir(), 'ideas-agent-bridge-'))
  service = new IdeasHostService({ dir })
  const started = await startAgentBridge(service, { dir })
  if (started === undefined) throw new Error('bridge did not start')
  bridge = started
  // The token is read the way an outside agent reads it: from the file.
  const token = readFileSync(started.tokenPath, 'utf8').trim()
  return { host: service, bridge: started, token }
}

function authed(token: string): Record<string, string> {
  return { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' }
}

describe('bridgeTokenMatches', () => {
  it('accepts only the exact token, in constant-time shape', () => {
    expect(bridgeTokenMatches('a'.repeat(64), 'a'.repeat(64))).toBe(true)
    expect(bridgeTokenMatches('b'.repeat(64), 'a'.repeat(64))).toBe(false)
    expect(bridgeTokenMatches('short', 'a'.repeat(64))).toBe(false)
    expect(bridgeTokenMatches(undefined, 'a'.repeat(64))).toBe(false)
    expect(bridgeTokenMatches('', 'a'.repeat(64))).toBe(false)
  })
})

describe('the agent bridge listener', () => {
  it('binds loopback on an ephemeral port and publishes a tokenless discovery file', async () => {
    const { bridge: started } = await freshBridge()
    expect(started.url).toMatch(/^http:\/\/127\.0\.0\.1:\d+$/)
    expect(existsSync(started.infoPath)).toBe(true)
    const info = JSON.parse(readFileSync(started.infoPath, 'utf8')) as Record<string, unknown>
    expect(info).toMatchObject({ format: 'dsh-ideas-agent-bridge', version: 1, port: started.port, url: started.url })
    expect(JSON.stringify(info)).not.toContain(readFileSync(started.tokenPath, 'utf8').trim())
  })

  it('health answers without a token and leaks nothing', async () => {
    const { bridge: started } = await freshBridge()
    const response = await fetch(`${started.url}/api/ideas-bridge/health`)
    expect(response.status).toBe(200)
    const body = await response.json() as Record<string, unknown>
    expect(body).toMatchObject({ ok: true, bridge: 'ideas-agent-bridge' })
  })

  it('keeps the same token across a restart on the same home', async () => {
    const first = await freshBridge()
    const token = first.token
    await first.bridge.close()
    bridge = undefined
    const restarted = await startAgentBridge(first.host, { dir: first.bridge.dir })
    if (restarted === undefined) throw new Error('bridge did not restart')
    bridge = restarted
    expect(readFileSync(restarted.tokenPath, 'utf8').trim()).toBe(token)
  })

  it('removes exactly its own discovery file on close', async () => {
    const { bridge: started } = await freshBridge()
    await started.close()
    bridge = undefined
    expect(existsSync(started.infoPath)).toBe(false)
    // Closing twice is a no-op, not an error.
    await started.close()
  })
})

describe('bridge round-trip for an outside agent', () => {
  it('refuses tokenless and wrong-token calls before any read or write', async () => {
    const { bridge: started } = await freshBridge()
    const noToken = await fetch(`${started.url}/api/ideas-bridge/state?view=summary`)
    expect(noToken.status).toBe(401)

    const wrongToken = await fetch(`${started.url}/api/ideas-bridge/state?view=summary`, {
      headers: { Authorization: `Bearer ${'0'.repeat(64)}` },
    })
    expect(wrongToken.status).toBe(401)
    expect(await wrongToken.json()).toMatchObject({ ok: false, error: 'unauthorized' })
  })

  it('creates, reads back bounded, updates and triages through the one envelope', async () => {
    const { host, bridge: started, token } = await freshBridge()
    const created = await fetch(`${started.url}/api/ideas-bridge/action`, {
      method: 'POST',
      headers: authed(token),
      body: JSON.stringify({
        requestId: 'bridge-create-1',
        initiator: 'other-harness:claude',
        action: {
          kind: 'create',
          id: 'idea-bridge-1',
          input: { title: 'Bridge idea', body: 'Written from outside DSH', workspaceId: 'ws-ext', tags: [{ name: 'external' }] },
        },
      }),
    })
    expect(created.status).toBe(200)
    expect(host.idea('idea-bridge-1')?.title).toBe('Bridge idea')
    // The caller's initiator rode along: the activity actor names the harness.
    expect(host.idea('idea-bridge-1')?.events?.at(-1)?.actor).toBe('agent:other-harness:claude')

    const summary = await fetch(`${started.url}/api/ideas-bridge/state?view=summary&workspaceId=ws-ext`, {
      headers: authed(token),
    })
    expect(summary.status).toBe(200)
    const summaryBody = await summary.json() as { ideas: Array<{ id: string }>; meta: { matched: number } }
    expect(summaryBody.meta.matched).toBe(1)
    expect(summaryBody.ideas[0]?.id).toBe('idea-bridge-1')

    const updated = await fetch(`${started.url}/api/ideas-bridge/action`, {
      method: 'POST',
      headers: { 'X-Ideas-Bridge-Token': token, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        requestId: 'bridge-update-1',
        action: { kind: 'update', ideaId: 'idea-bridge-1', patch: { title: 'Bridge idea, rewritten' } },
      }),
    })
    expect(updated.status).toBe(200)
    expect(host.idea('idea-bridge-1')?.title).toBe('Bridge idea, rewritten')
    // No initiator sent: the bridge stamps its own, never a human's.
    expect(host.idea('idea-bridge-1')?.events?.at(-1)?.actor).toBe(`agent:${AGENT_BRIDGE_DEFAULT_INITIATOR}`)
  })

  it('refuses a non-JSON body and an invalid envelope the same way the board route does', async () => {
    const { bridge: started, token } = await freshBridge()
    const plain = await fetch(`${started.url}/api/ideas-bridge/action`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'text/plain' },
      body: 'hello',
    })
    expect(plain.status).toBe(415)

    const invalid = await fetch(`${started.url}/api/ideas-bridge/action`, {
      method: 'POST',
      headers: authed(token),
      body: JSON.stringify({ requestId: 'x', action: { kind: 'update', ideaId: 'a', patch: { runStatus: 'done' } } }),
    })
    expect(invalid.status).toBe(400)
  })

  it('answers 404 for an unknown idea and 409 while the board is disabled', async () => {
    const { host, bridge: started, token } = await freshBridge()
    const missing = await fetch(`${started.url}/api/ideas-bridge/idea?id=nope`, { headers: authed(token) })
    expect(missing.status).toBe(404)

    host.setActive(false)
    const disabled = await fetch(`${started.url}/api/ideas-bridge/state?view=summary`, { headers: authed(token) })
    expect(disabled.status).toBe(409)
    host.setActive(true)
  })

  it('is found by the discovery script from DSH_HOME alone (the outside-agent path)', async () => {
    // A fresh home shaped exactly like production: ledger (hence bridge
    // files) under <home>/ideas, and NO DSH_WEB_URL — the script must find
    // the bridge from its discovery file and classify it agent-bridge.
    const home = mkdtempSync(join(tmpdir(), 'ideas-bridge-home-'))
    const e2eService = new IdeasHostService({ dir: join(home, 'ideas') })
    const e2eBridge = await startAgentBridge(e2eService, { dir: join(home, 'ideas') })
    if (e2eBridge === undefined) throw new Error('bridge did not start')
    try {
      const env: Record<string, string | undefined> = { ...process.env, DSH_HOME: home }
      delete env.DSH_WEB_URL
      // Async spawn on purpose: a synchronous spawn would block THIS
      // process's event loop — and the bridge under test lives in it, so
      // its health probe would time out behind the blocked loop. In
      // production the bridge lives in the Host process, separate from
      // the probing agent, and the script's own waits are awaited.
      const { stdout: output } = await promisify(execFile)(process.execPath, [
        fileURLToPath(new URL('../scripts/find-ideas-host.mjs', import.meta.url)),
        '--json',
      ], { encoding: 'utf8', env, timeout: 20_000 })
      const verdict = JSON.parse(output) as { found: boolean; transport: string; url: string }
      expect(verdict.found).toBe(true)
      expect(verdict.transport).toBe('agent-bridge')
      expect(verdict.url).toBe(e2eBridge.url)
    } finally {
      await e2eBridge.close()
      e2eService.dispose()
      rmSync(home, { recursive: true, force: true })
    }
  }, 30_000)

  it('launches through the same launch contract (unknown idea refuses loudly)', async () => {
    const { bridge: started, token } = await freshBridge()
    const launched = await fetch(`${started.url}/api/ideas-bridge/launch`, {
      method: 'POST',
      headers: authed(token),
      body: JSON.stringify({ ideaId: 'nope' }),
    })
    expect(launched.status).toBe(404)
  })
})
