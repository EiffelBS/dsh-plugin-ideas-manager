/**
 * Phase 3 session-queue tests: the structured analyst prompt (data fidelity
 * and the skill reference) and the defensive launcher resolution + launch flow
 * against a stubbed DSH session controller.
 *
 * The split (see docs/agent-write-channel.md §Phase 3): the prompt is MINIMAL
 * and carries ONLY the per-capture data (workspace, draft, priority hints),
 * the dynamic server origin, and the rollout-safe bounded-read selector; the
 * analysis methodology AND the full
 * write-channel contract live in the installed `ideas-analyst` skill, which
 * the analysing session loads itself. These tests assert the prompt is thin
 * and that the skill really is the home of the contract.
 */

import { describe, expect, it, vi } from 'vitest'
import {
  buildAnalysisPrompt,
  currentSessionSelectionOf,
  matchSessionSelection,
  resolveSessionLauncher,
  type SessionLauncher,
} from '../src/client/session-queue.ts'
import { IDEAS_ANALYST_SKILL_CONTENT } from '../src/skills/ideas-analyst.ts'

describe('buildAnalysisPrompt', () => {
  it('carries the captured idea, bounded workspace selector, and server origin', () => {
    const prompt = buildAnalysisPrompt(
      { workspaceId: 'ws-1', workspaceTitle: 'Alpha', title: 'Night mode', body: 'Context lines', tags: ['ui', 'polish'], value: 2 },
      'http://127.0.0.1:3101',
    )
    expect(prompt).toContain('"Alpha" (workspaceId ws-1)')
    expect(prompt).toContain('Night mode')
    expect(prompt).toContain('Context lines')
    expect(prompt).toContain('Tags (human suggestion): ui, polish')
    // The dynamic origin is present (the skill does not know it).
    expect(prompt).toContain('http://127.0.0.1:3101')
    // The contract details are NOT duplicated in the prompt: they live in the skill.
    expect(prompt).not.toContain('Sec-Fetch-Site')
    expect(prompt).not.toContain('plugin:ideas-manager:ai-capture')
    expect(prompt).not.toContain('`invalid-action`')
    expect(prompt).not.toContain('[Text.Encoding]::UTF8.GetBytes')
    expect(prompt).toContain('/api/ideas/state?view=summary&workspaceId=ws-1&status=open&status=archived')
    expect(prompt).toContain('meta.nextOffset')
    expect(prompt).not.toContain('"kind": "create"')
    // The human's opinion is echoed, never replaced by a placeholder.
    expect(prompt).toContain('value: 2')
    expect(prompt).not.toContain('undefined')
  })

  it('points at the skill and never re-states the methodology or the contract', () => {
    const prompt = buildAnalysisPrompt(
      { workspaceId: 'ws-1', workspaceTitle: 'Alpha', title: 'T', body: 'draft', tags: [] },
      'http://127.0.0.1:3101',
    )
    expect(prompt).toContain('Load the skill named "ideas-analyst"')
    expect(prompt).toContain('available_skills catalog')
    expect(prompt).toContain('If the skill is not available')
    // No methodology duplication in the prompt.
    expect(prompt).not.toContain('## Context')
    expect(prompt).not.toContain('## Value')
    expect(prompt).not.toContain('RANKS are RELATIVE')
    expect(prompt).not.toContain('otherwise rewrite it to a more precise one')
    expect(prompt).not.toContain('at most 4 sentences')
  })

  it('KNOWS every patch field this plugin offers, or the suite fails', () => {
    // The release step for the skill, and the reason it exists: the skill is a
    // PROMPT pinned by string assertions, so a field added to the write channel
    // and never named here is a feature the AI silently does not use - and
    // nothing else would ever notice. The list is a literal on purpose; extend
    // the skill and this list in the same commit, or the release stops.
    const fields = ['title', 'body', 'summary', 'tags', 'value', 'effort', 'rank', 'rationale', 'relatesTo', 'blocks']
    for (const field of fields) {
      expect(IDEAS_ANALYST_SKILL_CONTENT).toContain(field)
    }
    // The two it must REFUSE: writing them is refused by the wire gate, so the
    // skill has to say so rather than discover it from a 400.
    expect(IDEAS_ANALYST_SKILL_CONTENT).toContain('blockedBy')
    expect(IDEAS_ANALYST_SKILL_CONTENT).toContain('runSessionId')
    // And the tag sub-field whose loss is silent: a kept tag must come back with
    // its promptPrefix, or a human-written launch instruction disappears.
    expect(IDEAS_ANALYST_SKILL_CONTENT).toContain('promptPrefix')
  })

  it('keeps the relation rules that make an edge trustworthy', () => {
    expect(IDEAS_ANALYST_SKILL_CONTENT).toContain('## Relations: relatesTo and blocks')
    // Explicit only, resolved ids, bounded, same workspace, whole list.
    expect(IDEAS_ANALYST_SKILL_CONTENT).toMatch(/Only EXPLICIT relations/)
    expect(IDEAS_ANALYST_SKILL_CONTENT).toMatch(/stable ids from the\s+summary rows/)
    expect(IDEAS_ANALYST_SKILL_CONTENT).toMatch(/At most 3 relations per run/)
    expect(IDEAS_ANALYST_SKILL_CONTENT).toMatch(/Send the complete list/)
    // The direction rule, and the derived field it must never write.
    expect(IDEAS_ANALYST_SKILL_CONTENT).toMatch(/THIS card blocks the OTHER one/)
    expect(IDEAS_ANALYST_SKILL_CONTENT).toMatch(/NEVER send "blockedBy"/)
  })

  it('the skill is the single home of the methodology AND the write-channel contract', () => {
    // Methodology.
    expect(IDEAS_ANALYST_SKILL_CONTENT).toContain('## Context')
    expect(IDEAS_ANALYST_SKILL_CONTENT).toContain('ranks are RELATIVE per workspace')
    expect(IDEAS_ANALYST_SKILL_CONTENT).toContain('otherwise rewrite it to a more precise one')
    expect(IDEAS_ANALYST_SKILL_CONTENT).toContain('select ONLY the 3 most relevant tags')
    expect(IDEAS_ANALYST_SKILL_CONTENT).toMatch(/if fewer than 3 tags are\s+justified, keep fewer/)
    expect(IDEAS_ANALYST_SKILL_CONTENT).not.toContain('at most 8')
    // Contract details that must live in the skill, not the prompt.
    expect(IDEAS_ANALYST_SKILL_CONTENT).toContain('Sec-Fetch-Site: same-origin')
    expect(IDEAS_ANALYST_SKILL_CONTENT).toContain('plugin:ideas-manager:ai-capture')
    expect(IDEAS_ANALYST_SKILL_CONTENT).toContain('an array of\n  plain strings is REJECTED with 400 invalid-action')
    expect(IDEAS_ANALYST_SKILL_CONTENT).toContain('[Text.Encoding]::UTF8.GetBytes')
    expect(IDEAS_ANALYST_SKILL_CONTENT).toContain('GET <origin>/api/ideas/state?view=summary')
    // Report language follows the requester; never hard-coded.
    expect(IDEAS_ANALYST_SKILL_CONTENT).toContain("in the requester's language")
    expect(IDEAS_ANALYST_SKILL_CONTENT).not.toContain('in French')
  })

  it('marks unset opinions for the analyst to decide and renders empty tags as a dash', () => {
    const prompt = buildAnalysisPrompt(
      { workspaceId: 'ws-1', workspaceTitle: 'Alpha', title: 'T', body: '', tags: [] },
      'http://127.0.0.1:3101',
    )
    expect(prompt).toContain('Tags (human suggestion): —')
    expect(prompt).toContain('value: not set (you decide)')
    expect(prompt).toContain('effort: not set (you decide)')
    expect(prompt).toContain('suggested rank: not set (you decide)')
  })

  it('the skill bounds the sub-agent fan-out to 3 read-only delegates, solo when absent', () => {
    expect(IDEAS_ANALYST_SKILL_CONTENT).toContain('## Sub-agent fan-out')
    // Numeric thresholds, never "if you see the point".
    expect(IDEAS_ANALYST_SKILL_CONTENT).toMatch(/at most\s+3\s+sub-agents/)
    expect(IDEAS_ANALYST_SKILL_CONTENT).toContain('2-3 KiB at most')
    expect(IDEAS_ANALYST_SKILL_CONTENT).toContain('exactly ONE question')
    expect(IDEAS_ANALYST_SKILL_CONTENT).toContain('a closed file scope')
    expect(IDEAS_ANALYST_SKILL_CONTENT).toContain('Never delegate on a vague trigger')
    // The two triggers are the explicit ones, including the assumed tension
    // with the bounded context discipline of ideas #64/#65.
    expect(IDEAS_ANALYST_SKILL_CONTENT).toMatch(/at least 2 DISTINCT subsystems/)
    expect(IDEAS_ANALYST_SKILL_CONTENT).toContain('narrow exception')
    expect(IDEAS_ANALYST_SKILL_CONTENT).toMatch(/scope\s+stays CLOSED/)
    // A return is material to synthesize, never text to paste, and the single
    // writer is the principal analyst alone.
    expect(IDEAS_ANALYST_SKILL_CONTENT).toContain('Never paste a sub-agent return verbatim')
    expect(IDEAS_ANALYST_SKILL_CONTENT).toContain('You are the only writer on the channel')
    expect(IDEAS_ANALYST_SKILL_CONTENT).toMatch(/A sub-agent NEVER emits create,\s+update or triage/)
    expect(IDEAS_ANALYST_SKILL_CONTENT).toContain('NEVER launches an analyst, a re-analysis, or another')
    // Degraded mode: the Host registers the tool only while its provider is
    // loaded, so a missing tool is the normal case, not a failure.
    expect(IDEAS_ANALYST_SKILL_CONTENT).toContain('the Host ships one, named subagent by default')
    expect(IDEAS_ANALYST_SKILL_CONTENT).toContain('Degraded mode is the expected mode')
    expect(IDEAS_ANALYST_SKILL_CONTENT).toMatch(/run solo and say so in one\s+clause of the final report/)
    expect(IDEAS_ANALYST_SKILL_CONTENT).toContain('Never invent, stub or simulate a sub-agent')
  })

  it('the skill forbids a multi-CREATE run and defers independent ideas to the body', () => {
    expect(IDEAS_ANALYST_SKILL_CONTENT).toContain('## One run, one card (anti-multi-CREATE)')
    expect(IDEAS_ANALYST_SKILL_CONTENT).toContain('A run ends in AT MOST ONE card')
    expect(IDEAS_ANALYST_SKILL_CONTENT).toContain('A capture run emits exactly ONE create verb')
    expect(IDEAS_ANALYST_SKILL_CONTENT).toMatch(/Never\s+a second create with a fresh requestId in the same run/)
    expect(IDEAS_ANALYST_SKILL_CONTENT).toMatch(/A re-analysis run emits NO create verb at all/)
    // The permitted verb pairs all target the SAME id: they are not duplicates.
    expect(IDEAS_ANALYST_SKILL_CONTENT).toMatch(/create then triage, or update then triage, is not duplication/)
    // follow-up stays the failed-run verdict, never a subject splitter.
    expect(IDEAS_ANALYST_SKILL_CONTENT).toContain('underReview parent and archives that parent')
    // Independent ideas land in the one optional section, after Risks, capped.
    expect(IDEAS_ANALYST_SKILL_CONTENT).toContain('## Deferred ideas')
    expect(IDEAS_ANALYST_SKILL_CONTENT).toMatch(/The\s+section is optional: omit it entirely/)
    expect(IDEAS_ANALYST_SKILL_CONTENT).toMatch(/it comes AFTER\s+Risks/)
    expect(IDEAS_ANALYST_SKILL_CONTENT).toMatch(/keep it under ~2 KiB/)
    // A re-analysis replaces the body, so the previous entries must survive it.
    expect(IDEAS_ANALYST_SKILL_CONTENT).toMatch(/keep\s+them, re-checked against today's evidence/)
    // Deliverable 2 stays coherent with it: five mandatory headings, order kept.
    expect(IDEAS_ANALYST_SKILL_CONTENT).toContain('The five headings above are mandatory and keep that order')
    for (const heading of ['## Context', '## Value', '## Effort', '## First steps', '## Risks']) {
      expect(IDEAS_ANALYST_SKILL_CONTENT).toContain(heading)
    }
  })

  it('ships the skill without a single backtick, so the SKILL.md install stays buildable', () => {
    // A backtick in a TS template literal needs an escape, and the escape
    // would then land as a literal backtick in the installed SKILL.md: guard
    // the markdown, not just the build.
    expect(IDEAS_ANALYST_SKILL_CONTENT).not.toContain('`')
    expect(IDEAS_ANALYST_SKILL_CONTENT).not.toContain('\\`')
  })
})

describe('resolveSessionLauncher', () => {
  it('returns undefined when the sessions service is absent or malformed', () => {
    expect(resolveSessionLauncher({ get: () => undefined })).toBeUndefined()
    expect(resolveSessionLauncher({ get: () => ({ list: {} }) })).toBeUndefined()
    expect(resolveSessionLauncher({ get: () => ({ create: async () => 'x' }) })).toBeUndefined()
  })

  it('launches a capture: create -> scope -> sessionOf -> queued prompt on the workspace', async () => {
    const created: Array<{ workspaceId?: string }> = []
    let seenPrompt: { content: readonly { type: 'text'; text: string }[]; mode: string } | undefined
    const controller = {
      create: async (opts: { workspaceId?: string }): Promise<string> => { created.push(opts); return 'session-1' },
      scope: (id: string): unknown => ({ id }),
      sessionOf: (ctx: unknown): unknown => ({
        prompt: async (content: readonly { type: 'text'; text: string }[], mode: string) => {
          seenPrompt = { content, mode }
          return { ok: true, value: { accepted: true } }
        },
      }),
    }
    const launcher = resolveSessionLauncher({ get: (name: string): unknown => name === 'sessions' ? controller : undefined })
    expect(launcher).toBeDefined()
    const result = await launcher!.launch({
      workspaceId: 'ws-1',
      workspaceTitle: 'Alpha',
      title: 'T',
      body: 'B',
      tags: ['a'],
    })
    expect(result).toEqual({ accepted: true })
    expect(created).toEqual([{ workspaceId: 'ws-1' }])
    expect(seenPrompt?.mode).toBe('queue')
    expect(seenPrompt?.content[0]?.type).toBe('text')
    expect((seenPrompt?.content[0] as { text: string }).text).toContain('ws-1')
  })

  it('reveals the session it just started, once the run is queued', async () => {
    // The bug this pins: the analyst session is created in the IDEA's
    // workspace and is not the current session. A current host groups the
    // session tree per Workspace and draws only a bounded window of each group,
    // so without a reveal the session can be invisible while it runs for
    // minutes — the capture looked dead, the human clicked again, and every
    // retry started another analyst (and another near-duplicate card).
    const revealed: string[] = []
    const controller = {
      create: async (): Promise<string> => 'session-1',
      scope: (id: string): unknown => ({ id }),
      sessionOf: (): unknown => ({ prompt: async () => ({ ok: true, value: { accepted: true } }) }),
    }
    const launcher = resolveSessionLauncher({ get: () => controller }, sessionId => { revealed.push(sessionId) }) as SessionLauncher
    const result = await launcher.launch({ workspaceId: 'ws-1', workspaceTitle: 'Alpha', title: 'T', body: 'B', tags: ['a'] })
    expect(result).toEqual({ accepted: true })
    expect(revealed).toEqual(['session-1'])
  })

  it('reveals the re-analyze and find-similar sessions too: their report has no other home', async () => {
    const revealed: string[] = []
    const controller = {
      create: async (): Promise<string> => 'session-2',
      scope: (id: string): unknown => ({ id }),
      sessionOf: (): unknown => ({ prompt: async () => ({ ok: true, value: { accepted: true } }) }),
    }
    const launcher = resolveSessionLauncher({ get: () => controller }, sessionId => { revealed.push(sessionId) }) as SessionLauncher
    await launcher.launchReanalyze({ workspaceId: 'ws-1', workspaceTitle: 'Alpha', ideaId: 'i-1', title: 'T', status: 'open', tags: [] })
    await launcher.launchFindSimilar({
      workspaceId: 'ws-1', workspaceTitle: 'Alpha', ideaId: 'i-1', title: 'T', status: 'open', tags: [], candidates: [], scanned: 0,
    })
    expect(revealed).toEqual(['session-2', 'session-2'])
  })

  it('never reveals a session whose launch failed: an empty room is worse than nothing', async () => {
    const revealed: string[] = []
    const refused = resolveSessionLauncher({
      get: () => ({
        create: async (): Promise<string> => 's',
        scope: (): unknown => ({}),
        sessionOf: (): unknown => ({ prompt: async () => ({ ok: false, error: { code: 'session/agent-busy' } }) }),
      }),
    }, sessionId => { revealed.push(sessionId) }) as SessionLauncher
    await expect(refused.launch({ workspaceId: 'w', workspaceTitle: 'T', title: 'x', body: '', tags: [] }))
      .rejects.toThrow(/session-prompt-rejected/)
    expect(revealed).toEqual([])

    const noCreate = resolveSessionLauncher({
      get: () => ({ create: async (): Promise<string> => { throw new Error('gateway-down') }, scope: () => ({}), sessionOf: () => ({}) }),
    }, sessionId => { revealed.push(sessionId) }) as SessionLauncher
    await expect(noCreate.launch({ workspaceId: 'w', workspaceTitle: 'T', title: 'x', body: '', tags: [] }))
      .rejects.toThrow('gateway-down')
    expect(revealed).toEqual([])
  })

  it('a failing reveal never fails an already-queued launch, and is reported once per launcher', async () => {
    // Navigation is not part of the run: a shell whose navigation face throws
    // must not turn a queued analysis into a failed launch. It is reported, not
    // swallowed — and once, because a broken face would repeat per click.
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    try {
      let revealAttempts = 0
      const controller = {
        create: async (): Promise<string> => 'session-3',
        scope: (id: string): unknown => ({ id }),
        sessionOf: (): unknown => ({ prompt: async () => ({ ok: true, value: { accepted: true } }) }),
      }
      const launcher = resolveSessionLauncher({ get: () => controller }, () => {
        revealAttempts += 1
        throw new Error('no navigation face')
      }) as SessionLauncher
      const capture = { workspaceId: 'w', workspaceTitle: 'T', title: 'x', body: '', tags: [] }
      await expect(launcher.launch(capture)).resolves.toEqual({ accepted: true })
      await expect(launcher.launch(capture)).resolves.toEqual({ accepted: true })
      expect(revealAttempts).toBe(2)
      expect(warn.mock.calls.filter(([line]) => String(line).includes('could not reveal it'))).toHaveLength(1)
    } finally {
      warn.mockRestore()
    }
  })

  it('rejects when the prompt is refused by the session controller', async () => {
    const controller = {
      create: async (): Promise<string> => 's',
      scope: (): unknown => ({}),
      sessionOf: (): unknown => ({ prompt: async () => ({ ok: false, error: { code: 'session/agent-busy' } }) }),
    }
    const launcher = resolveSessionLauncher({ get: () => controller }) as SessionLauncher
    await expect(launcher.launch({ workspaceId: 'w', workspaceTitle: 'T', title: 'x', body: '', tags: [] }))
      .rejects.toThrow(/session-prompt-rejected/)
  })

  it('rejects when the session face cannot be resolved or creation fails', async () => {
    const noFace = resolveSessionLauncher({
      get: () => ({ create: async () => 's', scope: () => ({}), sessionOf: () => undefined }),
    }) as SessionLauncher
    await expect(noFace.launch({ workspaceId: 'w', workspaceTitle: 'T', title: 'x', body: '', tags: [] }))
      .rejects.toThrow(/session-face-unavailable/)

    const failingCreate = resolveSessionLauncher({
      get: () => ({ create: async () => { throw new Error('gateway-down') }, scope: () => ({}), sessionOf: () => ({}) }),
    }) as SessionLauncher
    await expect(failingCreate.launch({ workspaceId: 'w', workspaceTitle: 'T', title: 'x', body: '', tags: [] }))
      .rejects.toThrow('gateway-down')
  })

  // Host >= 0.1.7 bridge: sessions.scope(id) became a PURE READ (the scope map
  // is populated by identity retention only), so a just-created session is not
  // visible through it until retainAgentScope(id) materializes it. On Host
  // <= 0.1.5 scope(id) materializes on demand and there is no retainAgentScope
  // — the launcher must keep the exact old call sequence there.
  describe('analyst launch scope retention (Host >= 0.1.7 bridge)', () => {
    /** Every hop the launcher may take, recorded for assertions. */
    const tracedController = (
      host: '0.1.5' | '0.1.7',
      opts: {
        /** Override the sessionOf face (e.g. to simulate an unavailable face). */
        sessionOf?: () => unknown
        /** Retention face: default derives from the host family. */
        retain?: 'ok' | 'throws'
        /** Prompt result of the resolved session. */
        promptResult?: () => { ok: boolean; error?: unknown }
      } = {},
    ): { controller: unknown; trace: { retainCalls: string[]; scopeCalls: string[]; releases: number; prompted: boolean } } => {
      const trace = { retainCalls: [] as string[], scopeCalls: [] as string[], releases: 0, prompted: false }
      const session = {
        prompt: async () => {
          trace.prompted = true
          return opts.promptResult?.() ?? { ok: true, value: { accepted: true } }
        },
      }
      const controller: Record<string, unknown> = {
        create: async (): Promise<string> => 'session-x',
        // 0.1.7: pure read (nothing materialized until retention); 0.1.5:
        // materializes and returns a context.
        scope: (id: string): unknown => {
          trace.scopeCalls.push(id)
          return host === '0.1.7' ? undefined : { id }
        },
        sessionOf: opts.sessionOf ?? ((): unknown => session),
      }
      const retainFace = opts.retain ?? (host === '0.1.7' ? 'ok' : 'none')
      if (retainFace === 'ok') {
        controller.retainAgentScope = (id: string) => {
          trace.retainCalls.push(id)
          return {
            // 0.1.7 reference shape: the context lives on binding.ctx.
            binding: { ctx: { retained: id } },
            release: () => { trace.releases += 1 },
          }
        }
      } else if (retainFace === 'throws') {
        controller.retainAgentScope = (): never => { throw new Error('Session Controller is disposed') }
      }
      return { controller, trace }
    }

    const launcherOf = (controller: unknown): SessionLauncher =>
      resolveSessionLauncher({ get: (name: string): unknown => name === 'sessions' ? controller : undefined }) as SessionLauncher

    it('materializes the fresh scope through retainAgentScope and releases it after the prompt', async () => {
      const { controller, trace } = tracedController('0.1.7')
      const result = await launcherOf(controller).launch({
        workspaceId: 'w', workspaceTitle: 'T', title: 'x', body: '', tags: [],
      })
      expect(result).toEqual({ accepted: true })
      expect(trace.retainCalls).toEqual(['session-x'])
      // The context came from the retained binding: scope(id) stays a pure
      // read that never had to be consulted.
      expect(trace.scopeCalls).toEqual([])
      expect(trace.prompted).toBe(true)
      expect(trace.releases).toBe(1)
    })

    it('falls back to the materializing scope(id) on a Host <= 0.1.5 controller', async () => {
      const { controller, trace } = tracedController('0.1.5')
      const result = await launcherOf(controller).launch({
        workspaceId: 'w', workspaceTitle: 'T', title: 'x', body: '', tags: [],
      })
      expect(result).toEqual({ accepted: true })
      expect(trace.retainCalls).toEqual([])
      expect(trace.scopeCalls).toEqual(['session-x'])
      expect(trace.prompted).toBe(true)
      expect(trace.releases).toBe(0)
    })

    it('releases the retention before throwing when the session face is unavailable', async () => {
      const { controller, trace } = tracedController('0.1.7', { sessionOf: () => undefined })
      await expect(launcherOf(controller).launch({
        workspaceId: 'w', workspaceTitle: 'T', title: 'x', body: '', tags: [],
      })).rejects.toThrow(/session-face-unavailable/)
      expect(trace.releases).toBe(1)
      expect(trace.prompted).toBe(false)
    })

    it('releases the retention when the queued prompt is rejected', async () => {
      const { controller, trace } = tracedController('0.1.7', { promptResult: () => ({ ok: false, error: { code: 'session/agent-busy' } }) })
      await expect(launcherOf(controller).launch({
        workspaceId: 'w', workspaceTitle: 'T', title: 'x', body: '', tags: [],
      })).rejects.toThrow(/session-prompt-rejected/)
      expect(trace.releases).toBe(1)
      expect(trace.prompted).toBe(true)
    })

    it('falls back to scope(id) when retainAgentScope itself throws', async () => {
      const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
      try {
        // A mixed controller: retention face exists but is broken (disposed),
        // scope(id) still materializes like on <= 0.1.5.
        const { controller, trace } = tracedController('0.1.5', { retain: 'throws' })
        const result = await launcherOf(controller).launch({
          workspaceId: 'w', workspaceTitle: 'T', title: 'x', body: '', tags: [],
        })
        expect(result).toEqual({ accepted: true })
        expect(trace.retainCalls).toEqual([])
        expect(trace.scopeCalls).toEqual(['session-x'])
        expect(trace.prompted).toBe(true)
        expect(trace.releases).toBe(0)
        expect(warn).toHaveBeenCalledWith('[dsh-plugin-ideas-manager] retainAgentScope failed', expect.any(Error))
      } finally {
        warn.mockRestore()
      }
    })

    it('falls back to scope(id) when the retained reference carries no binding', async () => {
      const trace = { retainCalls: [] as string[], scopeCalls: [] as string[], releases: 0, prompted: false }
      const controller = {
        create: async (): Promise<string> => 'session-x',
        scope: (id: string): unknown => { trace.scopeCalls.push(id); return { id } },
        sessionOf: (): unknown => ({
          prompt: async () => { trace.prompted = true; return { ok: true, value: { accepted: true } } },
        }),
        retainAgentScope: (id: string): unknown => {
          trace.retainCalls.push(id)
          return { release: () => { trace.releases += 1 } } // no binding.ctx
        },
      }
      const result = await launcherOf(controller).launch({
        workspaceId: 'w', workspaceTitle: 'T', title: 'x', body: '', tags: [],
      })
      expect(result).toEqual({ accepted: true })
      expect(trace.retainCalls).toEqual(['session-x'])
      expect(trace.scopeCalls).toEqual(['session-x'])
      expect(trace.prompted).toBe(true)
      expect(trace.releases).toBe(1)
    })
  })

  it('lists models by flattening the catalog groups', async () => {
    const controller = {
      create: async (): Promise<string> => 's',
      scope: () => ({}),
      sessionOf: () => undefined,
      modelCatalog: async () => ({
        ok: true,
        value: {
          groups: [
            { id: 'p1', name: 'Provider One', models: [{ id: 'm1', name: 'Model A' }, { id: 'm2', name: 'Model B' }] },
            { id: 'p2', name: 'Provider Two', models: [{ id: 'm3', name: 'Model C' }] },
          ],
        },
      }),
    }
    const launcher = resolveSessionLauncher({ get: () => controller }) as SessionLauncher
    const choices = await launcher.listModels()
    expect(choices).toEqual([
      { provider: 'p1', model: 'm1', label: 'Provider One · Model A' },
      { provider: 'p1', model: 'm2', label: 'Provider One · Model B' },
      { provider: 'p2', model: 'm3', label: 'Provider Two · Model C' },
    ])
  })

  it('reads the reasoning effort from the catalog: default preselects, levels feed the selector', async () => {
    // The catalog is the source of truth: a model that declares `reasoning`
    // carries its `defaultEffort` (what the picker preselects) and its
    // `efforts` list (what the selector offers). A model that declares none
    // carries neither, so the board shows no effort selector for it.
    const controller = {
      create: async (): Promise<string> => 's',
      scope: () => ({}),
      sessionOf: () => undefined,
      modelCatalog: async () => ({
        ok: true,
        value: {
          groups: [
            {
              id: 'p1',
              name: 'Provider One',
              models: [
                {
                  id: 'm1',
                  name: 'Reasoning Model',
                  reasoning: {
                    efforts: [
                      { id: 'low', name: 'Low', description: 'Fast, shallow' },
                      { id: 'high', name: 'High', description: 'Slow, thorough' },
                    ],
                    defaultEffort: 'high',
                  },
                },
                { id: 'm2', name: 'Plain Model' },
              ],
            },
          ],
        },
      }),
    }
    const launcher = resolveSessionLauncher({ get: () => controller }) as SessionLauncher
    const choices = await launcher.listModels()
    expect(choices).toEqual([
      {
        provider: 'p1',
        model: 'm1',
        label: 'Provider One · Reasoning Model',
        reasoningEffort: 'high',
        reasoningEfforts: [
          { id: 'low', name: 'Low', description: 'Fast, shallow' },
          { id: 'high', name: 'High', description: 'Slow, thorough' },
        ],
      },
      { provider: 'p1', model: 'm2', label: 'Provider One · Plain Model' },
    ])
  })

  it('reads the catalog from remote.models and selects through remote.session (Host >= 0.2.3-alpha.3)', async () => {
    // The alpha split: the catalog moved off `remote.session` onto
    // `remote.models.catalog`, while selection stayed on `remote.session`.
    // A combined "model source" no longer exists, so each half must resolve
    // on its own — catalog from models, selection from session.
    const selected: Array<{ sessionId?: string; provider?: string; model?: string }> = []
    const controller = {
      create: async (): Promise<string> => 's-alpha',
      scope: () => ({}),
      sessionOf: (ctx: unknown): unknown => ({
        prompt: async () => ({ ok: true, value: { accepted: true } }),
      }),
    }
    const launcher = resolveSessionLauncher({
      get: () => controller,
      remote: {
        models: {
          catalog: async () => ({
            ok: true,
            value: { groups: [{ id: 'p1', name: 'Provider One', models: [{ id: 'm1', name: 'Model A' }] }] },
          }),
        },
        session: {
          selectModel: async (sel: { sessionId: string; provider: string; model: string }): Promise<{ ok: boolean; value: { selected: unknown } }> => {
            selected.push(sel)
            return { ok: true, value: { selected: sel } }
          },
        },
      },
    }) as SessionLauncher
    expect(await launcher.listModels()).toEqual([
      { provider: 'p1', model: 'm1', label: 'Provider One · Model A' },
    ])
    const result = await launcher.launch({
      workspaceId: 'w', workspaceTitle: 'T', title: 'x', body: '', tags: [],
      model: { provider: 'p1', model: 'm1', label: 'Provider One · Model A' },
    })
    expect(result).toEqual({ accepted: true })
    expect(selected).toEqual([{ sessionId: 's-alpha', provider: 'p1', model: 'm1' }])
  })

  it('prefers remote.models.catalog over the legacy remote.session.modelCatalog', async () => {
    const controller = {
      create: async (): Promise<string> => 's',
      scope: () => ({}),
      sessionOf: () => undefined,
    }
    const catalogOf = (id: string): unknown => ({
      ok: true,
      value: { groups: [{ id: 'p', name: id, models: [{ id: 'm', name: id }] }] },
    })
    const launcher = resolveSessionLauncher({
      get: () => controller,
      remote: {
        models: { catalog: async () => catalogOf('New') as never },
        session: { modelCatalog: async () => catalogOf('Legacy') as never },
      },
    }) as SessionLauncher
    expect(await launcher.listModels()).toEqual([
      { provider: 'p', model: 'm', label: 'New · New' },
    ])
  })

  it('falls back to the legacy remote.session.modelCatalog when remote.models is absent', async () => {
    const controller = {
      create: async (): Promise<string> => 's',
      scope: () => ({}),
      sessionOf: () => undefined,
    }
    const launcher = resolveSessionLauncher({
      get: () => controller,
      remote: {
        session: {
          modelCatalog: async () => ({
            ok: true,
            value: { groups: [{ id: 'p', name: 'Legacy', models: [{ id: 'm', name: 'Legacy Model' }] }] },
          }),
        },
      },
    }) as SessionLauncher
    expect(await launcher.listModels()).toEqual([
      { provider: 'p', model: 'm', label: 'Legacy · Legacy Model' },
    ])
  })

  it('passes the chosen reasoning effort to selectModel on the fresh session', async () => {
    const selected: Array<{ sessionId?: string; provider?: string; model?: string; reasoningEffort?: string }> = []
    const controller = {
      create: async (): Promise<string> => 'session-eff',
      scope: () => ({}),
      sessionOf: (ctx: unknown): unknown => ({
        prompt: async () => ({ ok: true, value: { accepted: true } }),
      }),
      selectModel: async (sel: { sessionId: string; provider: string; model: string; reasoningEffort?: string }): Promise<{ ok: boolean; value: { selected: unknown } }> => {
        selected.push(sel)
        return { ok: true, value: { selected: sel } }
      },
    }
    const launcher = resolveSessionLauncher({ get: () => controller }) as SessionLauncher
    const result = await launcher.launch({
      workspaceId: 'w', workspaceTitle: 'T', title: 'x', body: '', tags: [],
      model: { provider: 'p1', model: 'm1', label: 'Provider One · Reasoning Model', reasoningEffort: 'low' },
    })
    expect(result).toEqual({ accepted: true })
    expect(selected).toEqual([{ sessionId: 'session-eff', provider: 'p1', model: 'm1', reasoningEffort: 'low' }])
  })

  it('selects the model on the fresh session before prompting', async () => {
    const selected: Array<{ sessionId?: string; provider?: string; model?: string }> = []
    const controller = {
      create: async (): Promise<string> => 'session-sel',
      scope: () => ({}),
      sessionOf: (ctx: unknown): unknown => ({
        prompt: async () => ({ ok: true, value: { accepted: true } }),
      }),
      selectModel: async (sel: { sessionId: string; provider: string; model: string }): Promise<{ ok: boolean; value: { selected: unknown } }> => {
        selected.push(sel)
        return { ok: true, value: { selected: sel } }
      },
    }
    const launcher = resolveSessionLauncher({ get: () => controller }) as SessionLauncher
    const result = await launcher.launch({
      workspaceId: 'w', workspaceTitle: 'T', title: 'x', body: '', tags: [],
      model: { provider: 'p1', model: 'm1', label: 'Provider One · Model A' },
    })
    expect(result).toEqual({ accepted: true })
    expect(selected).toEqual([{ sessionId: 'session-sel', provider: 'p1', model: 'm1' }])
  })

  it('proceeds on the session default when selectModel is absent or rejects', async () => {
    const controller = {
      create: async (): Promise<string> => 's',
      scope: () => ({}),
      sessionOf: () => undefined,
      selectModel: async () => ({ ok: false, error: { code: 'session/model-unavailable' } }),
    }
    const launcher = resolveSessionLauncher({ get: () => controller }) as SessionLauncher
    // Without a prompt session the launcher still throws session-face-unavailable,
    // but the model failure came first and is non-fatal (no throw from selectModel).
    await expect(launcher.launch({
      workspaceId: 'w', workspaceTitle: 'T', title: 'x', body: '', tags: [],
      model: { provider: 'p1', model: 'm1', label: 'P · M' },
    })).rejects.toThrow(/session-face-unavailable/)
  })

  it('reads the catalog BY NAME when the remote property read is refused (uninjected remote.models)', async () => {
    // The regression this pins: on a real cordis context, reading
    // `ctx.remote.models` without an inject declaration THROWS, so a
    // property-only probe resolved to "no catalog" and the model picker
    // stayed hidden in the capture sheet and the re-analyze popup alike.
    // `ctx.get('remote.models')` is the sanctioned uninjected read — the
    // fake below is get-shaped on purpose, like a real context, and its
    // `remote` property refuses exactly the way cordis does.
    const controller = {
      create: async (): Promise<string> => 's',
      scope: () => ({}),
      sessionOf: () => undefined,
    }
    const ctx = {
      get: (name: string): unknown => {
        if (name === 'sessions') return controller
        if (name === 'remote.models') {
          return {
            catalog: async () => ({
              ok: true,
              value: { groups: [{ id: 'p1', name: 'Provider One', models: [{ id: 'm1', name: 'Model A' }] }] },
            }),
          }
        }
        return undefined
      },
    }
    Object.defineProperty(ctx, 'remote', {
      get: () => { throw new Error('cannot get property "remote.models" without inject') },
    })
    const launcher = resolveSessionLauncher(ctx) as SessionLauncher
    expect(await launcher.listModels()).toEqual([
      { provider: 'p1', model: 'm1', label: 'Provider One · Model A' },
    ])
  })

  it('probes the colon associated service keys first (DSH >= 0.4.0-rc.1)', async () => {
    // Cordis 0.4.0-rc.1 renamed associated service keys from `.` to `:`
    // (`remote:session`, `remote:models`). The legacy dot names still answer
    // silently for now, but the colon names are the ones that survive. A Host
    // that serves only the colon names must resolve both the catalog and the
    // remote session face; when both spellings exist, the colon one wins.
    const calls: string[] = []
    const asked: string[] = []
    const remoteSession = {
      create: async () => {
        calls.push('create')
        return { ok: true, value: { sessionId: 's-colon' } }
      },
      prompt: async (request: { sessionId: string }) => {
        calls.push(`prompt:${request.sessionId}`)
        return { ok: true, value: { accepted: true } }
      },
    }
    const ctx = {
      get: (name: string): unknown => {
        asked.push(name)
        if (name === 'sessions') return { scope: () => undefined, binding: () => undefined }
        if (name === 'remote:session') return remoteSession
        if (name === 'remote:models') {
          return {
            catalog: async () => ({
              ok: true,
              value: { groups: [{ id: 'p1', name: 'Provider One', models: [{ id: 'm1', name: 'Model A' }] }] },
            }),
          }
        }
        // Legacy dot decoys: they must never be reached while the colon key answers.
        if (name === 'remote.session') return { create: async () => ({ ok: true, value: { sessionId: 's-legacy' } }) }
        if (name === 'remote.models') {
          return {
            catalog: async () => ({
              ok: true,
              value: { groups: [{ id: 'old', name: 'Legacy', models: [{ id: 'm-old', name: 'Old' }] }] },
            }),
          }
        }
        return undefined
      },
    }
    Object.defineProperty(ctx, 'remote', {
      get: () => { throw new Error('cannot get property "remote" without inject') },
    })
    const launcher = resolveSessionLauncher(ctx) as SessionLauncher
    expect(await launcher.listModels()).toEqual([
      { provider: 'p1', model: 'm1', label: 'Provider One · Model A' },
    ])
    const result = await launcher.launch({
      workspaceId: 'ws-colon', workspaceTitle: 'T', title: 'x', body: '', tags: [],
    })
    expect(result).toEqual({ accepted: true })
    expect(calls).toEqual(['create', 'prompt:s-colon'])
    expect(asked).toContain('remote:models')
    expect(asked).toContain('remote:session')
    expect(asked).not.toContain('remote.models')
    expect(asked).not.toContain('remote.session')
  })

  it('launches through remote.session when the sessions service cannot create (Host >= 0.3 face)', async () => {
    // From Host 0.3 the client `sessions` service retains and borrows
    // sessions but creates none: creation, modelling and prompting live on
    // the `remote.session` namespace. The launcher must resolve there, carry
    // the picked model AND its reasoning effort to selectModel, and queue
    // the prompt — in that order.
    const calls: string[] = []
    const seen: {
      create?: { workspaceId?: string }
      select?: { sessionId: string; provider: string; model: string; reasoningEffort?: string }
      prompt?: { requestId: string; sessionId: string; mode: string; content: readonly { type: string; text: string }[] }
    } = {}
    const remoteSession = {
      create: async (request: { workspaceId?: string }) => {
        calls.push('create')
        seen.create = request
        return { ok: true, value: { sessionId: 's-remote' } }
      },
      selectModel: async (sel: { sessionId: string; provider: string; model: string; reasoningEffort?: string }) => {
        calls.push('selectModel')
        seen.select = sel
        return { ok: true, value: { selected: sel } }
      },
      prompt: async (request: { requestId: string; sessionId: string; mode: string; content: readonly { type: string; text: string }[] }) => {
        calls.push('prompt')
        seen.prompt = request
        return { ok: true, value: { accepted: true } }
      },
    }
    const ctx = {
      get: (name: string): unknown => {
        if (name === 'sessions') return { scope: () => undefined, binding: () => undefined }
        if (name === 'remote.session') return remoteSession
        if (name === 'remote.models') {
          return {
            catalog: async () => ({
              ok: true,
              value: { groups: [{ id: 'p1', name: 'Provider One', models: [{ id: 'm1', name: 'Model A' }] }] },
            }),
          }
        }
        return undefined
      },
    }
    const launcher = resolveSessionLauncher(ctx) as SessionLauncher
    expect(launcher).toBeDefined()
    expect(await launcher.listModels()).toEqual([
      { provider: 'p1', model: 'm1', label: 'Provider One · Model A' },
    ])
    const result = await launcher.launchReanalyze({
      workspaceId: 'ws-9',
      workspaceTitle: 'Alpha',
      ideaId: 'idea-42',
      title: 'T',
      status: 'open',
      tags: [],
      model: { provider: 'p1', model: 'm1', label: 'Provider One · Model A', reasoningEffort: 'low' },
    })
    expect(result).toEqual({ accepted: true })
    expect(calls).toEqual(['create', 'selectModel', 'prompt'])
    expect(seen.create).toEqual({ workspaceId: 'ws-9' })
    expect(seen.select).toEqual({ sessionId: 's-remote', provider: 'p1', model: 'm1', reasoningEffort: 'low' })
    expect(seen.prompt?.sessionId).toBe('s-remote')
    expect(seen.prompt?.mode).toBe('queue')
    expect(seen.prompt?.requestId).toMatch(/^ideas-/)
    expect(seen.prompt?.content[0]?.text).toContain('idea-42')
  })

  it('still prompts through remote.session when its selectModel refuses the model', async () => {
    const prompted: string[] = []
    const remoteSession = {
      create: async () => ({ ok: true, value: { sessionId: 's-remote' } }),
      selectModel: async () => ({ ok: false, error: { code: 'session/model-unavailable' } }),
      prompt: async (request: { sessionId: string }) => {
        prompted.push(request.sessionId)
        return { ok: true, value: { accepted: true } }
      },
    }
    const ctx = {
      get: (name: string): unknown => {
        if (name === 'sessions') return { scope: () => undefined, binding: () => undefined }
        if (name === 'remote.session') return remoteSession
        return undefined
      },
    }
    const launcher = resolveSessionLauncher(ctx) as SessionLauncher
    const result = await launcher.launch({
      workspaceId: 'w', workspaceTitle: 'T', title: 'x', body: '', tags: [],
      model: { provider: 'p1', model: 'm1', label: 'P · M' },
    })
    expect(result).toEqual({ accepted: true })
    expect(prompted).toEqual(['s-remote'])
  })

  it('resolves no launcher when neither face can create and prompt', () => {
    const ctx = {
      get: (name: string): unknown => {
        if (name === 'sessions') return { scope: () => undefined, binding: () => undefined }
        if (name === 'remote.session') return { selectModel: async () => ({ ok: true, value: { selected: {} } }) }
        return undefined
      },
    }
    expect(resolveSessionLauncher(ctx)).toBeUndefined()
  })
})

describe('currentSessionSelectionOf', () => {
  /** Build a minimal session controller exposing the projection faces. */
  const controllerWithProjection = (snapshot: unknown): unknown => ({
    create: async () => 's', scope: () => ({}), sessionOf: () => undefined,
    list: { getSnapshot: () => ({ current: 'session-current' }) },
    binding: () => ({ session: { projections: { faceOf: () => ({ getSnapshot: () => snapshot }) } } }),
  })

  it('reads the pending selection from the session modelSelection projection', () => {
    const selection = currentSessionSelectionOf(controllerWithProjection({
      next: { provider: 'p1', model: 'm-cheap' },
      lastUsed: { provider: 'p1', model: 'm-expensive' },
    }) as Parameters<typeof currentSessionSelectionOf>[0])
    expect(selection).toEqual({ provider: 'p1', model: 'm-cheap' })
  })

  it('falls back to lastUsed when there is no pending selection', () => {
    const selection = currentSessionSelectionOf(controllerWithProjection({
      next: null,
      lastUsed: { provider: 'p1', model: 'm-used', reasoningEffort: 'high' },
    }) as Parameters<typeof currentSessionSelectionOf>[0])
    expect(selection).toEqual({ provider: 'p1', model: 'm-used', reasoningEffort: 'high' })
  })

  it('returns undefined when the projection/session faces are absent or malformed', () => {
    // No list, no binding.
    expect(currentSessionSelectionOf({} as Parameters<typeof currentSessionSelectionOf>[0])).toBeUndefined()
    // Binding present but no session.
    expect(currentSessionSelectionOf({
      list: { getSnapshot: () => ({ current: 'c' }) },
      binding: () => undefined,
    } as unknown as Parameters<typeof currentSessionSelectionOf>[0])).toBeUndefined()
    // Projection snapshot without usable provider/model.
    expect(currentSessionSelectionOf(
      controllerWithProjection({ next: { provider: '' }, lastUsed: null }) as Parameters<typeof currentSessionSelectionOf>[0],
    )).toBeUndefined()
    // Throwing faces degrade to undefined.
    expect(currentSessionSelectionOf({
      list: { getSnapshot: () => { throw new Error('boom') } },
    } as unknown as Parameters<typeof currentSessionSelectionOf>[0])).toBeUndefined()
  })
})

describe('matchSessionSelection', () => {
  const choices = [
    { provider: 'p1', model: 'm1', label: 'Provider One · Model A' },
    { provider: 'p1', model: 'm2', label: 'Provider One · Model B' },
    { provider: 'p2', model: 'm3', label: 'Provider Two · Model C' },
  ]

  it('matches provider+model and carries the reasoning effort', () => {
    expect(matchSessionSelection({ provider: 'p1', model: 'm2', reasoningEffort: 'high' }, choices))
      .toEqual({ provider: 'p1', model: 'm2', label: 'Provider One · Model B', reasoningEffort: 'high' })
  })

  it('returns undefined for an unknown selection (never rolls to the first catalog row)', () => {
    expect(matchSessionSelection(undefined, choices)).toBeUndefined()
    expect(matchSessionSelection({ provider: 'p3', model: 'unknown' }, choices)).toBeUndefined()
    expect(matchSessionSelection({ provider: 'p1', model: 'unknown' }, choices)).toBeUndefined()
  })
})

describe('SessionLauncher.currentModel', () => {
  it('exposes the current host session model selection on the launcher', async () => {
    const controller = {
      create: async (): Promise<string> => 's', scope: () => ({}), sessionOf: () => ({}),
      list: { getSnapshot: () => ({ current: 'session-current' }) },
      binding: () => ({ session: { projections: { faceOf: () => ({ getSnapshot: () => ({
        next: null,
        lastUsed: { provider: 'deepseek', model: 'deepseek-v3' },
      }) }) } } }),
    }
    const launcher = resolveSessionLauncher({ get: () => controller }) as SessionLauncher
    await expect(launcher.currentModel()).resolves.toEqual({ provider: 'deepseek', model: 'deepseek-v3' })
  })

  it('resolves to undefined when no session projection exists', async () => {
    const controller = { create: async (): Promise<string> => 's', scope: () => ({}), sessionOf: () => ({}) }
    const launcher = resolveSessionLauncher({ get: () => controller }) as SessionLauncher
    await expect(launcher.currentModel()).resolves.toBeUndefined()
  })
})
