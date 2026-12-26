/**
 * Settings surface for the plugin: a section in the DSH Settings modal,
 * registered through the shell's `settings.section` slot, reading and writing
 * the `ideas` settings namespace through the plugin's OWN fenced
 * /api/ideas/config route (the DSH settings RPC domain serves only
 * allowlisted namespaces to configuration clients - the Side card precedent).
 *
 * Three jobs, one install function:
 *  - applyTagChipRows runs on every IdeasClient config change and pushes the
 *    `tagRows` row budget onto the document (--dsh-ideas-tag-rows), which
 *    the tag-zone rule reads through calc();
 *  - the Display and About tabs render the plugin's own copy of its options
 *    and its metadata;
 *  - registerIdeasSettingsSection contributes the nav row + page when the
 *    shell exposes the slots contract; a shell without it still gets the
 *    style wiring (never throws - the GUI must survive this plugin).
 *
 * The Backup tab (`client/backup-panel.tsx`) drives its OWN Host
 * routes rather than the settings port, so a deployment whose settings service
 * is unavailable still gets snapshots, restore and the portable export: only
 * the display options above degrade to the spelled defaults.
 *
 * Copy discipline: every option carries an explicit title AND a description
 * stating what it changes, its range/default and when it applies; failures
 * render inline instead of silently reverting. Controls commit immediately
 * (selects and toggle switches), except the number row which stages its draft
 * and commits on blur/Enter so typing never writes per keystroke.
 */

import { useEffect, useState, type ChangeEvent, type KeyboardEvent, type ReactNode } from 'react'
import type { IdeasClient } from './ideas-client.ts'
import {
  clampColumnMaxWidth,
  clampColumnMinWidth,
  clampTagRows,
  clampStaleAfterDays,
  COLUMN_MAX_WIDTH_RANGE,
  COLUMN_MIN_WIDTH_RANGE,
  IDEAS_DENSITIES,
  IDEAS_LANGUAGES,
  IDEAS_OPEN_ORDERINGS,
  IDEAS_RUN_PERMISSIONS,
  IDEAS_TABS,
  sanitizeSettings,
  STALE_AFTER_DAYS_RANGE,
  TAG_ROWS_MAX,
  TAG_ROWS_MIN,
  type IdeasSettingsPatch,
} from '../protocol.ts'
import { classes } from './style.ts'
import { t } from './locales.ts'
import { AboutPanel } from './about-panel.tsx'
import { BackupPanel } from './backup-panel.tsx'
import { SyncPanel } from './sync-panel.tsx'
import { SettingsRow } from './settings-row.tsx'
import { configureSettingsShortcut, readSettingsShortcutAria } from './settings-navigation.ts'

/** One tab in the settings section. */
export type SettingsTab = 'display' | 'backup' | 'about'

/**
 * Build-time constant: tsdown inlines the package.json version here (see the
 * `define` block in tsdown.config.ts), so the About tab cannot drift away from
 * the published package again. It used to carry a hand-written literal and did:
 * the published 0.7.6 announced itself as 0.5.0 in the settings panel.
 */
declare const __IDEAS_PLUGIN_VERSION__: string

/**
 * Plugin metadata for the About section. `version` is injected from
 * package.json at build time — never spelled out here. The typeof guard keeps
 * the module importable where no bundler ran (a bare vitest pass, a plain
 * typecheck); only a real bundle ever prints the fallback.
 */
export const PLUGIN_METADATA = {
  repositoryUrl: 'https://github.com/EiffelBS/dsh-plugin-ideas-manager',
  version: typeof __IDEAS_PLUGIN_VERSION__ === 'string' ? __IDEAS_PLUGIN_VERSION__ : 'unreleased',
  license: 'MIT',
  compatibleVersions: '>=0.1.5-rc.1',
} as const

/**
 * Nav-rail glyph of the Ideas settings section, contributed through
 * `settings.section.icon` (DSH >= 0.2.2).
 *
 * Two jobs, one component: the shell gets a mark that belongs to this plugin
 * instead of the generic gear fallback, and the gear in the board header gets
 * a language-free way to find OUR nav row — the marker below is the only DOM
 * node it can attribute to this plugin inside the shell-owned row. The shell
 * stamps no per-section identifier, so without the marker the row is only
 * findable by its localized label.
 * @param props - the shell's icon share: square edge and selection state.
 * @returns the decorative ideas glyph.
 */
