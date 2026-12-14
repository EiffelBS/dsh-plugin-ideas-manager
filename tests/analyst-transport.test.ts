/**
 * Analyst transport regression: a capture and a re-analysis launched from
 * the Desktop shell must land through the `ideas_*` tools alone.
 *
 * The bug this pins (reproduced 2026-12-14 on a Desktop re-analysis): the
 * launch prompts interpolated the PAGE origin as the fetch base. In the
 * Desktop shell that origin is `dsh-app://app` — not a URL a shell agent
 * can fetch — and the translated loopback HTTP answers 401 at the Host's
 * Desktop auth gate (the shell-only session cookie), before this plugin's
 * fence. The analyst could read (`ideas_get`) and triage (`ideas_triage`)
 * but had no sanctioned create/update at all: `ideas_capture` was
 * create-only and no update/merge tool existed.
 *
 * Two halves, both asserted here:
 *  - the prompts: a non-http origin yields tool-only instructions and
 *    NEVER the shell origin nor any `/api/ideas` URL, while an http
 *    origin keeps the HTTP fallback spelling behind the tools;
 *  - the round-trip: driven ONLY through the tools against a real
 *    Host ledger in its own temp home (single-writer; never the live
 *    ledger), a capture lands, a re-analysis rewrites the SAME card
 *    (audit preserved, tag promptPrefix preserved, no duplicate), and a
 *    duplicate merges — with no HTTP call and no manual step.
 */

import { afterEach, describe, expect, it } from 'vitest'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import {
  buildAnalysisPrompt,
  buildFindSimilarPrompt,
  buildReanalysisPrompt,
  isFetchableIdeasOrigin,
} from '../src/client/session-queue.ts'
import { buildIdeasTools, IDEAS_TOOL_NAMES, type IdeasToolDefinition } from '../src/agent-tools.ts'
import { IdeasHostService } from '../src/host-service.ts'
import { IDEAS_ANALYST_SKILL_CONTENT } from '../src/skills/ideas-analyst.ts'

const DESKTOP_ORIGIN = 'dsh-app://app'
const WEB_ORIGIN = 'http://127.0.0.1:61930'

describe('isFetchableIdeasOrigin', () => {
  it('accepts http and https, and refuses every shell-shaped origin', () => {
    expect(isFetchableIdeasOrigin(WEB_ORIGIN)).toBe(true)
    expect(isFetchableIdeasOrigin('https://example.invalid')).toBe(true)
    expect(isFetchableIdeasOrigin(DESKTOP_ORIGIN)).toBe(false)
    expect(isFetchableIdeasOrigin('not a url')).toBe(false)
    expect(isFetchableIdeasOrigin('')).toBe(false)
  })
})

