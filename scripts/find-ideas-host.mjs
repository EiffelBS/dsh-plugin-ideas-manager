#!/usr/bin/env node
/**
 * Find the live DSH Host that serves the Ideas board, and say WHICH
 * transport an outside agent (a session of a NON-DSH harness, with no
 * `ideas_*` tools of its own) can use to talk to it.
 *
 * Why this exists: the Host port is per-deployment — `dsh web` takes a
 * configurable port (its historical default proves nothing about a given
 * installation) and the Desktop shell embeds its Host on a dynamic port.
 * Agents that assume any fixed port probe the wrong place and report
 * "cannot reach the board". Discovery order here:
 *
 *   0. the plugin's agent-bridge discovery file
 *      (`<DSH_HOME>/ideas/agent-bridge.json`, port published by the plugin
 *      itself; verified with its tokenless health route) — when the bridge
 *      answers, it is the primary transport for an outside agent: bounded
 *      reads and envelope writes with the per-host token from the sibling
 *      token file (the script prints the PATH, never the secret);
 *   1. `DSH_WEB_URL` in the environment (set for shells spawned by DSH);
 *   2. an explicit `--port <n>`;
 *   3. a Windows scan of loopback LISTENING ports (`netstat -ano`),
 *      prioritised by owning process image (the Desktop Host runs as the
 *      DeepSeek Harness executable), each candidate probed with ONE bounded
 *      read (`GET /api/ideas/state?view=summary&limit=1`, browser markers).
 *
 * The probe answer classifies the transport:
 *   - bridge health 200: the agent bridge answered — token-authenticated
 *     reads/writes for outside agents (see the hand-off text);
 *   - 200: web transport — the same-origin markers the skill documents are
 *     accepted, HTTP reads/writes per the frozen envelope work;
 *   - 401: Desktop gate — this IS the DSH Host, and its shell-cookie gate
 *     refuses every outside HTTP caller by design. External writes are not
 *     a header problem to iterate on: hand the work to a DSH session (its
 *     in-process `ideas_*` tools need no HTTP), see `handoffText`.
 *   - anything else: not the Ideas board (or not reachable as one).
 *
 * The script NEVER writes: no POST, no ledger access for writing, no file
 * created. The ledger path it prints is for READ-ONLY inspection only
 * (the Host is its single writer; an outside process must never edit it,
 * and must never start a second Host on the same DSH_HOME).
 *
 * Usage:
 *   node scripts/find-ideas-host.mjs [--json] [--port <n>] [--timeout <ms>]
 *
 * Exit code 0 when a Host was identified (either transport), 1 otherwise.
 */

import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'

/** One loopback listener parsed out of `netstat -ano -p TCP` output. */
export function parseNetstatListeners(text) {
  const listeners = []
  const seen = new Set()
  for (const line of String(text).split(/\r?\n/)) {
    const match = line.match(/TCP\s+(?:\[::1\]|127\.0\.0\.1|0\.0\.0\.0|\[::\]):(\d+)\s+\S+\s+LISTENING\s+(\d+)/i)
    if (match === null) continue
    const port = Number(match[1])
    const pid = Number(match[2])
    if (!Number.isInteger(port) || port <= 0 || seen.has(port)) continue
    seen.add(port)
    listeners.push({ port, pid })
  }
  return listeners
}

/** pid -> image name, from `tasklist /FO CSV` output. Malformed rows are skipped. */
export function parseTasklist(text) {
  const images = new Map()
  for (const line of String(text).split(/\r?\n/)) {
    const match = line.match(/^"([^"]+)","(\d+)"/)
    if (match === null) continue
    images.set(Number(match[2]), match[1])
  }
  return images
}

/**
 * Listener candidates in probe order: the Desktop Host's own process image
 * first, then other likely runtimes, then everything else. Capped so a busy
 * machine stays a bounded probe set.
 */
export function candidatePorts(listeners, imageByPid, cap = 16) {
  const rankOf = (image) => {
    const name = (image ?? '').toLowerCase()
    if (name.includes('deepseek')) return 0
    if (name.includes('dsh') || name.includes('node')) return 1
    return 2
  }
  return [...listeners]
    .sort((a, b) => rankOf(imageByPid.get(a.pid)) - rankOf(imageByPid.get(b.pid)) || a.port - b.port)
    .slice(0, cap)
    .map(listener => listener.port)
}

/** The loopback http origin from `DSH_WEB_URL`, or undefined when unset/unusable. */
export function envCandidate(env) {
  const raw = env?.DSH_WEB_URL
  if (typeof raw !== 'string' || raw.trim() === '') return undefined
  try {
    const url = new URL(raw.trim())
    if (url.protocol !== 'http:' && url.protocol !== 'https:') return undefined
    if (!['127.0.0.1', 'localhost', '::1'].includes(url.hostname)) return undefined
    return url.origin
  } catch {
    return undefined
  }
}