export function IdeasSettingsIcon({ size = 16 }: { size?: number; active?: boolean }) {
  return (
    <svg
      data-dsh-ideas-settings-icon=""
      viewBox="0 0 16 16"
      width={size}
      height={size}
      fill="none"
      stroke="currentColor"
      strokeWidth="1.3"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="M8 1.5a4.3 4.3 0 0 0-2.1 8c.5.3.8.8.8 1.4v.6h2.6v-.6c0-.6.3-1.1.8-1.4A4.3 4.3 0 0 0 8 1.5Z" />
      <path d="M6.6 13h2.8M6.9 14.5h2.2" />
    </svg>
  )
}

/** Structural face of the shell slot registry (no ui-slots dependency). */
export interface SettingsSlotsFace {
  inject(name: string, factory: () => unknown): () => void
  register(options: unknown, component: unknown): () => void
}

/** Structural face of a cordis client context carrying the slots registry. */
interface SlotsCarrier {
  slots?: SettingsSlotsFace
}

/**
 * Push the tag-filter row budget (settings option `tagRows`, 1..5) onto the
 * document as --dsh-ideas-tag-rows; the tag-zone rule reads it through
 * calc(). Idempotent and clamped, so a corrupt wire can never break layout.
 */
export function applyTagChipRows(rows: number): void {
  if (typeof document === 'undefined') return
  document.documentElement.style.setProperty('--dsh-ideas-tag-rows', String(clampTagRows(rows)))
}

/** Props injected by the registration (the shell adds its own runtime props). */
export interface IdeasSettingsSectionProps {
  client: IdeasClient
  /** Shell runtime props (ignored - the page renders the plugin's own copy). */
  [key: string]: unknown
}

/**
 * One numeric option row (column-width bounds): title + description on
 * the left, a clamped number input on the right that stages its draft and
 * commits on blur/Enter — the same discipline as the tagRows row, so typing
 * never writes per keystroke and a failed save reverts to the stored value.
 */
function NumberRow({ field, title, desc, value, min, max, clamp, disabled, onSave }: {
  field: 'columnMinWidth' | 'columnMaxWidth' | 'staleAfterDays'
  title: string
  desc: string
  value: number
  min: number
  max: number
  clamp: (value: unknown) => number
  disabled: boolean
  onSave: (patch: IdeasSettingsPatch) => void
}): ReactNode {
  const [draft, setDraft] = useState<string | undefined>(undefined)
  const commit = (): void => {
    if (draft === undefined) return
    const text = draft.trim()
    setDraft(undefined)
    if (text === '') return
    const parsed = Number(text)
    if (!Number.isFinite(parsed)) return
    const clamped = clamp(parsed)
    if (clamped === value) return
    onSave({ [field]: clamped } as IdeasSettingsPatch)
  }
  const onKeyDown = (event: KeyboardEvent<HTMLInputElement>): void => {
    if (event.key !== 'Enter') return
    event.preventDefault()
    commit()
  }
  return (
    <SettingsRow
      title={title}
      desc={desc}
      control={(
        <input
          className={classes.settingsNumber}
          type="number"
          inputMode="numeric"
          min={min}
          max={max}
          step={1}
          value={draft ?? String(value)}
          disabled={disabled}
          aria-label={title}
          onChange={(event: ChangeEvent<HTMLInputElement>) => { setDraft(event.target.value) }}
          onBlur={commit}
          onKeyDown={onKeyDown}
        />
      )}
    />
  )
}