describe('launch prompts on the Desktop transport', () => {
  const captureInput = {
    workspaceId: 'ws-desk',
    workspaceTitle: 'Desktop workspace',
    title: 'Draft title',
    body: 'Draft body',
    tags: ['transport'],
  }
  const reanalyzeInput = {
    workspaceId: 'ws-desk',
    workspaceTitle: 'Desktop workspace',
    ideaId: 'idea-42',
    ideaNumber: 7,
    title: 'Stored title',
    status: 'open' as const,
    tags: ['transport'],
  }

  it('the capture prompt never emits the shell origin or an HTTP route', () => {
    const prompt = buildAnalysisPrompt(captureInput, DESKTOP_ORIGIN)
    expect(prompt).not.toContain('dsh-app')
    // No fetchable route: the prohibition may NAME the path family, but no
    // origin+path or GET line may be present for the agent to follow.
    expect(prompt).not.toMatch(/https?:\/\/\S*\/api\/ideas/)
    expect(prompt).not.toContain('view=summary')
    expect(prompt).not.toContain('GET http')
    expect(prompt).toContain('ideas_capture')
    expect(prompt).toContain('ideas_update')
    expect(prompt).toContain('ideas_list')
    expect(prompt).toContain('401')
  })

  it('the re-analysis prompt writes through ideas_update + ideas_triage, never ideas_capture', () => {
    const prompt = buildReanalysisPrompt(reanalyzeInput, DESKTOP_ORIGIN)
    expect(prompt).not.toContain('dsh-app')
    expect(prompt).not.toMatch(/https?:\/\/\S*\/api\/ideas/)
    expect(prompt).not.toContain('view=summary')
    expect(prompt).toContain('ideas_update(ideaId=idea-42')
    expect(prompt).toContain('ideas_triage')
    expect(prompt).toContain('never ideas_capture')
    expect(prompt).toContain('NEVER use the create verb')
  })

  it('the find-similar prompt reads candidates through ideas_get and writes nothing', () => {
    const prompt = buildFindSimilarPrompt({
      workspaceId: 'ws-desk',
      workspaceTitle: 'Desktop workspace',
      ideaId: 'idea-1',
      title: 'Anchor',
      status: 'open',
      tags: [],
      candidates: [{ id: 'idea-2', title: 'Candidate', score: 0.5, signals: ['title'] }],
      scanned: 3,
    }, DESKTOP_ORIGIN)
    expect(prompt).not.toContain('dsh-app')
    expect(prompt).not.toMatch(/https?:\/\/\S*\/api\/ideas/)
    expect(prompt).toContain('ideas_get(ideaId=<candidate-id>)')
    expect(prompt).toContain('ideaId: idea-2')
    expect(prompt).toContain('NEVER use the merge verb')
  })

  it('the web prompts keep the HTTP fallback spelling behind the tools', () => {
    const capture = buildAnalysisPrompt(captureInput, WEB_ORIGIN)
    expect(capture).toContain(WEB_ORIGIN)
    expect(capture).toContain('/api/ideas/state?view=summary&workspaceId=ws-desk&status=open&status=archived')
    expect(capture).toContain('ideas_capture')

    const reanalyze = buildReanalysisPrompt(reanalyzeInput, WEB_ORIGIN)
    expect(reanalyze).toContain(`GET ${WEB_ORIGIN}/api/ideas/state?view=summary&id=idea-42`)
    expect(reanalyze).toContain('ideas_update(ideaId=idea-42')
  })

  it('the skill names the Desktop 401 for what it is and the tools as the way through', () => {
    expect(IDEAS_ANALYST_SKILL_CONTENT).toContain('## Transport: the tools first, HTTP as the web fallback')
    expect(IDEAS_ANALYST_SKILL_CONTENT).toContain('dsh-app://app')
    expect(IDEAS_ANALYST_SKILL_CONTENT).toContain('401 unauthorized')
    expect(IDEAS_ANALYST_SKILL_CONTENT).toContain('dsh-desktop-session')
    expect(IDEAS_ANALYST_SKILL_CONTENT).toContain('ideas_update')
    expect(IDEAS_ANALYST_SKILL_CONTENT).toContain('ideas_merge(sourceId=<the duplicate>')
    expect(IDEAS_ANALYST_SKILL_CONTENT).toContain('A 401 unauthorized in Desktop is the Host\'s shell-cookie gate')
  })
})

/* --- the round-trip, tools only, against a real ledger ------------------- */

let dir: string | undefined
let service: IdeasHostService | undefined

afterEach(() => {
  try { service?.dispose() } catch { /* already released */ }
  service = undefined
  if (dir !== undefined) rmSync(dir, { recursive: true, force: true })
  dir = undefined
})

function freshService(): IdeasHostService {
  dir = mkdtempSync(join(tmpdir(), 'ideas-analyst-transport-'))
  service = new IdeasHostService({ dir })
  return service
}

function toolsOf(host: IdeasHostService): Map<string, IdeasToolDefinition> {
  return new Map(buildIdeasTools(host).map(tool => [tool.name, tool]))
}

async function call(tools: Map<string, IdeasToolDefinition>, name: string, args: Record<string, unknown> = {}): Promise<Record<string, unknown>> {
  const tool = tools.get(name)
  if (tool === undefined) throw new Error(`no tool ${name}`)
  return await tool.execute(args, {}) as Record<string, unknown>
}