/** Classify one probe answer into the transport verdict an agent must act on. */
export function classifyProbe(status) {
  if (status === 200) return 'web-markers-accepted'
  if (status === 401) return 'desktop-gate'
  if (status === 403) return 'ideas-fence'
  return 'not-ideas'
}

/** The ledger file an outside agent may READ (never write). */
export function ledgerPathOf(env, home) {
  const dshHome = typeof env?.DSH_HOME === 'string' && env.DSH_HOME.trim() !== ''
    ? env.DSH_HOME.trim()
    : join(home, '.dsh')
  return join(dshHome, 'ideas', 'ledger-v2.json')
}

/** The bridge discovery + token file paths beside the ledger. */
export function bridgeFilePathsOf(env, home) {
  const ledger = ledgerPathOf(env, home)
  const dir = ledger.slice(0, ledger.length - 'ledger-v2.json'.length)
  return { infoPath: join(dir, 'agent-bridge.json'), tokenPath: join(dir, 'agent-bridge-token') }
}

/**
 * Parse the bridge discovery file: a numeric in-range port is the whole
 * contract (the URL is rebuilt from it, never trusted from disk). Anything
 * else — missing, malformed, a foreign file — is undefined.
 */
export function parseBridgeInfo(text) {
  try {
    const parsed = JSON.parse(text)
    const port = parsed?.port
    if (!Number.isInteger(port) || port < 1 || port > 65535) return undefined
    return { port, url: `http://127.0.0.1:${port}` }
  } catch {
    return undefined
  }
}

/**
 * The exact hand-off an outside agent gives its human (or itself, next
 * time) once discovery says the Desktop gate is in the way. Pure text so
 * the promise is testable: it must name the tools, the read-only ledger
 * rule, and the never-assume-a-fixed-port rule.
 */
export function handoffText({ url, transport, ledgerPath, tokenPath }) {
  if (transport === 'agent-bridge') {
    return [
      `Found the plugin's agent bridge at ${url} — a loopback listener owned by the Ideas plugin itself, made for outside agents. Reads and writes work here.`,
      `Authenticate with the per-host token: read it from ${tokenPath ?? '( beside the ledger: agent-bridge-token)'} and send it as "Authorization: Bearer <token>" (or X-Ideas-Bridge-Token). Never log it, print it into a commit, or paste it into a chat transcript.`,
      'Routes: GET /api/ideas-bridge/state?view=summary (bounded reads), GET /api/ideas-bridge/idea?id=<id>, POST /api/ideas-bridge/action (the same frozen envelope as the board; fresh requestId per action), POST /api/ideas-bridge/launch. GET /api/ideas-bridge/health needs no token.',
      `Writes land on the same single-writer ledger (${ledgerPath}) through the Host service; never write that file yourself. A bridge 401 here means the token is wrong or rotated (delete the token file and restart the Host to rotate) — it does not mean the Desktop gate.`,
    ].join('\n')
  }
  if (transport === 'desktop-gate') {
    return [
      `Found the DSH Desktop Host at ${url}, but its auth gate refuses outside HTTP callers (401): the Desktop shell's session cookie is deliberately never handed to a page or an agent process, and no header set passes it.`,
      'Do NOT retry with other headers or a guessed cookie, and never assume a fixed port (the Host port is per-deployment: configurable on web, dynamic in the Desktop shell; this script found the live one).',
      'To WRITE an idea: hand the capture to a DSH session — the board\'s capture/re-analyze actions, or any DSH chat asked to use its ideas_capture / ideas_update / ideas_triage / ideas_merge tools. Those run in-process on the Host and need no HTTP.',
      `To READ the board yourself: read-only inspection of ${ledgerPath} is sanctioned; writing it directly is NOT (single-writer ledger; never start a second Host on the same DSH_HOME).`,
    ].join('\n')
  }
  if (transport === 'web-markers-accepted') {
    return [
      `Found the Ideas board at ${url} on the web transport: HTTP with the skill's same-origin markers works (bounded summary reads, then the action envelope).`,
      'Writes still go through the one envelope and its per-action requestId discipline; reads of a single idea use /api/ideas/idea?id=<id>.',
      `The ledger stays single-writer on the Host: ${ledgerPath} is read-only inspection for you, never a write target.`,
    ].join('\n')
  }
  return `No Ideas board identified at ${url ?? '(no candidate)'}. If DSH Desktop is running, re-run this script from the same machine; otherwise start DSH first.`
}

/** One headerless GET probe (the bridge health route). Status, or 0 when unreachable. */
async function probeUrl(url, timeoutMs) {
  try {
    const response = await fetch(url, { signal: AbortSignal.timeout(timeoutMs) })
    try { await response.body?.cancel() } catch { /* already closed */ }
    return response.status
  } catch {
    return 0
  }
}

