/**
 * The external-agent discovery script's pure halves.
 *
 * The scenario: an agent of a NON-DSH harness is asked to manage ideas. It
 * has no `ideas_*` tools, no `DSH_WEB_URL`, and — if it guesses a fixed
 * port from stale memory — probes the wrong place entirely. The script it
 * is told to run must (1) find the dynamic Desktop port by process-owned
 * listeners, (2) classify the transport from ONE bounded probe, and
 * (3) print a hand-off that never promises a write the Desktop gate will
 * refuse. These tests pin the parsing/classification/handoff contracts;
 * the live probe itself is exercised by running the script (read-only).
 */

import { describe, expect, it } from 'vitest'
import {
  bridgeFilePathsOf,
  candidatePorts,
  classifyProbe,
  envCandidate,
  handoffText,
  ledgerPathOf,
  parseBridgeInfo,
  parseNetstatListeners,
  parseTasklist,
} from '../scripts/find-ideas-host.mjs'

const NETSTAT = [
  '  TCP    127.0.0.1:61930          0.0.0.0:0              LISTENING       4242',
  '  TCP    127.0.0.1:9230           0.0.0.0:0              LISTENING       777',
  '  TCP    127.0.0.1:61930          127.0.0.1:51234        ESTABLISHED     4242',
  '  TCP    0.0.0.0:4319             0.0.0.0:0              LISTENING       999',
  '  TCP    192.168.1.20:8080        0.0.0.0:0              LISTENING       555',
  '  UDP    127.0.0.1:5353           *:*                                    111',
].join('\n')

const TASKLIST = [
  '"DeepSeek Harness.exe","4242","Console","1","1 234 567 K"',
  '"chrome.exe","777","Console","1","456 789 K"',
  '"node.exe","999","Console","1","123 456 K"',
  'garbage line',
].join('\n')

describe('parseNetstatListeners', () => {
  it('keeps loopback/wildcard listeners once per port and drops the rest', () => {
    expect(parseNetstatListeners(NETSTAT)).toEqual([
      { port: 61930, pid: 4242 },
      { port: 9230, pid: 777 },
      { port: 4319, pid: 999 },
    ])
  })
})

describe('candidatePorts', () => {
  it('probes the DeepSeek-owned listener first, whatever the port number', () => {
    const images = parseTasklist(TASKLIST)
    expect(images.get(4242)).toBe('DeepSeek Harness.exe')
    expect(candidatePorts(parseNetstatListeners(NETSTAT), images)).toEqual([61930, 4319, 9230])
  })

  it('caps the probe set', () => {
    const images = parseTasklist(TASKLIST)
    expect(candidatePorts(parseNetstatListeners(NETSTAT), images, 2)).toEqual([61930, 4319])
  })
})

describe('envCandidate', () => {
  it('accepts a loopback DSH_WEB_URL and refuses everything else', () => {
    expect(envCandidate({ DSH_WEB_URL: 'http://127.0.0.1:61930' })).toBe('http://127.0.0.1:61930')
    expect(envCandidate({ DSH_WEB_URL: 'http://localhost:4319' })).toBe('http://localhost:4319')
    expect(envCandidate({})).toBeUndefined()
    expect(envCandidate({ DSH_WEB_URL: 'not a url' })).toBeUndefined()
    expect(envCandidate({ DSH_WEB_URL: 'https://ideas.example.com' })).toBeUndefined()
  })
})

describe('classifyProbe', () => {
  it('reads the transport verdict off the one bounded probe', () => {
    expect(classifyProbe(200)).toBe('web-markers-accepted')
    expect(classifyProbe(401)).toBe('desktop-gate')
    expect(classifyProbe(403)).toBe('ideas-fence')
    expect(classifyProbe(404)).toBe('not-ideas')
    expect(classifyProbe(0)).toBe('not-ideas')
  })
})

describe('ledgerPathOf', () => {
  it('honours DSH_HOME and falls back to the default home', () => {
    expect(ledgerPathOf({ DSH_HOME: 'D:\\dsh-home' }, 'C:\\Users\\u')).toContain('ideas')
    expect(ledgerPathOf({}, 'C:\\Users\\u')).toContain('ledger-v2.json')
  })
})

describe('handoffText', () => {
  it('on Desktop, names the tools as the write path and the ledger as read-only', () => {
    const text = handoffText({ url: 'http://127.0.0.1:61930', transport: 'desktop-gate', ledgerPath: 'C:\\Users\\u\\.dsh\\ideas\\ledger-v2.json' })
    expect(text).toContain('401')
    expect(text).toContain('ideas_capture')
    expect(text).toContain('ideas_update')
    expect(text).toContain('never assume a fixed port')
    expect(text.toLowerCase()).toContain('read-only')
    expect(text).not.toContain('Origin:')
  })

  it('on web, points at the HTTP envelope instead of promising shell tools', () => {
    const text = handoffText({ url: 'http://127.0.0.1:4319', transport: 'web-markers-accepted', ledgerPath: 'ledger-v2.json' })
    expect(text).toContain('envelope')
    expect(text).toContain('/api/ideas/idea?id=<id>')
  })

  it('on the bridge, names the token PATH and the routes — never a secret value', () => {
    const text = handoffText({
      url: 'http://127.0.0.1:53210',
      transport: 'agent-bridge',
      ledgerPath: 'ledger-v2.json',
      tokenPath: 'C:\\Users\\u\\.dsh\\ideas\\agent-bridge-token',
    })
    expect(text).toContain('Authorization: Bearer <token>')
    expect(text).toContain('agent-bridge-token')
    expect(text).toContain('/api/ideas-bridge/action')
    expect(text).toContain('Never log it')
  })
})

describe('parseBridgeInfo', () => {
  it('rebuilds the URL from a valid in-range port and refuses everything else', () => {
    expect(parseBridgeInfo('{"format":"dsh-ideas-agent-bridge","version":1,"port":53210}')).toEqual({
      port: 53210,
      url: 'http://127.0.0.1:53210',
    })
    expect(parseBridgeInfo('{"port":0}')).toBeUndefined()
    expect(parseBridgeInfo('{"port":70000}')).toBeUndefined()
    expect(parseBridgeInfo('{"port":"53210"}')).toBeUndefined()
    expect(parseBridgeInfo('not json')).toBeUndefined()
  })

  it('places both bridge files beside the ledger', () => {
    const paths = bridgeFilePathsOf({ DSH_HOME: 'C:\\dsh-home' }, 'C:\\Users\\u')
    expect(paths.infoPath.endsWith('agent-bridge.json')).toBe(true)
    expect(paths.tokenPath.endsWith('agent-bridge-token')).toBe(true)
    // Separator-neutral: join() spells the same path with the host
    // platform's separator, so compare the normalized spelling.
    expect(paths.infoPath.replaceAll('\\', '/')).toContain('C:/dsh-home/ideas/')
  })
})