describe('the Desktop round-trip through the tools alone', () => {
  it('registers the update and merge tools the analyst depends on', () => {
    expect(IDEAS_TOOL_NAMES).toContain('ideas_update')
    expect(IDEAS_TOOL_NAMES).toContain('ideas_merge')
  })

  it('capture lands, re-analysis rewrites the SAME card, duplicate merges — no HTTP, no second card', async () => {
    const host = freshService()
    const tools = toolsOf(host)

    // The board's own capture (a human draft carrying a launch line on its
    // tag), seeded through the service exactly as the board's create would.
    host.apply('seed-1', {
      kind: 'create',
      id: 'idea-desk-1',
      input: {
        title: 'Human draft title',
        body: 'Human draft body',
        workspaceId: 'ws-desk',
        tags: [{ name: 'transport', promptPrefix: 'Always prove both transports' }],
      },
    })

    // --- capture flow, as the Desktop prompt instructs an analyst to run it:
    // list the workspace, resolve, then write only through tools.
    const listed = await call(tools, 'ideas_list', { workspaceId: 'ws-desk', status: 'open,archived' })
    expect(listed.ok).toBe(true)
    expect(listed.matched).toBe(1)

    const captured = await call(tools, 'ideas_capture', {
      title: 'Second angle on the same transport problem',
      body: '## Context\nA second capture of the same work.',
      summary: 'Duplicate capture for the merge step.',
      workspaceId: 'ws-desk',
      tags: ['desktop'],
    })
    expect(captured.ok).toBe(true)
    const duplicateId = (captured.idea as { id: string }).id
    expect(duplicateId).toBeTruthy()

    // --- re-analysis flow: the board stamp (its own page fetch, which the
    // shell forwards legitimately) preserves the prior analysis as audit;
    // the analyst then reads, updates and triages through the tools ONLY.
    host.apply('stamp-1', { kind: 'reanalyze', ideaId: 'idea-desk-1' })

    const read = await call(tools, 'ideas_get', { ideaId: 'idea-desk-1' })
    expect(read.ok).toBe(true)
    expect((read.idea as { body: string }).body).toContain('Human draft body')

    const updated = await call(tools, 'ideas_update', {
      ideaId: 'idea-desk-1',
      title: 'Analyst transport for board-launched sessions',
      body: '## Context\nFresh analysis.\n\n## Value\nHigh.\n\n## Effort\nLow.\n\n## First steps\nShip the tools.\n\n## Risks\nNone recorded.',
      summary: 'Analyst sessions write through the in-process tools.',
      // By NAME only, on purpose: the stored promptPrefix must survive.
      tags: ['transport', 'desktop'],
    })
    expect(updated.ok).toBe(true)

    const triaged = await call(tools, 'ideas_triage', {
      ideaId: 'idea-desk-1',
      value: 3,
      effort: 1,
      rationale: 'Unblocks every Desktop analyst run.',
      rank: 1,
    })
    expect(triaged.ok).toBe(true)

    const stored = host.idea('idea-desk-1')!
    expect(stored.title).toBe('Analyst transport for board-launched sessions')
    expect(stored.body).toContain('Fresh analysis.')
    expect(stored.summary).toBe('Analyst sessions write through the in-process tools.')
    expect(stored.tags).toEqual([
      { name: 'transport', promptPrefix: 'Always prove both transports' },
      { name: 'desktop' },
    ])
    expect(stored.value).toBe(3)
    expect(stored.effort).toBe(1)
    expect(stored.rank).toBe(1)
    // The stamp's audit survived the tool rewrite untouched.
    expect(stored.analysisAudit?.title).toBe('Human draft title')
    expect(stored.analysisAudit?.body).toBe('Human draft body')
    // One card, not two: the re-analysis created nothing.
    expect(host.snapshot().ideas.filter(idea => idea.id === 'idea-desk-1')).toHaveLength(1)

    // --- the duplicate folds into the survivor through ideas_merge.
    const merged = await call(tools, 'ideas_merge', { sourceId: duplicateId, targetId: 'idea-desk-1' })
    expect(merged.ok).toBe(true)
    const loser = host.idea(duplicateId)
    expect(loser?.status).toBe('archived')
    expect(loser?.decision).toContain('Merged as a duplicate of')
    expect(host.idea('idea-desk-1')?.status).toBe('open')
    expect(host.snapshot().ideas).toHaveLength(2)
  })

  it('an update through the tools cannot forge a host-written run stamp', async () => {
    const host = freshService()
    const tools = toolsOf(host)
    host.apply('seed-1', {
      kind: 'create',
      id: 'idea-desk-1',
      input: { title: 'Seed', body: 'Body', workspaceId: 'ws-desk' },
    })
    const result = await call(tools, 'ideas_update', {
      ideaId: 'idea-desk-1',
      title: 'Renamed',
      runStatus: 'running',
      runSessionId: 'session-9',
      taskBoardId: 'card-9',
    })
    expect(result.ok).toBe(true)
    const stored = host.idea('idea-desk-1')!
    expect(stored.title).toBe('Renamed')
    expect(stored.runStatus).toBeUndefined()
    expect(stored.runSessionId).toBeUndefined()
    expect(stored.taskBoardId).toBeUndefined()
  })
})