/** One bounded probe. Returns the HTTP status, or 0 when unreachable/timed out. */
async function probe(origin, timeoutMs) {
  try {
    const response = await fetch(`${origin}/api/ideas/state?view=summary&limit=1`, {
      headers: { Origin: origin, 'Sec-Fetch-Site': 'same-origin' },
      signal: AbortSignal.timeout(timeoutMs),
    })
    // Drain nothing large: cancel the body so the socket frees immediately.
    try { await response.body?.cancel() } catch { /* already closed */ }
    return response.status
  } catch {
    return 0
  }
}

function windowsListeners() {
  let netstat = ''
  try {
    netstat = execFileSync('netstat', ['-ano', '-p', 'TCP'], { encoding: 'utf8', timeout: 10_000 })
  } catch {
    return []
  }
  const listeners = parseNetstatListeners(netstat)
  let images = new Map()
  try {
    images = parseTasklist(execFileSync('tasklist', ['/FO', 'CSV'], { encoding: 'utf8', timeout: 10_000 }))
  } catch {
    images = new Map()
  }
  return candidatePorts(listeners, images).map(port => `http://127.0.0.1:${port}`)
}

async function main(argv) {
  const args = argv.slice(2)
  const json = args.includes('--json')
  const timeoutAt = args.indexOf('--timeout')
  const timeoutMs = timeoutAt >= 0 && Number(args[timeoutAt + 1]) > 0 ? Number(args[timeoutAt + 1]) : 1500
  const portAt = args.indexOf('--port')
  const explicitPort = portAt >= 0 && Number(args[portAt + 1]) > 0 ? Number(args[portAt + 1]) : undefined

  const candidates = []
  const fromEnv = envCandidate(process.env)
  if (fromEnv !== undefined) candidates.push(fromEnv)
  if (explicitPort !== undefined) candidates.push(`http://127.0.0.1:${explicitPort}`)
  if (process.platform === 'win32') candidates.push(...windowsListeners())
  const ordered = [...new Set(candidates)]

  const ledgerPath = ledgerPathOf(process.env, homedir())
  const home = homedir()
  const { infoPath, tokenPath } = bridgeFilePathsOf(process.env, home)

  // The bridge first: its discovery file is written by the plugin itself, and
  // one tokenless health probe verifies it is the live instance. A stale
  // file (Host stopped) simply fails the probe and discovery continues.
  let bridge
  try {
    const info = parseBridgeInfo(readFileSync(infoPath, 'utf8'))
    if (info !== undefined) {
      const health = await probeUrl(`${info.url}/api/ideas-bridge/health`, timeoutMs)
      if (health === 200) bridge = { url: info.url, transport: 'agent-bridge', status: health }
    }
  } catch {
    bridge = undefined
  }

  // Probe EVERY candidate, not just until the first hit: a machine can run
  // several DSH Hosts at once (Desktop plus a web/test instance), and each
  // answers the bounded probe the same way. Stopping at the first would
  // silently crown whichever sorts first; reporting all of them — with the
  // env/--port candidate as primary when it answered — keeps the choice
  // visible instead of guessed.
  const hits = []
  for (const origin of ordered) {
    const status = await probe(origin, timeoutMs)
    const transport = classifyProbe(status)
    if (transport === 'web-markers-accepted' || transport === 'desktop-gate') {
      hits.push({ url: origin, transport, status })
    }
  }
  const primary = hits.find(hit => hit.url === fromEnv)
    ?? (explicitPort !== undefined ? hits.find(hit => hit.url === `http://127.0.0.1:${explicitPort}`) : undefined)
    ?? hits[0]
  const found = bridge ?? primary

  const verdict = found === undefined
    ? { found: false, candidates: ordered, ledgerPath: ledgerPath, bridge: { infoPath, tokenPath }, next: 'No DSH Ideas Host answered on any candidate. Is DSH (Desktop shell or dsh web) running on this machine? Note the Host port is per-deployment — never assume a fixed port.' }
    : {
        found: true,
        ...found,
        hosts: hits,
        bridge: { infoPath, tokenPath },
        ledgerPath,
        next: handoffText({ url: found.url, transport: found.transport, ledgerPath, tokenPath })
          + (hits.length > 1 && bridge === undefined
            ? `\nSeveral DSH Hosts answered (${hits.map(hit => hit.url).join(', ')}); the primary above is the env/--port candidate when present, else the first hit. Confirm it is the board whose ledger is ${ledgerPath} before acting on it.`
            : ''),
      }

  if (json) {
    console.log(JSON.stringify(verdict, null, 2))
  } else if (verdict.found) {
    console.log(`Ideas Host: ${verdict.url} (${verdict.transport}, HTTP ${verdict.status})`)
    console.log(verdict.next)
  } else {
    console.log(verdict.next)
    console.log(`Candidates probed: ${ordered.length === 0 ? '(none — no DSH_WEB_URL, not Windows)' : ordered.join(', ')}`)
  }
  process.exitCode = verdict.found ? 0 : 1
}

const isMain = process.argv[1] !== undefined && import.meta.url === pathToFileURL(process.argv[1]).href
if (isMain) {
  await main(process.argv)
}