/** The section page: heading, tabs, status lines, and the option rows. */
export function IdeasSettingsSection({ client }: IdeasSettingsSectionProps) {
  // Re-render on every client change (config, save state, errors): the shell
  // keeps the section mounted while the modal is open.
  const [, bump] = useState(0)
  useEffect(() => client.subscribe(() => { bump(count => count + 1) }), [client])
  const [activeTab, setActiveTab] = useState<SettingsTab>('display')
  // Number-row draft: typing does not write per keystroke; commit on
  // blur/Enter and clear the draft on every outcome - a failed save then
  // shows the STORED value again (free revert) plus the inline error.
  const [draft, setDraft] = useState<string | undefined>(undefined)
  const raw = client.config
  const view = { ...raw, value: sanitizeSettings(raw.value) }
  const value = view.value
  const disabled = !view.available || client.configPending

  const commitRows = (): void => {
    if (draft === undefined) return
    const text = draft.trim()
    setDraft(undefined)
    if (text === '') return
    const parsed = Number(text)
    if (!Number.isFinite(parsed)) return
    const clamped = clampTagRows(parsed)
    if (clamped === value.tagRows) return
    void client.saveConfig({ tagRows: clamped })
  }
  const onKeyDown = (event: KeyboardEvent<HTMLInputElement>): void => {
    if (event.key !== 'Enter') return
    event.preventDefault()
    commitRows()
  }
  const save = (patch: IdeasSettingsPatch): void => { void client.saveConfig(patch) }
  const errorText = (): string | undefined => {
    const code = client.configError
    if (code === undefined) return undefined
    if (code === 'settings-conflict') return t('settings.conflict')
    if (code === 'settings-unavailable') return t('settings.unavailable')
    return `${t('settings.saveFailed')}${code}`
  }
  const error = errorText()
  const tabLabels: Record<(typeof IDEAS_TABS)[number], string> = {
    overview: t('tab.overview'),
    priorities: t('tab.priorities'),
    delivered: t('tab.delivered'),
    health: t('tab.health'),
  }
  const densityLabels: Record<(typeof IDEAS_DENSITIES)[number], string> = {
    comfortable: t('settings.densityComfortable'),
    compact: t('settings.densityCompact'),
  }
  // Endonym labels: a language picker stays readable whatever it renders in.
  const languageLabels: Record<(typeof IDEAS_LANGUAGES)[number], string> = {
    auto: t('settings.languageAuto'),
    en: t('settings.languageEn'),
    fr: t('settings.languageFr'),
    zh: t('settings.languageZh'),
  }
  const openOrderingLabels: Record<(typeof IDEAS_OPEN_ORDERINGS)[number], string> = {
    createdAt: t('settings.openOrderingCreatedAt'),
    createdAtDesc: t('settings.openOrderingCreatedAtDesc'),
    rank: t('settings.openOrderingRank'),
  }
  // The preset ids are the vocabulary the Host itself prints in /permission, so
  // they stay verbatim in every language rather than being translated away.
  const runPermissionLabels: Record<(typeof IDEAS_RUN_PERMISSIONS)[number], string> = {
    'read-only': 'read-only',
    'workspace-write': 'workspace-write',
    'danger-full-access': 'danger-full-access',
  }

  return (
    <section className={classes.settingsSection} data-dsh-ideas-settings="">
      <h3 className={classes.settingsTitle}>{t('settings.title')}</h3>
      <p className={classes.settingsIntro}>{t('settings.intro')}</p>
      {error !== undefined && <span className={classes.settingsError}>{error}</span>}
      {!view.available && <span className={classes.settingsNote}>{t('settings.unavailable')}</span>}
      {view.available && draft === undefined && client.configPending && (
        <span className={classes.settingsNote}>{t('settings.loading')}</span>
      )}

      <nav className={classes.tabs} role="tablist" aria-label={t('about.tabs')}>
        <button
          role="tab"
          aria-selected={activeTab === 'display'}
          className={activeTab === 'display' ? classes.tabActive : classes.tab}
          onClick={() => setActiveTab('display')}
        >
          {t('about.tabDisplay')}
        </button>
        <button
          role="tab"
          aria-selected={activeTab === 'backup'}
          className={activeTab === 'backup' ? classes.tabActive : classes.tab}
          onClick={() => setActiveTab('backup')}
        >
          {t('about.tabBackup')}
        </button>
        <button
          role="tab"
          aria-selected={activeTab === 'about'}
          className={activeTab === 'about' ? classes.tabActive : classes.tab}
          onClick={() => setActiveTab('about')}
        >
          {t('about.tabAbout')}
        </button>
      </nav>

      {activeTab === 'display' && (
        <>
          <div className={classes.settingsCard}>
            <div className={classes.settingsGroup}>{t('settings.group')}</div>
            <SettingsRow
              title={t('settings.tagRows')}
              desc={t('settings.tagRowsDesc')}
              control={(
                <input
                  className={classes.settingsNumber}
                  type="number"
                  inputMode="numeric"
                  min={TAG_ROWS_MIN}
                  max={TAG_ROWS_MAX}
                  step={1}
                  value={draft ?? String(value.tagRows)}
                  disabled={disabled}
                  aria-label={t('settings.tagRows')}
                  onChange={(event: ChangeEvent<HTMLInputElement>) => { setDraft(event.target.value) }}
                  onBlur={commitRows}
                  onKeyDown={onKeyDown}
                />
              )}
            />
            <SettingsRow
              title={t('settings.cardDensity')}
              desc={t('settings.cardDensityDesc')}
              control={(
                <select
                  className={classes.settingsSelect}
                  value={value.cardDensity}
                  disabled={disabled}
                  aria-label={t('settings.cardDensity')}
                  onChange={event => { save({ cardDensity: event.target.value as typeof value.cardDensity }) }}
                >
                  {IDEAS_DENSITIES.map(density => (
                    <option key={density} value={density}>{densityLabels[density]}</option>
                  ))}
                </select>
              )}
            />
            <SettingsRow
              title={t('settings.language')}
              desc={t('settings.languageDesc')}
              control={(
                <select
                  className={classes.settingsSelect}
                  value={value.language}
                  disabled={disabled}
                  aria-label={t('settings.language')}
                  onChange={event => { save({ language: event.target.value as typeof value.language }) }}
                >
                  {IDEAS_LANGUAGES.map(language => (
                    <option key={language} value={language}>{languageLabels[language]}</option>
                  ))}
                </select>
              )}
            />
            <SettingsRow
              title={t('settings.directRunPermission')}
              desc={t('settings.directRunPermissionDesc')}
              control={(
                <select
                  className={classes.settingsSelect}
                  value={value.directRunPermission}
                  disabled={disabled}
                  aria-label={t('settings.directRunPermission')}
                  onChange={event => { save({ directRunPermission: event.target.value as typeof value.directRunPermission }) }}
                >
                  {IDEAS_RUN_PERMISSIONS.map(permission => (
                    <option key={permission} value={permission}>{runPermissionLabels[permission]}</option>
                  ))}
                </select>
              )}
            />
            <SettingsRow
              title={t('settings.renderMarkdown')}
              desc={t('settings.renderMarkdownDesc')}
              controlOnTitle
              control={(
                <input
                  className={classes.settingsToggle}
                  type="checkbox"
                  checked={value.renderMarkdown}
                  disabled={disabled}
                  aria-label={t('settings.renderMarkdown')}
                  onChange={event => { save({ renderMarkdown: event.target.checked }) }}
                />
              )}
            />
            <NumberRow
              field="columnMinWidth"
              title={t('settings.columnMinWidth')}
              desc={t('settings.columnMinWidthDesc')}
              value={value.columnMinWidth}
              min={COLUMN_MIN_WIDTH_RANGE.min}
              max={COLUMN_MIN_WIDTH_RANGE.max}
              clamp={clampColumnMinWidth}
              disabled={disabled}
              onSave={save}
            />
            <NumberRow
              field="columnMaxWidth"
              title={t('settings.columnMaxWidth')}
              desc={t('settings.columnMaxWidthDesc')}
              value={value.columnMaxWidth}
              min={COLUMN_MAX_WIDTH_RANGE.min}
              max={COLUMN_MAX_WIDTH_RANGE.max}
              clamp={clampColumnMaxWidth}
              disabled={disabled}
              onSave={save}
            />
            {/* The staleness marker is a VIEW option, so it sits with
                the other display numbers rather than with the behaviour
                toggles: nothing it does is stored on an idea. */}
            <NumberRow
              field="staleAfterDays"
              title={t('settings.staleAfterDays')}
              desc={t('settings.staleAfterDaysDesc')}
              value={value.staleAfterDays}
              min={STALE_AFTER_DAYS_RANGE.min}
              max={STALE_AFTER_DAYS_RANGE.max}
              clamp={clampStaleAfterDays}
              disabled={disabled}
              onSave={save}
            />
          </div>

          <div className={classes.settingsCard}>
            <div className={classes.settingsGroup}>{t('settings.groupBehavior')}</div>
            {/* The backend switch first: it decides whether a launch uses a
                TaskBoard card at all, which is the premise of the direct-launch
                permission further up the Display card. */}
            <SettingsRow
              title={t('settings.useTaskBoard')}
              desc={t('settings.useTaskBoardDesc')}
              controlOnTitle
              control={(
                <input
                  className={classes.settingsToggle}
                  type="checkbox"
                  checked={value.useTaskBoard}
                  disabled={disabled}
                  aria-label={t('settings.useTaskBoard')}
                  onChange={event => { save({ useTaskBoard: event.target.checked }) }}
                />
              )}
            />
            <SettingsRow
              title={t('settings.defaultTab')}
              desc={t('settings.defaultTabDesc')}
              control={(
                <select
                  className={classes.settingsSelect}
                  value={value.defaultTab}
                  disabled={disabled}
                  aria-label={t('settings.defaultTab')}
                  onChange={event => { save({ defaultTab: event.target.value as typeof value.defaultTab }) }}
                >
                  {IDEAS_TABS.map(tab => (
                    <option key={tab} value={tab}>{tabLabels[tab]}</option>
                  ))}
                </select>
              )}
            />
            <SettingsRow
              title={t('settings.openOrdering')}
              desc={t('settings.openOrderingDesc')}
              control={(
                <select
                  className={classes.settingsSelect}
                  value={value.openOrdering}
                  disabled={disabled}
                  aria-label={t('settings.openOrdering')}
                  onChange={event => { save({ openOrdering: event.target.value as typeof value.openOrdering }) }}
                >
                  {IDEAS_OPEN_ORDERINGS.map(ordering => (
                    <option key={ordering} value={ordering}>{openOrderingLabels[ordering]}</option>
                  ))}
                </select>
              )}
            />
            <SettingsRow
              title={t('settings.runningFirst')}
              desc={t('settings.runningFirstDesc')}
              controlOnTitle
              control={(
                <input
                  className={classes.settingsToggle}
                  type="checkbox"
                  checked={value.runningFirst}
                  disabled={disabled}
                  aria-label={t('settings.runningFirst')}
                  onChange={event => { save({ runningFirst: event.target.checked }) }}
                />
              )}
            />
            <SettingsRow
              title={t('settings.rememberScope')}
              desc={t('settings.rememberScopeDesc')}
              controlOnTitle
              control={(
                <input
                  className={classes.settingsToggle}
                  type="checkbox"
                  checked={value.rememberWorkspaceScope}
                  disabled={disabled}
                  aria-label={t('settings.rememberScope')}
                  onChange={event => { save({ rememberWorkspaceScope: event.target.checked }) }}
                />
              )}
            />
            <SettingsRow
              title={t('settings.confirmLifecycle')}
              desc={t('settings.confirmLifecycleDesc')}
              controlOnTitle
              control={(
                <input
                  className={classes.settingsToggle}
                  type="checkbox"
                  checked={value.confirmLifecycle}
                  disabled={disabled}
                  aria-label={t('settings.confirmLifecycle')}
                  onChange={event => { save({ confirmLifecycle: event.target.checked }) }}
                />
              )}
            />
            <SettingsRow
              title={t('settings.hideDeclined')}
              desc={t('settings.hideDeclinedDesc')}
              controlOnTitle
              control={(
                <input
                  className={classes.settingsToggle}
                  type="checkbox"
                  checked={value.hideDeclinedColumn}
                  disabled={disabled}
                  aria-label={t('settings.hideDeclined')}
                  onChange={event => { save({ hideDeclinedColumn: event.target.checked }) }}
                />
              )}
            />
          </div>
        </>
      )}

      {activeTab === 'backup' && (
        <>
          <BackupPanel client={client} />
          <SyncPanel client={client} />
        </>
      )}

      {activeTab === 'about' && (
        <div className={classes.aboutPanel}>
          <AboutPanel
            repositoryUrl={PLUGIN_METADATA.repositoryUrl}
            version={PLUGIN_METADATA.version}
            license={PLUGIN_METADATA.license}
            compatibleVersions={PLUGIN_METADATA.compatibleVersions}
            starUrl={PLUGIN_METADATA.repositoryUrl}
            onCheckUpdate={() => {
              window.open(`${PLUGIN_METADATA.repositoryUrl}/releases`, '_blank', 'noopener,noreferrer')
            }}
          />
        </div>
      )}
    </section>
  )
}

