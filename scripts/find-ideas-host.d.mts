/**
 * Types for the external-agent Host discovery script. The script itself
 * stays plain `.mjs` so an agent of any harness can run it with bare
 * `node`, before any build.
 */

export interface NetstatListener {
  port: number
  pid: number
}

export declare function parseNetstatListeners(text: string): NetstatListener[]
export declare function parseTasklist(text: string): Map<number, string>
export declare function candidatePorts(listeners: NetstatListener[], imageByPid: Map<number, string>, cap?: number): number[]
export declare function envCandidate(env: Record<string, string | undefined>): string | undefined
export declare function classifyProbe(status: number): 'web-markers-accepted' | 'desktop-gate' | 'ideas-fence' | 'not-ideas'
export declare function ledgerPathOf(env: Record<string, string | undefined>, home: string): string
export declare function bridgeFilePathsOf(env: Record<string, string | undefined>, home: string): { infoPath: string; tokenPath: string }
export declare function parseBridgeInfo(text: string): { port: number; url: string } | undefined
export declare function handoffText(input: { url: string; transport: string; ledgerPath: string; tokenPath?: string }): string