/**
 * Install the settings glue: wire `tagRows` from the client's config onto the
 * document (a settings write updates the open board live) and register the
 * Settings-modal section when the shell exposes the slots contract. A context
 * without slots still gets the style wiring. Returns the combined disposer.
 */
export function registerIdeasSettingsSection(ctx: unknown, client: IdeasClient): () => void {
  const applyStyle = (): void => { applyTagChipRows(client.config.value.tagRows) }
  applyStyle()
  const offStyle = client.subscribe(applyStyle)
  // The gear finds the Settings entry through the live shortcut catalog; the
  // reader is wired once here and read at click time, so a rebound key follows
  // the user. A deployment without the service falls back to the labels.
  const offShortcut = configureSettingsShortcut(() => readSettingsShortcutAria(ctx))
  let offSection: (() => void) | undefined
  let offIcon: (() => void) | undefined
  let offRow: (() => void) | undefined
  try {
    // The extraction itself is inside the try: an undeclared cordis service
    // getter THROWS ("cannot get property without inject") instead of
    // returning undefined, and this helper must never propagate.
    const slots = (ctx as SlotsCarrier | null | undefined)?.slots
    if (slots !== undefined && typeof slots.inject === 'function' && typeof slots.register === 'function') {
      offSection = slots.inject('settings.section', () => slots.register({
        name: 'settings.section',
        id: 'ideas',
        // 60, not 200: the Settings nav rail has no overflow while the panel is
        // capped at 800px (~16 fully visible 44px rows), so a last-in-order row
        // lands below the fold once the roster reaches ~18 sections (reproduced
        // live: Ideas was the only hidden row). 60 sits in the free band between
        // mcp-manager (50) and better-sidebar (100) -> row ~11, always visible.
        order: 60,
        label: () => t('settings.nav'),
        inject: () => ({ client }),
      }, IdeasSettingsSection))
      // Nav-row glyph (DSH >= 0.2.2). On an older shell the slot is never
      // declared and the inject controller simply waits, so this costs an old
      // deployment nothing; the gear's label fallback still finds the row.
      offIcon = slots.inject('settings.section.icon', () => slots.register({
        name: 'settings.section.icon',
        id: 'ideas',
      }, IdeasSettingsIcon))
      // The plugin page's own settings page (DSH >= 0.4.0-rc.1). The slot
      // exists only while that page is available, so an older Host (or a
      // profile without the Plugins page) simply never calls the factory
      // above. Registering the row config explicitly keeps the plugin page
      // working if the global Settings surface ever goes away; it also
      // replaces the plugin manager's automatic claim of the `settings.section`
      // entry above, which would otherwise show the same page twice on one
      // row. The key is the bundle package name plus the row id declared in
      // cordis.patch.yml (`ui-ideas`).
      try {
        offRow = slots.inject('plugins.row.config', () => slots.register({
          name: 'plugins.row.config',
          key: 'dsh-plugin-ideas-manager#ui-ideas',
          inject: () => ({ client }),
        }, IdeasSettingsSection))
      } catch (error) {
        console.error('[dsh-plugin-ideas-manager] plugin page settings registration failed', error)
      }
    }
  } catch (error) {
    // A shell whose contract moved must not take the GUI down.
    console.error('[dsh-plugin-ideas-manager] settings section registration failed', error)
  }
  return () => {
    offStyle()
    offSection?.()
    offIcon?.()
    offRow?.()
    offShortcut()
  }
}
