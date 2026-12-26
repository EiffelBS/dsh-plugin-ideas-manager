/**
 * Ideas board stylesheet (plain CSS, injected once per page) and the class
 * map consumed by the sidebar core and the React board. Scoped by the
 * plugin's own data attributes so nothing leaks into the rest of the GUI;
 * colors ride the dsh --dsw-* tokens so the board follows the active theme
 * (light/dark and skins).
 */

/** Stable style-tag identity (one tag per page, idempotent). */
const STYLE_TAG_ID = 'dsh-plugin-ideas-manager/style'

/** The whole stylesheet (exported for the health test: balance + parse checks). */
export const CSS_TEXT = `/* --- theme fallback palette --- */
/*
 * Theme fallback palette. The shell always provides the --dsw-alias-* tokens,
 * but a skin-center skin may only redefine a subset — and a background-enabled
 * skin defines them as semi-transparent rgba that resolves to see-through
 * (alpha 0 when --dsw-skin-scrim is 0), which a var() fallback never fixes
 * because the token exists. These hard values mirror the shell's own boot
 * palette (light/dark switched the same way the shell does) and live on body
 * — not on the plugin container — so the sidebar entry, the board takeover and
 * the fixed modals all inherit them regardless of where they are mounted.
 */
body {
  --dsh-ideas-fb-bg: #ffffff;
  --dsh-ideas-fb-layer1: #f2f3f5;
  --dsh-ideas-fb-layer2: #e9eaed;
  --dsh-ideas-fb-layer3: #e0e2e5;
  --dsh-ideas-fb-border: #d3d6da;
  --dsh-ideas-fb-fg: #0f1115;
  --dsh-ideas-fb-fg-soft: #61666b;
  --dsh-ideas-fb-accent: #0f6fbe;
  --dsh-ideas-fb-accent-fg: #ffffff;
  --dsh-ideas-fb-danger: #d04a4a;
  /* Chart palette: deliberately independent from skin tokens. A skin may map
     a semantic accent to black or to its own background; a graph must remain
     readable in every theme. */
  --dsh-ideas-chart-blue: #2563eb;
  --dsh-ideas-chart-purple: #7c3aed;
  --dsh-ideas-chart-green: #16a34a;
  --dsh-ideas-chart-amber: #d97706;
  --dsh-ideas-chart-red: #dc2626;
  --dsh-ideas-chart-track: #e9eaed;
  /* Relation chips: one hue per edge KIND, so a glance separates
     "adjacent" from "waits for" from "is waited for". Colour is a second channel
     only — the glyphs (↔ / → / ←) and the editor's labels carry the meaning on
     their own, so the board stays readable without it. */
  --dsh-ideas-relation-related: #16a34a;
  --dsh-ideas-relation-blocks: #b45309;
  --dsh-ideas-relation-blocked: #d04a4a;
  /* Launch affordance: the one GREEN action — it starts the work,
     while every other card action only moves the card. A lighter green on the
     dark theme so the triangle keeps its contrast on dark cards. */
  --dsh-ideas-run: #16a34a;
}

body[data-ds-dark-theme] {
  --dsh-ideas-fb-bg: #151517;
  --dsh-ideas-fb-layer1: #1c1c1f;
  --dsh-ideas-fb-layer2: #232327;
  --dsh-ideas-fb-layer3: #2a2a2f;
  --dsh-ideas-fb-border: #3a3a40;
  --dsh-ideas-fb-fg: #f9fafb;
  --dsh-ideas-fb-fg-soft: #cfd3d6;
  --dsh-ideas-fb-accent: #3b82f6;
  --dsh-ideas-fb-accent-fg: #0f1115;
  --dsh-ideas-fb-danger: #e5484d;
  --dsh-ideas-chart-blue: #60a5fa;
  --dsh-ideas-chart-purple: #c084fc;
  --dsh-ideas-chart-green: #4ade80;
  --dsh-ideas-chart-amber: #fbbf24;
  --dsh-ideas-chart-red: #f87171;
  --dsh-ideas-chart-track: #2a2a2f;
  --dsh-ideas-relation-related: #34d399;
  --dsh-ideas-relation-blocks: #fbbf24;
  --dsh-ideas-relation-blocked: #f87171;
  --dsh-ideas-run: #34d399;
}

/* --- board panel container (the shell mounts it in the keyed main slot) --- */

/* The layout hands a main-slot occupant the whole center column, so the panel
   only fills it and carries the surface. */
[data-dsh-ideas-view] {
  box-sizing: border-box;
  display: flex;
  flex-direction: column;
  width: 100%;
  min-width: 0;
  height: 100%;
  min-height: 0;
  /* The skin token on top (a background-enabled skin defines every
     --dsw-alias-bg-* token as semi-transparent rgba, so the var() fallback
     never fires), the fixed fallback base underneath. The base stays
     translucent (50 %) so a wallpaper-owning skin keeps its look through
     the panel while the opaque fallback palette keeps text readable. The
     board child is transparent — this container alone carries the surface. */
  background:
    linear-gradient(var(--dsw-alias-bg-base, transparent), var(--dsw-alias-bg-base, transparent)),
    color-mix(in srgb, var(--dsh-ideas-fb-bg) 50%, transparent);
}

.dsh-ideas-board {
  display: flex;
  flex-direction: column;
  box-sizing: border-box;
  height: 100%;
  min-width: 0;
  min-height: 0;
  padding: 14px 16px 16px;
  gap: 12px;
  /* The container [data-dsh-ideas-view] already carries the surface; the
     board itself stays transparent so its background cannot stack an extra
     opaque layer on top (which would kill the panel translucency). */
  background: transparent;
  color: var(--dsw-alias-label-primary, var(--dsh-ideas-fb-fg));
  font-family: var(--dsw-font-family);
}

.dsh-ideas-board-header {
  display: flex;
  align-items: center;
  gap: 10px;
  flex: none;
}

.dsh-ideas-board-title {
  margin: 0;
  font-size: 16px;
  font-weight: 700;
  color: var(--dsw-alias-label-primary, var(--dsh-ideas-fb-fg));
  white-space: nowrap;
}

/* Rest-state surface for the "back to chat" button. The compound selector
   outranks the plain .dsh-ideas-ghost-button rule below it, so the button
   never looks like bare text under a skin (same issue the "New idea"
   button had). */
.dsh-ideas-ghost-button.dsh-ideas-back-button {
  /* Skin voile over the opaque base (same pattern as the card action
     pills), so the button follows the active skin yet always has a
     visible surface. */
  background:
    linear-gradient(var(--dsw-alias-interactive-bg-active, transparent), var(--dsw-alias-interactive-bg-active, transparent)),
    var(--dsh-ideas-fb-layer2);
  color: var(--dsw-alias-label-primary, var(--dsh-ideas-fb-fg));
  border-radius: 8px;
}

.dsh-ideas-ghost-button.dsh-ideas-back-button:hover {
  background:
    linear-gradient(var(--dsw-alias-interactive-bg-active, transparent), var(--dsw-alias-interactive-bg-active, transparent)),
    var(--dsh-ideas-fb-layer3);
}

.dsh-ideas-detail-meta {
  font-size: 12px;
  color: var(--dsw-alias-label-tertiary, var(--dsh-ideas-fb-fg-soft));
  white-space: nowrap;
}

.dsh-ideas-search {
  width: 200px;
  padding: 6px 10px;
  border-radius: 8px;
  border: 1px solid var(--dsw-alias-border-l3, var(--dsh-ideas-fb-border));
  background: var(--dsw-alias-bg-layer-1, var(--dsh-ideas-fb-layer1));
  color: var(--dsw-alias-label-primary, var(--dsh-ideas-fb-fg));
  font-size: 13px;
}

/* Board header workspace scope selector (compact, fixed width so the header
   does not reflow when the selection label changes). The auto left margin
   keeps the whole right cluster (scope + search + actions) at the right edge
   on both tabs, like the SSH panel header. */
.dsh-ideas-workspace-select {
  box-sizing: border-box;
  width: 170px;
  max-width: 170px;
  margin-left: auto;
  padding: 6px 8px;
  border-radius: 8px;
  border: 1px solid var(--dsw-alias-border-l3, var(--dsh-ideas-fb-border));
  background: var(--dsw-alias-bg-layer-1, var(--dsh-ideas-fb-layer1));
  color: var(--dsw-alias-label-primary, var(--dsh-ideas-fb-fg));
  font-size: 13px;
  font-family: inherit;
  cursor: pointer;
  flex: none;
  white-space: nowrap;
  text-overflow: ellipsis;
}

/* Deep-link jump: "Go to idea" sits in the header's right cluster
   next to the scope selector. A compact text field — NOT a second search box:
   it takes a reference (#42) and jumps, it does not narrow. */
.dsh-ideas-jump {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  flex: none;
}

.dsh-ideas-jump-input {
  box-sizing: border-box;
  width: 92px;
  padding: 6px 8px;
  border-radius: 8px;
  border: 1px solid var(--dsw-alias-border-l3, var(--dsh-ideas-fb-border));
  background: var(--dsw-alias-bg-layer-1, var(--dsh-ideas-fb-layer1));
  color: var(--dsw-alias-label-primary, var(--dsh-ideas-fb-fg));
  font-size: 13px;
  font-family: inherit;
}

.dsh-ideas-jump-go {
  flex: none;
  white-space: nowrap;
}

/* Raw/MD description view toggle (segmented pair in the board header). */
.dsh-ideas-md-toggle {
  display: inline-flex;
  align-items: center;
  gap: 2px;
  padding: 2px;
  border-radius: 8px;
  background: var(--dsw-alias-bg-layer-1, var(--dsh-ideas-fb-layer1));
  border: 1px solid var(--dsw-alias-border-l3, var(--dsh-ideas-fb-border));
  flex: none;
}

.dsh-ideas-md-toggle-button,
.dsh-ideas-md-toggle-active {
  padding: 3px 10px;
  border: none;
  border-radius: 6px;
  font-size: 12px;
  cursor: pointer;
  background: transparent;
  color: var(--dsw-alias-label-secondary, var(--dsh-ideas-fb-fg-soft));
}

.dsh-ideas-md-toggle-active {
  background: var(--dsw-alias-interactive-bg-active, var(--dsh-ideas-fb-layer2));
  color: var(--dsw-alias-label-primary, var(--dsh-ideas-fb-fg));
  font-weight: 600;
}

/* Level comboboxes (value/effort) share the input look. */
.dsh-ideas-select {
  box-sizing: border-box;
  width: 100%;
  padding: 8px 10px;
  border-radius: 8px;
  border: 1px solid var(--dsw-alias-border-l3, var(--dsh-ideas-fb-border));
  background: var(--dsw-alias-bg-layer-1, var(--dsh-ideas-fb-layer1));
  color: var(--dsw-alias-label-primary, var(--dsh-ideas-fb-fg));
  font-size: 13px;
  font-family: inherit;
  cursor: pointer;
}

/* Modal preview: rendered markdown of the draft description, in a read-only
   box matching the textarea footprint — same fixed start height as the raw
   description textarea (toggling raw/MD never reflows the modal), same
   vertical resize grip, and a height cap so the modal never drowns under an
   over-grown box (overflow scrolls once the box is dragged taller). */
.dsh-ideas-preview {
  box-sizing: border-box;
  width: 100%;
  min-height: 90px;
  resize: vertical;
  overflow-y: auto;
  padding: 8px 10px;
  border-radius: 8px;
  border: 1px solid var(--dsw-alias-border-l3, var(--dsh-ideas-fb-border));
  background: var(--dsw-alias-bg-layer-1, var(--dsh-ideas-fb-layer1));
  color: var(--dsw-alias-label-primary, var(--dsh-ideas-fb-fg));
  font-size: 13px;
}

/* Shared sizing of the DESCRIPTION editor in both views: a fixed COMPACT
   start height (~1.5x the 90px base start, so the modal keeps its buttons
   visible) that the author can grow with the vertical grip or scroll
   internally, capped so an over-grown box never pushes the actions away.
   field-sizing: fixed pins the height against content-driven auto-grow
   (Chromium field-sizing), which is what stretched the raw textarea to the
   full modal height on some skins. The rationale/follow-up textareas stay on
   the base rule below and are NOT affected. */
.dsh-ideas-body-textarea,
.dsh-ideas-preview {
  height: 140px;
  max-height: 45vh;
  field-sizing: fixed;
}

.dsh-ideas-field-row-between {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}

.dsh-ideas-primary-button,
.dsh-ideas-ghost-button {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  padding: 6px 12px;
  border-radius: 8px;
  border: none;
  font-size: 13px;
  cursor: pointer;
  white-space: nowrap;
}

.dsh-ideas-primary-button {
  background: var(--dsw-alias-button-primary-fill, var(--dsw-alias-brand-primary, var(--dsh-ideas-fb-accent)));
  color: var(--dsw-alias-label-primary-foreground, var(--dsh-ideas-fb-accent-fg));
  font-weight: 600;
}

.dsh-ideas-primary-button:hover:not(:disabled) {
  background: var(--dsw-alias-button-primary-hover, var(--dsw-alias-button-primary-fill, var(--dsh-ideas-fb-accent)));
}

/* A disabled button must not look clickable. Without a :disabled rule the
   ghost button kept the pointer cursor AND its hover fill, so a gesture the
   modal refuses (no model picked yet, or nothing changed) read as a dead click
   instead of as a button that is simply not available. */
.dsh-ideas-primary-button:disabled,
.dsh-ideas-ghost-button:disabled {
  cursor: default;
  opacity: 0.55;
}

.dsh-ideas-ghost-button:disabled:hover {
  background: transparent;
  color: var(--dsw-alias-label-secondary, var(--dsh-ideas-fb-fg-soft));
}

.dsh-ideas-ghost-button {
  background: transparent;
  color: var(--dsw-alias-label-secondary, var(--dsh-ideas-fb-fg-soft));
}

.dsh-ideas-ghost-button:hover {
  background: var(--dsw-alias-interactive-bg-hover, var(--dsh-ideas-fb-layer1));
  color: var(--dsw-alias-label-primary, var(--dsh-ideas-fb-fg));
}

/* Icon-only ghost variant for the header settings gear (square hit area). */
.dsh-ideas-settings-gear {
  padding: 6px;
}

.dsh-ideas-error {
  padding: 8px 12px;
  border-radius: 8px;
  background: var(--dsw-alias-danger-bg, color-mix(in srgb, var(--dsw-alias-state-error-primary, var(--dsh-ideas-fb-danger)) 12%, transparent));
  color: var(--dsw-alias-danger-fg, var(--dsw-alias-state-error-primary, var(--dsh-ideas-fb-danger)));
  font-size: 12px;
}

/* Launch refused by the TaskBoard permission gate: a warning box, not an
   error box, because the launch is still valid the moment a human confirms
   the card. The raw Host sentence rides at the bottom, muted and truncated
   by its container, for diagnosis only. */
.dsh-ideas-launch-gate {
  display: flex;
  flex-direction: column;
  gap: 8px;
  padding: 10px 12px;
  border-radius: 8px;
  background: var(--dsw-alias-warn-bg, color-mix(in srgb, var(--dsw-alias-state-warn-primary, var(--dsh-ideas-fb-accent)) 12%, transparent));
  color: var(--dsw-alias-label-primary, var(--dsh-ideas-fb-fg));
  font-size: 12px;
}

.dsh-ideas-launch-gate code {
  display: block;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.dsh-ideas-launch-gate-actions {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
}

/* The workspace default launch model's own row of controls. Same
   shape as the gate actions, its own name: the launch modal is the one surface
   that both SHOWS a stored preference and edits it. */
.dsh-ideas-default-model-actions {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
  margin-top: 6px;
}

/* --- columns --- */

.dsh-ideas-columns {
  display: flex;
  gap: 12px;
  flex: 1;
  min-height: 0;
  overflow-x: auto;
}

.dsh-ideas-column {
  position: relative;
  /* Scope each column's reflow: resizing one column must not
     invalidate the others' card layout — they only shift position — so a dense
     drag stays fast. "layout" only (not "paint") so the resizer, which sits in
     the inter-column gap, is not clipped. */
  contain: layout;
  display: flex;
  flex-direction: column;
  flex: 1 1 0;
  min-width: 240px;
  /* Default cap of the equal-share layout (a resized column overrides this via
     its explicit width, so it can honour the wider columnMaxWidth setting). */
  max-width: 600px;
  min-height: 0;
  border-radius: 10px;
  background: var(--dsw-alias-bg-subtle, var(--dsw-alias-bg-layer-1, var(--dsh-ideas-fb-layer1)));
  padding: 10px;
  gap: 8px;
}

/* Per-column width resizer: a thin grip centred on the column's
   right edge (inside the 12px inter-column gap) that drags to resize THAT
   column. Absolutely positioned so it never takes layout space; the hairline
   affordance appears on hover, focus and while dragging ([data-resizing]). */
.dsh-ideas-column-resizer {
  position: absolute;
  top: 0;
  right: -6px;
  width: 12px;
  height: 100%;
  z-index: 5;
  cursor: col-resize;
  touch-action: none;
}

.dsh-ideas-column-resizer::after {
  content: '';
  position: absolute;
  top: 6px;
  bottom: 6px;
  left: 50%;
  width: 2px;
  transform: translateX(-50%);
  border-radius: 1px;
  background: transparent;
}

.dsh-ideas-column-resizer:hover::after,
.dsh-ideas-column-resizer:focus-visible::after,
.dsh-ideas-column-resizer[data-resizing]::after {
  background: var(--dsw-alias-button-primary-fill, var(--dsw-alias-brand-primary, var(--dsh-ideas-fb-accent)));
}

.dsh-ideas-column-resizer:focus-visible {
  outline: none;
}

.dsh-ideas-column-header {
  display: flex;
  align-items: center;
  gap: 8px;
  flex: none;
  padding: 0 4px;
}

.dsh-ideas-column-title {
  font-size: 13px;
  font-weight: 700;
  color: var(--dsw-alias-label-primary, var(--dsh-ideas-fb-fg));
}

.dsh-ideas-column-count {
  font-size: 12px;
  color: var(--dsw-alias-label-tertiary, var(--dsh-ideas-fb-fg-soft));
}

/* Quick capture row at the top of the Open column. */
.dsh-ideas-quick-add {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 6px;
  padding: 6px 10px;
  border-radius: 8px;
  border: 1px dashed var(--dsw-alias-border-l3, var(--dsh-ideas-fb-border));
  background: transparent;
  color: var(--dsw-alias-label-secondary, var(--dsh-ideas-fb-fg-soft));
  font-size: 12px;
  cursor: pointer;
}

.dsh-ideas-quick-add:hover {
  border-color: var(--dsw-alias-button-primary-fill, var(--dsw-alias-brand-primary, var(--dsh-ideas-fb-accent)));
  color: var(--dsw-alias-button-primary-fill, var(--dsw-alias-brand-primary, var(--dsh-ideas-fb-accent)));
  background: var(--dsw-alias-interactive-bg-hover, var(--dsh-ideas-fb-layer1));
}

.dsh-ideas-column-body {
  display: flex;
  flex-direction: column;
  gap: 8px;
  overflow-y: auto;
  min-height: 0;
  flex: 1;
}

/* Windowed column: a sizer as tall as the WHOLE column, with only
   the cards near the viewport as absolutely-positioned children. The inter-card
 * gap lives inside each card's slot (see IDEA_CARD_GAP_PX), so the geometry and
   the painted spacing are the same number rather than two that can drift. */
.dsh-ideas-virtual-list {
  position: relative;
  flex: none;
}

/* The standing notice on a column past the notice threshold: a quiet line that
   stays put above the scrolling body, so the reader meets it before scrolling
   rather than after losing the thread. */
.dsh-ideas-open-column-notice {
  flex: none;
  margin: 0;
  padding: 0 4px;
  font-size: 11px;
  line-height: 1.4;
  color: var(--dsw-alias-label-tertiary, var(--dsh-ideas-fb-fg-soft));
}

.dsh-ideas-empty {
  padding: 18px 10px;
  text-align: center;
  font-size: 12px;
  color: var(--dsw-alias-label-tertiary, var(--dsh-ideas-fb-fg-soft));
}

/* --- cards --- */

.dsh-ideas-card {
  box-sizing: border-box;
  padding: 10px 12px;
  border-radius: 8px;
  border: 1px solid var(--dsw-alias-border-l2, var(--dsh-ideas-fb-border));
  /* Card surface: the skin card token over the opaque fallback layer. The
     base is stepped one tone DARKER than the column surface so cards read
     as raised slots (light shell shades the layer, dark shell pulls toward
     the darker page base — see the theme rules below). */
  background:
    linear-gradient(var(--dsw-alias-card-bg, var(--dsw-alias-bg-layer-2, transparent)), var(--dsw-alias-card-bg, var(--dsw-alias-bg-layer-2, transparent))),
    var(--dsh-ideas-fb-layer2);
  box-shadow: 0 1px 2px var(--dsw-alias-border-l3, var(--dsh-ideas-fb-border));
}

/* Light shell: shade layer2 toward the (dark) foreground, roughly one step
   below layer1, so the card is a touch darker than its column. */
body:not([data-ds-dark-theme]) .dsh-ideas-card {
  background-color: color-mix(in srgb, var(--dsh-ideas-fb-layer2) 96%, var(--dsh-ideas-fb-fg));
}

/* Dark shell: elevation normally lightens upward, so pull the card DOWN
   toward the page base to make it darker than the column instead. */
body[data-ds-dark-theme] .dsh-ideas-card {
  background-color: color-mix(in srgb, var(--dsh-ideas-fb-layer2) 35%, var(--dsh-ideas-fb-bg));
}

/* Title row: the title grows, the drag grip stays put at the far right. */
.dsh-ideas-card-header {
  display: flex;
  align-items: flex-start;
  gap: 6px;
  min-width: 0;
}

.dsh-ideas-card-title {
  font-size: 13px;
  font-weight: 600;
  color: var(--dsw-alias-label-primary, var(--dsh-ideas-fb-fg));
  overflow-wrap: anywhere;
  flex: 1 1 0;
  min-width: 0;
}

/* State badges on a card (run state, review gate, delivery, stale, follow-up)
   live on their own row UNDER the title. They used to share the title's flex
   row: with the review badge and the "open session" link both present, the
   title's flex basis collapsed to a few pixels and every character wrapped
   onto its own line in a narrow column. The title row now holds only the
   select box, the title and the drag grip; the badges wrap among themselves. */
.dsh-ideas-card-badges {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 4px;
  margin-top: 6px;
  min-width: 0;
}

.dsh-ideas-card-badges:empty {
  display: none;
}

/* Stable idea number shown before the card title (#N). Muted so the number
   reads as a reference key, never as part of the title. */
.dsh-ideas-card-number {
  display: inline-block;
  margin-right: 5px;
  font-family: var(--dsw-font-mono, monospace);
  font-size: 11px;
  font-weight: 500;
  color: var(--dsw-alias-label-tertiary, var(--dsh-ideas-fb-fg-soft));
  white-space: nowrap;
}

/* Single click on the title opens the edit modal: the title reads as a
   link-like affordance on hover. */
.dsh-ideas-card-title {
  cursor: pointer;
  border-radius: 4px;
}

.dsh-ideas-card-title:hover {
  text-decoration: underline;
  text-decoration-color: color-mix(in srgb, var(--dsw-alias-label-secondary, var(--dsh-ideas-fb-fg-soft)) 60%, transparent);
  text-underline-offset: 2px;
}

.dsh-ideas-card-title:focus-visible {
  outline: 2px solid var(--dsw-alias-button-primary-fill, var(--dsw-alias-brand-primary, var(--dsh-ideas-fb-accent)));
  outline-offset: 1px;
}

/* Explicit drag grip: the only draggable zone of a card. The body stays
   selectable, so without a dedicated handle HTML5 drag would fight the text
   selection on mousedown. grab/grabbing follow the OS drag convention. */
.dsh-ideas-card-grip {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 22px;
  height: 22px;
  flex: none;
  border-radius: 6px;
  color: var(--dsw-alias-label-tertiary, var(--dsh-ideas-fb-fg-soft));
  cursor: grab;
  user-select: none;
  -webkit-user-select: none;
}

.dsh-ideas-card-grip:hover {
  background: var(--dsw-alias-interactive-bg-hover, var(--dsh-ideas-fb-layer1));
}

.dsh-ideas-card-grip:active {
  cursor: grabbing;
}

.dsh-ideas-card-body {
  margin-top: 4px;
  font-size: 12px;
  color: var(--dsw-alias-label-secondary, var(--dsh-ideas-fb-fg-soft));
  display: -webkit-box;
  -webkit-line-clamp: 2;
  -webkit-box-orient: vertical;
  overflow: hidden;
  overflow-wrap: anywhere;
}

/* Raw text view of the description: clicking the card body opens the editor.
   The pointer affordance mirrors the title (both are edit targets). */
.dsh-ideas-body-clickable {
  cursor: pointer;
  border-radius: 4px;
}

.dsh-ideas-body-clickable:hover {
  background: var(--dsw-alias-interactive-bg-hover, var(--dsh-ideas-fb-layer1));
}

.dsh-ideas-body-clickable:focus-visible {
  outline: 2px solid var(--dsw-alias-button-primary-fill, var(--dsw-alias-brand-primary, var(--dsh-ideas-fb-accent)));
  outline-offset: 1px;
}

/* Rendered markdown description on the card (kept compact like the raw
   view). Markdown typography is deliberately subdued so cards stay dense. */
.dsh-ideas-markdown-body {
  margin-top: 4px;
  font-size: 12px;
  color: var(--dsw-alias-label-secondary, var(--dsh-ideas-fb-fg-soft));
  display: -webkit-box;
  -webkit-line-clamp: 3;
  -webkit-box-orient: vertical;
  overflow: hidden;
}

.dsh-ideas-markdown-body > :first-child {
  margin-top: 0;
}

.dsh-ideas-markdown-body > :last-child {
  margin-bottom: 0;
}

.dsh-ideas-markdown-body p {
  margin: 4px 0;
}

.dsh-ideas-markdown-body h1,
.dsh-ideas-markdown-body h2,
.dsh-ideas-markdown-body h3,
.dsh-ideas-markdown-body h4,
.dsh-ideas-markdown-body h5,
.dsh-ideas-markdown-body h6 {
  margin: 6px 0 2px;
  font-size: 12px;
  font-weight: 700;
  color: var(--dsw-alias-label-primary, var(--dsh-ideas-fb-fg));
  line-height: 1.3;
}

.dsh-ideas-markdown-body ul,
.dsh-ideas-markdown-body ol {
  margin: 4px 0;
  padding-left: 18px;
}

.dsh-ideas-markdown-body li {
  margin: 2px 0;
}

.dsh-ideas-markdown-body code {
  padding: 0 3px;
  border-radius: 4px;
  background: var(--dsw-alias-bg-layer-3, var(--dsh-ideas-fb-layer3));
  font-family: var(--dsw-font-mono, monospace);
  font-size: 11px;
}

.dsh-ideas-markdown-body pre {
  margin: 4px 0;
  padding: 6px 8px;
  border-radius: 6px;
  background: var(--dsw-alias-bg-layer-3, var(--dsh-ideas-fb-layer3));
  overflow-x: auto;
}

.dsh-ideas-markdown-body pre code {
  padding: 0;
  background: transparent;
}

.dsh-ideas-markdown-body a {
  color: var(--dsw-alias-button-primary-fill, var(--dsw-alias-brand-primary, var(--dsh-ideas-fb-accent)));
  text-decoration: underline;
  text-underline-offset: 2px;
}

.dsh-ideas-markdown-body a:hover {
  text-decoration-thickness: 2px;
}

/* Blockquotes, on the card and in the modal preview (shared rules). */
.dsh-ideas-markdown-body blockquote,
.dsh-ideas-preview blockquote {
  margin: 4px 0;
  padding: 2px 8px;
  border-left: 3px solid var(--dsw-alias-border-l3, var(--dsh-ideas-fb-border));
  color: var(--dsw-alias-label-secondary, var(--dsh-ideas-fb-fg-soft));
}

.dsh-ideas-markdown-body blockquote > :first-child,
.dsh-ideas-preview blockquote > :first-child {
  margin-top: 0;
}

.dsh-ideas-markdown-body blockquote > :last-child,
.dsh-ideas-preview blockquote > :last-child {
  margin-bottom: 0;
}

.dsh-ideas-updated {
  white-space: nowrap;
}

.dsh-ideas-card-meta {
  display: flex;
  align-items: center;
  gap: 6px;
  flex-wrap: wrap;
  margin-top: 8px;
  font-size: 11px;
  color: var(--dsw-alias-label-tertiary, var(--dsh-ideas-fb-fg-soft));
}

.dsh-ideas-tag {
  /* Per-name hue arrives inline as --dsh-ideas-tag-hue; mixing it with the
     surface keeps the pill visible on the card in both light and dark
     shells, unlike the old interactive-bg-active token (often transparent). */
  padding: 1px 8px;
  border-radius: 999px;
  background: color-mix(in srgb, hsl(var(--dsh-ideas-tag-hue, 210) 72% 48%) 16%, var(--dsh-ideas-fb-layer2));
  color: color-mix(in srgb, hsl(var(--dsh-ideas-tag-hue, 210) 75% 48%) 75%, var(--dsh-ideas-fb-fg));
  border: 1px solid color-mix(in srgb, hsl(var(--dsh-ideas-tag-hue, 210) 75% 52%) 38%, transparent);
  font-size: 11px;
}

/* Value/effort level badge: a colored pill carrying a tiny axis icon (dollar
   = value, dumbbell = effort) and the level label. The hue arrives inline as
   --dsh-ideas-level-hue and always means "best": green = High value / Low
   effort, red = Low value / High effort (the component computes it per axis);
   the color-mix recipe keeps it readable in both light and dark shells. */
.dsh-ideas-score {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  padding: 1px 8px;
  border-radius: 999px;
  white-space: nowrap;
  font-size: 11px;
  font-weight: 600;
  background: color-mix(in srgb, hsl(var(--dsh-ideas-level-hue, 210) 70% 45%) 16%, var(--dsh-ideas-fb-layer2));
  color: color-mix(in srgb, hsl(var(--dsh-ideas-level-hue, 210) 70% 45%) 78%, var(--dsh-ideas-fb-fg));
  border: 1px solid color-mix(in srgb, hsl(var(--dsh-ideas-level-hue, 210) 70% 50%) 40%, transparent);
}

.dsh-ideas-score-icon {
  display: inline-flex;
  align-items: center;
  flex: none;
}

.dsh-ideas-score-icon svg {
  display: block;
}

/* --- relations ---
   The chip is deliberately NEUTRAL: a relation is a statement the human made,
   so it must not borrow the tag hues, which are a filter the reader clicks. It
   reads as a quiet reference (#N plus a direction arrow) rather than as a
   badge claiming importance. */
.dsh-ideas-relations {
  display: flex;
  flex-direction: column;
  gap: 6px;
  margin: 4px 0 10px;
}

.dsh-ideas-relation-row {
  display: flex;
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;
}

.dsh-ideas-relation-row > .dsh-ideas-select {
  max-width: 260px;
  font-size: 12px;
}

.dsh-ideas-relation-chips {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  flex-wrap: wrap;
  min-width: 0;
}

.dsh-ideas-relation-chip {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  max-width: 260px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  padding: 1px 8px;
  border-radius: 999px;
  border: 1px solid var(--dsw-alias-border-l3, var(--dsh-ideas-fb-border));
  background: var(--dsw-alias-bg-layer-3, var(--dsh-ideas-fb-layer3));
  color: var(--dsw-alias-label-secondary, var(--dsh-ideas-fb-fg-soft));
  font-size: 11px;
}

/* One hue per edge KIND. The border carries the kind, the text stays the
   panel's own foreground: a saturated background on a small chip costs more
   contrast than it buys. Related = green, blocks = amber (this card is the
   gate), blocked by = red (this card waits) — a second channel behind the
   glyph, never the only one. */
.dsh-ideas-relation-chip-relates-to {
  border-color: var(--dsw-alias-state-success-primary, var(--dsh-ideas-relation-related));
  color: var(--dsw-alias-label-secondary, var(--dsh-ideas-fb-fg-soft));
}

.dsh-ideas-relation-chip-blocks {
  border-color: var(--dsw-alias-state-warn-primary, var(--dsh-ideas-relation-blocks));
}

.dsh-ideas-relation-chip-blocked-by {
  border-color: var(--dsw-alias-state-error-primary, var(--dsh-ideas-relation-blocked));
}

/* The derived "blocked by" line is not editable here, so it must LOOK
   uneditable: same chip, no remove button, no pointer. */
.dsh-ideas-relation-chip-locked {
  border-style: dashed;
  cursor: default;
}

/* A declared blocker the RANKING schedules BELOW the card it blocks: a ring in
   the warn tone, because the chip's own hue already says "this card waits" and
   the thing being reported is the ORDER. A flag that is on permanently teaches
   the reader to ignore it, so it is a ring plus a tooltip sentence, never a
   recolour. The board never refuses the order; it just stops hiding it. */
.dsh-ideas-relation-chip-conflict {
  box-shadow: 0 0 0 1px var(--dsw-alias-state-warn-primary, var(--dsh-ideas-relation-blocks));
  font-weight: 600;
}

.dsh-ideas-relation-glyph {
  flex: none;
  opacity: 0.75;
}

.dsh-ideas-relation-remove {
  flex: none;
  border: none;
  background: transparent;
  color: inherit;
  font-size: 13px;
  line-height: 1;
  padding: 0 0 0 2px;
  cursor: pointer;
}

.dsh-ideas-relation-remove:disabled {
  opacity: 0.5;
  cursor: default;
}

.dsh-ideas-relation-empty,
.dsh-ideas-relation-more {
  font-size: 11px;
  color: var(--dsw-alias-label-tertiary, var(--dsh-ideas-fb-fg-soft));
}

/* Workspace chip on cards (the "All workspaces" view): neutral pill, distinct
   from the hued tag pills; clicking it scopes the whole board to that
   workspace. */
.dsh-ideas-workspace-chip {
  padding: 1px 8px;
  border-radius: 999px;
  border: 1px solid var(--dsw-alias-border-l3, var(--dsh-ideas-fb-border));
  background: var(--dsw-alias-bg-layer-3, var(--dsh-ideas-fb-layer3));
  color: var(--dsw-alias-label-secondary, var(--dsh-ideas-fb-fg-soft));
  font-size: 11px;
  cursor: pointer;
}

.dsh-ideas-workspace-chip:hover {
  background: color-mix(in srgb, var(--dsw-alias-button-primary-fill, var(--dsw-alias-brand-primary, var(--dsh-ideas-fb-accent))) 14%, var(--dsh-ideas-fb-layer3));
  color: var(--dsw-alias-button-primary-fill, var(--dsw-alias-brand-primary, var(--dsh-ideas-fb-accent)));
}

/* --- new-idea modal --- */

.dsh-ideas-overlay {
  position: fixed;
  inset: 0;
  z-index: 120;
  display: flex;
  align-items: center;
  justify-content: center;
  background: var(--dsw-alias-bg-mask-1, rgba(0, 0, 0, 0.45));
}

.dsh-ideas-modal {
  display: flex;
  flex-direction: column;
  gap: 12px;
  width: min(680px, 94vw);
  max-height: 85vh;
  overflow-y: auto;
  padding: 18px;
  border-radius: 12px;
  /* Fixed overlay over the whole page: same opaque-base treatment, so a
     translucent skin token never makes the form see-through. */
  background:
    linear-gradient(var(--dsw-alias-bg-layer-2, transparent), var(--dsw-alias-bg-layer-2, transparent)),
    var(--dsh-ideas-fb-layer2);
  border: 1px solid var(--dsw-alias-border-l3, var(--dsh-ideas-fb-border));
  box-shadow: 0 12px 40px rgba(0, 0, 0, 0.25);
}

.dsh-ideas-modal-title {
  margin: 0;
  font-size: 15px;
  font-weight: 700;
  color: var(--dsw-alias-label-primary, var(--dsh-ideas-fb-fg));
}

.dsh-ideas-field {
  display: flex;
  flex-direction: column;
  gap: 4px;
}

.dsh-ideas-field-label {
  font-size: 12px;
  color: var(--dsw-alias-label-secondary, var(--dsh-ideas-fb-fg-soft));
}

.dsh-ideas-input,
.dsh-ideas-textarea {
  box-sizing: border-box;
  width: 100%;
  padding: 8px 10px;
  border-radius: 8px;
  border: 1px solid var(--dsw-alias-border-l3, var(--dsh-ideas-fb-border));
  background: var(--dsw-alias-bg-layer-1, var(--dsh-ideas-fb-layer1));
  color: var(--dsw-alias-label-primary, var(--dsh-ideas-fb-fg));
  font-size: 13px;
  font-family: inherit;
}

.dsh-ideas-textarea {
  min-height: 90px;
  resize: vertical;
}

.dsh-ideas-modal-actions {
  display: flex;
  justify-content: flex-end;
  gap: 8px;
}

/* Lifecycle action row in the edit modal (deliver / archive / decline /
   review approved / follow-up / restore, by status): a quiet row above the form
   actions, separated by a hairline so it reads as part of the card, not of
   the form fields. */
.dsh-ideas-edit-actions {
  display: flex;
  align-items: center;
  gap: 6px;
  flex-wrap: wrap;
  padding-top: 10px;
  border-top: 1px solid var(--dsw-alias-border-l3, var(--dsh-ideas-fb-border));
}

.dsh-ideas-field-row {
  display: flex;
  gap: 10px;
}

.dsh-ideas-field-row > .dsh-ideas-field {
  flex: 1 1 0;
}

/* Model picker cascade: provider selector | search | model list in one row.
   The two selects share the row width with the search input. */
.dsh-ideas-model-row {
  display: grid;
  grid-template-columns: 1fr 1fr 2fr;
  gap: 8px;
  align-items: start;
}

/* Suggested rank + value + effort on ONE row: three equal columns so the
   three priority inputs sit side by side (no wasted vertical space). Each
   child is a full cell (the rank field and the two level selects). */
.dsh-ideas-rank-level-row {
  display: grid;
  grid-template-columns: repeat(3, 1fr);
  gap: 12px;
  align-items: start;
}

.dsh-ideas-rank-level-row > .dsh-ideas-field {
  min-width: 0;
}

/* --- P1 CRUD: filter chips, card actions, drag affordance --- */

/* Shared tag filter block: ONE scroll zone with a SINGLE
   flex-wrap container — the filter controls (label, tag search, clear) and
   every tag are CONSECUTIVE items of the same row: the first tag immediately
   follows the clear button (no sub-block competes for that first line), the
   rest wrap below. No sticky: the controls scroll with the tags (user call).
   The zone is capped at the tagRows budget with its own scrollbar, so a
   large label union can never push the panel content down. */
.dsh-ideas-tag-filter-row {
  display: block;
  flex: none;
  /* Row budget (settings option "tagRows", 1..5, default 3): N lines of
     27px TOTAL — the FIRST line is the shared control/tag line (label,
     search, clear and the first tags all live in it), so the controls do
     NOT add a line on top of the count: rows=1 shows that shared line
     alone, rows=3 shows it plus two more tag lines. The !important stands
     against a Skin Center sheet injected after this one; only the VARIABLE
     is user-reachable, so the zone can never grow unbounded. */
  max-height: calc(var(--dsh-ideas-tag-rows, 3) * 27px) !important;
  overflow-x: hidden;
  overflow-y: auto !important;
  overscroll-behavior: contain;
  padding-right: 2px;
}

/* The single flow: controls first, tags after, all wrapping together. */
.dsh-ideas-tag-filter-chips {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 6px;
  /* Lines pack at the top of the capped zone. */
  align-content: flex-start;
}

.dsh-ideas-tag-filter-label {
  font-size: 12px;
  color: var(--dsw-alias-label-secondary, var(--dsh-ideas-fb-fg-soft));
  /* A control keeps its size on the shared line. */
  flex: none;
}

/* Tag search (narrower + lighter than the card search .dsh-ideas-search):
   the two coexisting searches must read as distinct controls — this one
   narrows the TAGS, the header one narrows the CARDS. */
.dsh-ideas-tag-filter-search {
  box-sizing: border-box;
  flex: none;
  width: 170px;
  padding: 3px 10px;
  border-radius: 999px;
  border: 1px solid var(--dsw-alias-border-l3, var(--dsh-ideas-fb-border));
  background: var(--dsw-alias-bg-layer-1, var(--dsh-ideas-fb-layer1));
  color: var(--dsw-alias-label-primary, var(--dsh-ideas-fb-fg));
  font-size: 12px;
}

/* The query matched no tag (and nothing is selected): explain instead of
   leaving a blank zone under the controls. */
.dsh-ideas-tag-filter-no-match {
  font-size: 11px;
  font-style: italic;
  color: var(--dsw-alias-label-tertiary, var(--dsh-ideas-fb-fg-soft));
}

/* --- Settings section (DSH Settings modal, registered by the client half) -
   Rows follow the settings recipe: title + description on the left, the
   control on the right, hairline-separated inside a card container. */
.dsh-ideas-settings-section {
  display: flex;
  flex-direction: column;
  gap: 12px;
  max-width: 760px;
}

.dsh-ideas-settings-title {
  margin: 0;
  font-size: 16px;
  font-weight: 600;
  color: var(--dsw-alias-label-primary, var(--dsh-ideas-fb-fg));
}

.dsh-ideas-settings-intro {
  margin: 0;
  font-size: 13px;
  line-height: 1.5;
  color: var(--dsw-alias-label-tertiary, var(--dsh-ideas-fb-fg-soft));
}

.dsh-ideas-settings-card {
  display: flex;
  flex-direction: column;
  border: 1px solid var(--dsw-alias-border-l2, var(--dsh-ideas-fb-border));
  border-radius: 16px;
  background: var(--dsw-alias-bg-layer-3, var(--dsh-ideas-fb-layer3));
  overflow: hidden;
}

.dsh-ideas-settings-group {
  padding: 10px 16px 2px;
  font-size: 12px;
  font-weight: 600;
  color: var(--dsw-alias-label-secondary, var(--dsh-ideas-fb-fg-soft));
}

.dsh-ideas-settings-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 16px;
  flex-wrap: wrap;
  padding: 10px 16px 12px;
}

.dsh-ideas-settings-row + .dsh-ideas-settings-row {
  border-top: 1px solid var(--dsw-alias-border-l2, var(--dsh-ideas-fb-border));
}

.dsh-ideas-settings-row-text {
  display: flex;
  flex-direction: column;
  gap: 3px;
  min-width: 0;
}

.dsh-ideas-settings-row-text-with-title-control {
  flex: 1 1 100%;
}

.dsh-ideas-settings-row-heading {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  width: 100%;
}

.dsh-ideas-settings-row-title {
  font-size: 13px;
  font-weight: 600;
  color: var(--dsw-alias-label-primary, var(--dsh-ideas-fb-fg));
}

.dsh-ideas-settings-row-desc {
  font-size: 12px;
  line-height: 1.5;
  color: var(--dsw-alias-label-tertiary, var(--dsh-ideas-fb-fg-soft));
}

.dsh-ideas-settings-number {
  box-sizing: border-box;
  width: 72px;
  padding: 5px 8px;
  border-radius: 8px;
  border: 1px solid var(--dsw-alias-border-l3, var(--dsh-ideas-fb-border));
  background: var(--dsw-alias-bg-layer-1, var(--dsh-ideas-fb-layer1));
  color: var(--dsw-alias-label-primary, var(--dsh-ideas-fb-fg));
  font-size: 13px;
  text-align: center;
}

.dsh-ideas-settings-error {
  font-size: 12px;
  color: var(--dsh-ideas-fb-danger);
}

.dsh-ideas-settings-note {
  font-size: 12px;
  font-style: italic;
  color: var(--dsw-alias-label-tertiary, var(--dsh-ideas-fb-fg-soft));
}

/* --- Backup panel (snapshots, restore, portable export/import) --- */

.dsh-ideas-backup-actions {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px;
}

.dsh-ideas-backup-list {
  display: flex;
  flex-direction: column;
  gap: 6px;
  margin-top: 8px;
  max-height: 260px;
  overflow-y: auto;
}

.dsh-ideas-backup-item {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  padding: 8px 10px;
  border-radius: 8px;
  background: var(--dsw-alias-bg-layer-1, var(--dsh-ideas-fb-layer1));
  font-size: 12px;
  color: var(--dsw-alias-label-secondary, var(--dsh-ideas-fb-fg-soft));
}

.dsh-ideas-backup-item-meta {
  display: flex;
  flex-direction: column;
  gap: 2px;
  min-width: 0;
  overflow-wrap: anywhere;
}

.dsh-ideas-backup-item-actions {
  display: flex;
  align-items: center;
  gap: 6px;
  flex: none;
}

.dsh-ideas-backup-status {
  margin-top: 8px;
  font-size: 12px;
  color: var(--dsw-alias-label-secondary, var(--dsh-ideas-fb-fg-soft));
}

.dsh-ideas-backup-status-warn {
  margin-top: 8px;
  padding: 8px 10px;
  border-radius: 8px;
  background: var(--dsw-alias-warn-bg, color-mix(in srgb, var(--dsw-alias-state-warn-primary, var(--dsh-ideas-fb-accent)) 12%, transparent));
  color: var(--dsw-alias-label-primary, var(--dsh-ideas-fb-fg));
  font-size: 12px;
  overflow-wrap: anywhere;
}

.dsh-ideas-backup-download {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  margin-top: 8px;
  font-size: 12px;
  color: var(--dsw-alias-label-primary, var(--dsh-ideas-fb-fg));
}

.dsh-ideas-backup-file {
  font-family: var(--dsh-font-family, monospace);
  font-size: 11px;
  overflow-wrap: anywhere;
}

.dsh-ideas-settings-select {
  box-sizing: border-box;
  max-width: 240px;
  padding: 5px 8px;
  border-radius: 8px;
  border: 1px solid var(--dsw-alias-border-l3, var(--dsh-ideas-fb-border));
  background: var(--dsw-alias-bg-layer-1, var(--dsh-ideas-fb-layer1));
  color: var(--dsw-alias-label-primary, var(--dsh-ideas-fb-fg));
  font-size: 13px;
  font-family: inherit;
  cursor: pointer;
  flex: none;
}

/* Boolean option rows: sliding switches on a real checkbox (native semantics,
   focus and AT support kept; only the appearance is custom). */
.dsh-ideas-settings-toggle {
  appearance: none;
  box-sizing: border-box;
  position: relative;
  width: 34px;
  height: 20px;
  margin: 0;
  border-radius: 10px;
  border: 1px solid var(--dsw-alias-border-l3, var(--dsh-ideas-fb-border));
  background: var(--dsw-alias-bg-layer-3, var(--dsh-ideas-fb-layer3));
  cursor: pointer;
  flex: none;
  transition: background-color 120ms ease-out, border-color 120ms ease-out;
}

.dsh-ideas-settings-toggle::after {
  content: '';
  position: absolute;
  top: 50%;
  left: 2px;
  width: 14px;
  height: 14px;
  border-radius: 50%;
  background: var(--dsw-alias-label-secondary, var(--dsh-ideas-fb-fg-soft));
  transform: translateY(-50%);
  transition: left 120ms ease-out, background-color 120ms ease-out;
}

.dsh-ideas-settings-toggle:checked {
  border-color: transparent;
  background: var(--dsw-alias-button-primary-fill, var(--dsw-alias-brand-primary, var(--dsh-ideas-fb-accent)));
}

.dsh-ideas-settings-toggle:checked::after {
  left: calc(100% - 16px);
  background: var(--dsw-alias-label-primary-foreground, var(--dsh-ideas-fb-accent-fg));
}

.dsh-ideas-settings-toggle:focus-visible {
  outline: 2px solid var(--dsw-alias-button-primary-fill, var(--dsw-alias-brand-primary, var(--dsh-ideas-fb-accent)));
  outline-offset: 1px;
}

.dsh-ideas-settings-toggle:disabled {
  cursor: default;
  opacity: 0.5;
}

/* Card density (settings option cardDensity = compact): the kanban card HIDES
   its tags, description, updated date and workspace chip (title, #N, value/
   effort badges and actions stay) and tightens padding/gaps — a genuinely
   denser column. Scoped to .dsh-ideas-card only: the Priorities and
   Delivered rows keep their full meta, and card content is never reordered. */
[data-dsh-ideas-density='compact'] .dsh-ideas-column-body {
  gap: 4px;
}

[data-dsh-ideas-density='compact'] .dsh-ideas-card {
  padding: 5px 8px;
}

[data-dsh-ideas-density='compact'] .dsh-ideas-card .dsh-ideas-card-body,
[data-dsh-ideas-density='compact'] .dsh-ideas-card .dsh-ideas-markdown-body {
  display: none;
}

[data-dsh-ideas-density='compact'] .dsh-ideas-card .dsh-ideas-tag {
  display: none;
}

[data-dsh-ideas-density='compact'] .dsh-ideas-card .dsh-ideas-workspace-chip {
  display: none;
}

[data-dsh-ideas-density='compact'] .dsh-ideas-card .dsh-ideas-updated {
  display: none;
}

[data-dsh-ideas-density='compact'] .dsh-ideas-card-actions {
  margin-top: 4px;
}

/* Same compact treatment for the Priorities and Delivered rows (the option
   covers every board view, not the Overview columns only): hide tags,
   description, date stamps and workspace, tighten the row chrome. The rank,
   title, rationale, value/effort badges and actions stay. */
[data-dsh-ideas-density='compact'] .dsh-ideas-priorities-row {
  gap: 4px;
  margin: 1px 0;
  padding: 4px 6px;
}

[data-dsh-ideas-density='compact'] .dsh-ideas-priorities-row .dsh-ideas-card-body,
[data-dsh-ideas-density='compact'] .dsh-ideas-priorities-row .dsh-ideas-markdown-body {
  display: none;
}

[data-dsh-ideas-density='compact'] .dsh-ideas-priorities-row .dsh-ideas-tag {
  display: none;
}

[data-dsh-ideas-density='compact'] .dsh-ideas-priorities-row .dsh-ideas-workspace-chip {
  display: none;
}

[data-dsh-ideas-density='compact'] .dsh-ideas-delivered-stamp,
[data-dsh-ideas-density='compact'] .dsh-ideas-archived-stamp {
  display: none;
}

.dsh-ideas-filter-chip,
.dsh-ideas-filter-chip-active {
  padding: 2px 10px;
  border-radius: 999px;
  border: 1px solid transparent;
  font-size: 11px;
  cursor: pointer;
  /* Each chip carries the hue of its tag (--dsh-ideas-tag-hue, injected per
     chip like on the cards): soft tinted rest state, matching the tag color
     family. The border is the activation indicator — see -active below. */
  background: color-mix(in srgb, hsl(var(--dsh-ideas-tag-hue, 210) 72% 48%) 12%, var(--dsh-ideas-fb-layer2));
  color: color-mix(in srgb, hsl(var(--dsh-ideas-tag-hue, 210) 75% 48%) 78%, var(--dsh-ideas-fb-fg));
}

.dsh-ideas-filter-chip:hover {
  background: color-mix(in srgb, hsl(var(--dsh-ideas-tag-hue, 210) 72% 48%) 18%, var(--dsh-ideas-fb-layer2));
}

.dsh-ideas-filter-chip-active {
  /* Active filter: full hue outline + stronger tint so the state reads
     at a glance, same hue as the chip's tag on the cards. */
  border-color: hsl(var(--dsh-ideas-tag-hue, 210) 78% 55%);
  background: color-mix(in srgb, hsl(var(--dsh-ideas-tag-hue, 210) 72% 48%) 26%, var(--dsh-ideas-fb-layer2));
  color: hsl(var(--dsh-ideas-tag-hue, 210) 60% 30%);
  font-weight: 600;
}

body[data-ds-dark-theme] .dsh-ideas-filter-chip-active {
  color: hsl(var(--dsh-ideas-tag-hue, 210) 75% 72%);
}

.dsh-ideas-drag-hint {
  flex: none;
  font-size: 11px;
  color: var(--dsw-alias-label-tertiary, var(--dsh-ideas-fb-fg-soft));
}

.dsh-ideas-card-wrapper {
  /* Cards are drop targets (intra-column reorder); the drag source is the
     dedicated grip, which carries its own grab cursor. */
  cursor: default;
}

/* While dragging, the hovered card shows the insertion point as an accent
   line, exactly like the Priorities rows: above the card (drop before it,
   upper half) or below it (drop after it, lower half). The wrapper is
   transparent, so the shadow draws a clean separator in the column gap. */
.dsh-ideas-card-wrapper[data-drop-before] {
  box-shadow: 0 -2px 0 0 var(--dsw-alias-button-primary-fill, var(--dsw-alias-brand-primary, var(--dsh-ideas-fb-accent)));
}

.dsh-ideas-card-wrapper[data-drop-after] {
  box-shadow: 0 2px 0 0 var(--dsw-alias-button-primary-fill, var(--dsw-alias-brand-primary, var(--dsh-ideas-fb-accent)));
}

.dsh-ideas-card-actions {
  display: flex;
  align-items: center;
  gap: 6px;
  flex-wrap: wrap;
  margin-top: 8px;
}

.dsh-ideas-action-button,
.dsh-ideas-danger-button {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  padding: 2px 9px;
  border: none;
  border-radius: 6px;
  font-size: 11px;
  cursor: pointer;
  /* Surface = the skin's interactive voile over the opaque fallback base.
     The --dsw-alias-interactive-bg-* tokens are translucent by design
     (shell + skins define them as rgba overlays), so on their own they are
     near-invisible; laid over the solid layer they tint the pill with the
     active skin/theme while keeping it readable. */
  background:
    linear-gradient(var(--dsw-alias-interactive-bg-active, transparent), var(--dsw-alias-interactive-bg-active, transparent)),
    var(--dsh-ideas-fb-layer2);
  color: var(--dsw-alias-label-secondary, var(--dsh-ideas-fb-fg-soft));
}

.dsh-ideas-action-button:hover {
  background:
    linear-gradient(var(--dsw-alias-interactive-bg-active, transparent), var(--dsw-alias-interactive-bg-active, transparent)),
    var(--dsh-ideas-fb-layer3);
  color: var(--dsw-alias-label-primary, var(--dsh-ideas-fb-fg));
}

.dsh-ideas-danger-button {
  color: var(--dsw-alias-state-error-primary, var(--dsh-ideas-fb-danger));
}

.dsh-ideas-danger-button:hover {
  /* The danger voile (also translucent) over the same opaque base. */
  background:
    linear-gradient(var(--dsw-alias-interactive-bg-hover-danger, transparent), var(--dsw-alias-interactive-bg-hover-danger, transparent)),
    var(--dsh-ideas-fb-layer2);
}

/* Action icons: fixed size, never squeezed by the label. */
.dsh-ideas-action-button svg,
.dsh-ideas-danger-button svg {
  flex: none;
}

.dsh-ideas-confirm-label {
  font-size: 11px;
  color: var(--dsw-alias-label-primary, var(--dsh-ideas-fb-fg));
  font-weight: 600;
}

/* Panel tab bar below the board header. SSH-panel presentation: the bar
   carries a bottom rule, the active tab an accent underline, tabs only take
   the width of their label (never stretched), hover gives the interactive
   voile. */
.dsh-ideas-tabs {
  flex: none;
  display: flex;
  gap: 2px;
  border-bottom: 1px solid var(--dsw-alias-border-l1, var(--dsh-ideas-fb-border));
}

.dsh-ideas-tab,
.dsh-ideas-tab-active {
  color: var(--dsw-alias-label-secondary, var(--dsh-ideas-fb-fg-soft));
  cursor: pointer;
  white-space: nowrap;
  background: transparent;
  border: none;
  border-bottom: 2px solid transparent;
  border-radius: 6px 6px 0 0;
  padding: 7px 14px;
  font-size: 13px;
}

.dsh-ideas-tab:hover,
.dsh-ideas-tab-active:hover {
  color: var(--dsw-alias-label-primary, var(--dsh-ideas-fb-fg));
  background: var(--dsw-alias-interactive-bg-hover, var(--dsh-ideas-fb-layer2));
}

.dsh-ideas-tab-active,
.dsh-ideas-tab[data-active] {
  color: var(--dsw-alias-label-primary, var(--dsh-ideas-fb-fg));
  border-bottom-color: var(--dsw-alias-state-business-primary, var(--dsh-ideas-fb-fg));
  font-weight: 600;
}

/* Small count badge at the right end of a tab (how many ideas that view
   shows): a quiet pill that never outshines the label. */
.dsh-ideas-tab-count {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  min-width: 18px;
  height: 16px;
  margin-left: 6px;
  padding: 0 5px;
  border-radius: 999px;
  background: var(--dsw-alias-bg-layer-3, var(--dsh-ideas-fb-layer3));
  border: 1px solid var(--dsw-alias-border-l3, var(--dsh-ideas-fb-border));
  color: var(--dsw-alias-label-tertiary, var(--dsh-ideas-fb-fg-soft));
  font-size: 10px;
  font-weight: 600;
  line-height: 1;
}

/* Health dashboard: bounded Host aggregate, rendered as cards and charts. */
.dsh-ideas-health {
  display: flex;
  flex-direction: column;
  flex: 1 1 0;
  min-height: 0;
  overflow-y: auto;
  margin-top: 4px;
  gap: 14px;
  container-type: inline-size;
}

.dsh-ideas-health-header {
  display: flex;
  align-items: flex-end;
  justify-content: space-between;
  gap: 16px;
}

.dsh-ideas-health-eyebrow {
  margin-bottom: 4px;
  color: var(--dsh-ideas-chart-blue);
  font-size: 10px;
  font-weight: 700;
  letter-spacing: .12em;
  text-transform: uppercase;
}

.dsh-ideas-health-title {
  margin: 0;
  font-size: 24px;
  line-height: 1.15;
  letter-spacing: -.035em;
}

.dsh-ideas-health-desc {
  margin: 6px 0 0;
  color: var(--dsw-alias-label-secondary, var(--dsh-ideas-fb-fg-soft));
  font-size: 12px;
}

.dsh-ideas-health-scope {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  flex: none;
  padding: 7px 11px;
  border: 1px solid var(--dsw-alias-border-l, var(--dsh-ideas-fb-border));
  border-radius: 999px;
  background: var(--dsw-alias-card-bg, var(--dsh-ideas-fb-bg));
  font-size: 11px;
  font-weight: 650;
}

.dsh-ideas-health-scope-dot {
  width: 7px;
  height: 7px;
  border-radius: 50%;
  background: var(--dsh-ideas-chart-blue);
  box-shadow: 0 0 0 4px color-mix(in srgb, var(--dsh-ideas-chart-blue) 14%, transparent);
}

.dsh-ideas-health-toolbar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
}

.dsh-ideas-health-tag-filter {
  max-width: 220px;
  min-height: 32px;
  padding: 0 28px 0 10px;
  border: 1px solid var(--dsw-alias-border-l, var(--dsh-ideas-fb-border));
  border-radius: 9px;
  background: var(--dsw-alias-card-bg, var(--dsh-ideas-fb-bg));
  color: var(--dsw-alias-label-primary, var(--dsh-ideas-fb-fg));
  font-size: 11px;
}

.dsh-ideas-health-guide {
  align-self: flex-start;
  max-width: 720px;
  border: 1px solid var(--dsw-alias-border-l, var(--dsh-ideas-fb-border));
  border-radius: 9px;
  background: color-mix(in srgb, var(--dsh-ideas-chart-blue) 5%, var(--dsw-alias-card-bg, var(--dsh-ideas-fb-bg)));
  color: var(--dsw-alias-label-secondary, var(--dsh-ideas-fb-fg-soft));
  font-size: 10px;
}

.dsh-ideas-health-guide summary {
  display: flex;
  align-items: center;
  gap: 6px;
  padding: 7px 10px;
  color: var(--dsw-alias-label-primary, var(--dsh-ideas-fb-fg));
  font-weight: 650;
  cursor: pointer;
  list-style: none;
}
.dsh-ideas-health-guide summary::-webkit-details-marker { display: none; }
.dsh-ideas-health-guide-body { display: grid; gap: 6px; padding: 0 10px 9px 31px; }
.dsh-ideas-health-guide-body p { margin: 0; line-height: 1.45; }

.dsh-ideas-health-range-tabs {
  display: inline-flex;
  gap: 3px;
  padding: 3px;
  border: 1px solid var(--dsw-alias-border-l, var(--dsh-ideas-fb-border));
  border-radius: 10px;
  background: var(--dsw-alias-card-bg, var(--dsh-ideas-fb-bg));
}

.dsh-ideas-health-range-tab {
  border: 0;
  border-radius: 7px;
  padding: 6px 10px;
  background: transparent;
  color: var(--dsw-alias-label-secondary, var(--dsh-ideas-fb-fg-soft));
  font-size: 11px;
  font-weight: 650;
  cursor: pointer;
}

.dsh-ideas-health-range-tab[aria-pressed="true"] {
  background: var(--dsh-ideas-chart-track);
  color: var(--dsw-alias-label-primary, var(--dsh-ideas-fb-fg));
}

.dsh-ideas-health-refresh {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  color: var(--dsw-alias-label-secondary, var(--dsh-ideas-fb-fg-soft));
  font-size: 11px;
}

.dsh-ideas-health-refresh-button {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  min-height: 30px;
  padding: 0 9px;
  border: 1px solid var(--dsw-alias-border-l, var(--dsh-ideas-fb-border));
  border-radius: 8px;
  background: var(--dsw-alias-card-bg, var(--dsh-ideas-fb-bg));
  color: var(--dsw-alias-label-secondary, var(--dsh-ideas-fb-fg-soft));
  font-size: 11px;
  font-weight: 650;
  cursor: pointer;
}

.dsh-ideas-health-refresh-button:hover {
  background: var(--dsh-ideas-chart-track);
  color: var(--dsw-alias-label-primary, var(--dsh-ideas-fb-fg));
}

.dsh-ideas-health-figures {
  display: grid;
  grid-template-columns: repeat(4, minmax(0, 1fr));
  gap: 10px;
}

.dsh-ideas-health-kpi {
  position: relative;
  overflow: hidden;
  min-width: 0;
  padding: 13px 14px;
  border: 1px solid var(--dsw-alias-border-l, var(--dsh-ideas-fb-border));
  border-radius: 12px;
  background: var(--dsw-alias-card-bg, var(--dsh-ideas-fb-bg));
  transition: transform .18s ease, border-color .18s ease;
}
.dsh-ideas-health-kpi:hover { transform: translateY(-2px); border-color: color-mix(in srgb, var(--dsh-ideas-health-tone) 45%, var(--dsw-alias-border-l, var(--dsh-ideas-fb-border))); }

.dsh-ideas-health-kpi::after {
  content: "";
  position: absolute;
  top: -30px;
  right: -24px;
  width: 80px;
  height: 80px;
  border-radius: 50%;
  background: radial-gradient(circle, color-mix(in srgb, var(--dsh-ideas-health-tone) 16%, transparent), transparent 70%);
  pointer-events: none;
}

.dsh-ideas-health-kpi-top {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  margin-bottom: 10px;
}

.dsh-ideas-health-kpi-label {
  color: var(--dsw-alias-label-secondary, var(--dsh-ideas-fb-fg-soft));
  font-size: 10px;
  font-weight: 700;
  letter-spacing: .06em;
  text-transform: uppercase;
}

.dsh-ideas-health-kpi-icon {
  display: grid;
  place-items: center;
  width: 26px;
  height: 26px;
  border-radius: 8px;
  color: var(--dsh-ideas-health-tone);
  background: color-mix(in srgb, var(--dsh-ideas-health-tone) 13%, transparent);
}

.dsh-ideas-health-kpi-value {
  font-size: 26px;
  line-height: 1;
  font-weight: 740;
  letter-spacing: -.04em;
  overflow-wrap: anywhere;
}

.dsh-ideas-health-kpi-hint {
  margin-top: 6px;
  color: var(--dsw-alias-label-secondary, var(--dsh-ideas-fb-fg-soft));
  font-size: 10px;
}

.dsh-ideas-health-sr-only {
  position: absolute;
  width: 1px;
  height: 1px;
  padding: 0;
  margin: -1px;
  overflow: hidden;
  clip: rect(0, 0, 0, 0);
  white-space: nowrap;
  border: 0;
}

.dsh-ideas-health-more {
  margin-top: 8px;
  color: var(--dsw-alias-label-secondary, var(--dsh-ideas-fb-fg-soft));
  font-size: 10px;
}

.dsh-ideas-health-stale,
.dsh-ideas-health-note {
  padding: 8px 10px;
  border: 1px solid var(--dsw-alias-border-l, var(--dsh-ideas-fb-border));
  border-radius: 9px;
  background: var(--dsw-alias-card-bg, var(--dsh-ideas-fb-bg));
  color: var(--dsw-alias-label-secondary, var(--dsh-ideas-fb-fg-soft));
  font-size: 11px;
}

.dsh-ideas-health-stale[data-dsh-ideas-health-stale="failed"] {
  border-color: var(--dsw-alias-state-danger-primary, var(--dsh-ideas-fb-red));
}

.dsh-ideas-health-grid {
  display: grid;
  grid-template-columns: repeat(12, minmax(0, 1fr));
  gap: 12px;
}

.dsh-ideas-health-span-7 { grid-column: span 7; }
.dsh-ideas-health-span-5 { grid-column: span 5; }
.dsh-ideas-health-span-6 { grid-column: span 6; }
.dsh-ideas-health-span-8 { grid-column: span 8; }
.dsh-ideas-health-span-4 { grid-column: span 4; }

.dsh-ideas-health-card {
  min-width: 0;
  padding: 15px 16px;
  border: 1px solid var(--dsw-alias-border-l, var(--dsh-ideas-fb-border));
  border-radius: 12px;
  background: var(--dsw-alias-card-bg, var(--dsh-ideas-fb-bg));
  box-shadow: 0 8px 24px color-mix(in srgb, black 8%, transparent);
}

.dsh-ideas-health-card-head {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 10px;
  margin-bottom: 14px;
}

.dsh-ideas-health-card-title {
  margin: 0;
  font-size: 12px;
  font-weight: 720;
  letter-spacing: -.01em;
}

.dsh-ideas-health-card-sub {
  margin: 3px 0 0;
  color: var(--dsw-alias-label-secondary, var(--dsh-ideas-fb-fg-soft));
  font-size: 10px;
}

.dsh-ideas-health-card-action {
  border: 0;
  padding: 1px 0;
  background: transparent;
  color: var(--dsh-ideas-chart-blue);
  font-size: 10px;
  font-weight: 650;
  cursor: pointer;
}

.dsh-ideas-health-card-action:hover { text-decoration: underline; }

.dsh-ideas-health-flow-layout {
  display: grid;
  grid-template-columns: 150px 1fr;
  align-items: center;
  gap: 18px;
}

.dsh-ideas-health-donut,
.dsh-ideas-health-progress-ring {
  position: relative;
  width: 150px;
  height: 150px;
}

.dsh-ideas-health-donut svg,
.dsh-ideas-health-progress-ring svg {
  width: 100%;
  height: 100%;
  transform: rotate(-90deg);
}

.dsh-ideas-health-donut circle,
.dsh-ideas-health-progress-ring circle {
  fill: none;
  stroke-width: 16;
}

.dsh-ideas-health-donut-track,
.dsh-ideas-health-ring-track { stroke: var(--dsh-ideas-chart-track); }
.dsh-ideas-health-donut-open { stroke: var(--dsh-ideas-chart-blue); transition: stroke-width .18s ease, filter .18s ease; }
.dsh-ideas-health-donut-review { stroke: var(--dsh-ideas-chart-purple); transition: stroke-width .18s ease, filter .18s ease; }
.dsh-ideas-health-donut-open-active,
.dsh-ideas-health-donut-review-active { stroke-width: 19; filter: brightness(1.12); }
.dsh-ideas-health-ring-progress { stroke: var(--dsh-ideas-chart-blue); stroke-linecap: round; }

.dsh-ideas-health-donut-center,
.dsh-ideas-health-ring-center {
  position: absolute;
  inset: 0;
  display: grid;
  place-content: center;
  text-align: center;
}

.dsh-ideas-health-donut-value { font-size: 27px; font-weight: 740; letter-spacing: -.04em; line-height: 1; }
.dsh-ideas-health-donut-label,
.dsh-ideas-health-ring-label { display: flex; align-items: center; justify-content: center; gap: 5px; margin-top: 4px; color: var(--dsw-alias-label-secondary, var(--dsh-ideas-fb-fg-soft)); font-size: 10px; }
.dsh-ideas-health-ring-label::before { content: ''; width: 6px; height: 6px; flex: none; border-radius: 50%; background: var(--dsh-ideas-chart-blue); }
.dsh-ideas-health-ring-value { font-size: 23px; font-weight: 740; letter-spacing: -.04em; line-height: 1; }

.dsh-ideas-health-legend { display: grid; gap: 10px; }
.dsh-ideas-health-legend-row { display: grid; grid-template-columns: 9px 1fr auto; align-items: center; gap: 8px; font-size: 11px; border-radius: 6px; transition: background .15s ease; }
.dsh-ideas-health-legend-row[tabindex] { cursor: default; }
.dsh-ideas-health-legend-row-active { background: var(--dsh-ideas-chart-track); }
.dsh-ideas-health-legend-dot { width: 9px; height: 9px; border-radius: 3px; }
.dsh-ideas-health-legend-name { color: var(--dsw-alias-label-secondary, var(--dsh-ideas-fb-fg-soft)); }
.dsh-ideas-health-legend-value { font-weight: 700; font-variant-numeric: tabular-nums; }
.dsh-ideas-health-flow-note { margin-top: 13px; padding-top: 11px; border-top: 1px solid var(--dsw-alias-border-l, var(--dsh-ideas-fb-border)); color: var(--dsw-alias-label-secondary, var(--dsh-ideas-fb-fg-soft)); font-size: 10px; }

.dsh-ideas-health-triage-layout { display: grid; grid-template-columns: 132px 1fr; align-items: center; gap: 16px; }
.dsh-ideas-health-progress-ring { width: 132px; height: 132px; }
.dsh-ideas-health-triage-details { display: grid; gap: 11px; }
.dsh-ideas-health-mini-stat { display: flex; align-items: center; justify-content: space-between; gap: 8px; }
.dsh-ideas-health-mini-stat-label { color: var(--dsw-alias-label-secondary, var(--dsh-ideas-fb-fg-soft)); font-size: 11px; }
.dsh-ideas-health-mini-stat-value { font-size: 15px; font-weight: 720; }
.dsh-ideas-health-mini-bar { height: 5px; margin-top: 5px; border-radius: 99px; background: var(--dsh-ideas-chart-track); overflow: hidden; }
.dsh-ideas-health-mini-bar span { display: block; height: 100%; border-radius: inherit; transform-origin: left; }
.dsh-ideas-health-triage-cta { width: 100%; margin-top: 13px; padding: 8px 10px; border: 1px solid var(--dsw-alias-border-l, var(--dsh-ideas-fb-border)); border-radius: 8px; background: var(--dsh-ideas-chart-track); color: var(--dsw-alias-label-primary, var(--dsh-ideas-fb-fg)); font-size: 10px; font-weight: 650; cursor: pointer; }

.dsh-ideas-health-flow-stats { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 8px; margin-bottom: 12px; }
.dsh-ideas-health-flow-stat { display: grid; gap: 3px; padding: 8px 10px; border: 1px solid var(--dsw-alias-border-l, var(--dsh-ideas-fb-border)); border-radius: 8px; background: var(--dsh-ideas-chart-track); }
.dsh-ideas-health-flow-stat span { color: var(--dsw-alias-label-secondary, var(--dsh-ideas-fb-fg-soft)); font-size: 9px; }
.dsh-ideas-health-flow-stat b { font-size: 16px; line-height: 1; }
.dsh-ideas-health-flow-stat-warn b { color: color-mix(in srgb, var(--dsh-ideas-chart-amber) 65%, var(--dsh-ideas-fb-fg)); }
.dsh-ideas-health-flow-stat-ok b { color: color-mix(in srgb, var(--dsh-ideas-chart-green) 65%, var(--dsh-ideas-fb-fg)); }
.dsh-ideas-health-context-note { margin-bottom: 10px; padding: 7px 9px; border-radius: 7px; background: color-mix(in srgb, var(--dsh-ideas-chart-amber) 10%, transparent); color: var(--dsw-alias-label-secondary, var(--dsh-ideas-fb-fg-soft)); font-size: 10px; line-height: 1.4; }
.dsh-ideas-health-bar-chart { display: flex; align-items: flex-end; gap: 8px; height: 150px; padding-top: 8px; overflow-x: auto; border-bottom: 1px solid var(--dsw-alias-border-l, var(--dsh-ideas-fb-border)); }
.dsh-ideas-health-bar-col { display: flex; flex: 1; flex-direction: column; justify-content: flex-end; align-items: center; gap: 6px; min-width: 34px; height: 100%; }
.dsh-ideas-health-bar { position: relative; width: min(26px, 70%); border-radius: 5px 5px 2px 2px; background: linear-gradient(180deg, var(--dsh-ideas-chart-green), color-mix(in srgb, var(--dsh-ideas-chart-green) 55%, transparent)); transform-origin: bottom; }
.dsh-ideas-health-bar:hover { filter: brightness(1.15); }
.dsh-ideas-health-bar::after { content: attr(data-tooltip); position: absolute; bottom: calc(100% + 7px); left: 50%; transform: translateX(-50%) translateY(3px); padding: 4px 7px; border: 1px solid var(--dsw-alias-border-l, var(--dsh-ideas-fb-border)); border-radius: 6px; background: var(--dsw-alias-card-bg, var(--dsh-ideas-fb-bg)); color: var(--dsw-alias-label-primary, var(--dsh-ideas-fb-fg)); font-size: 9px; opacity: 0; pointer-events: none; transition: opacity .15s ease, transform .15s ease; white-space: nowrap; z-index: 4; }
.dsh-ideas-health-bar:hover::after,
.dsh-ideas-health-bar:focus-visible::after { opacity: 1; transform: translateX(-50%) translateY(0); }
.dsh-ideas-health-bar-label { color: var(--dsw-alias-label-secondary, var(--dsh-ideas-fb-fg-soft)); font-size: 9px; white-space: nowrap; }
.dsh-ideas-health-chart-foot { display: flex; align-items: center; justify-content: space-between; gap: 8px; margin-top: 9px; color: var(--dsw-alias-label-secondary, var(--dsh-ideas-fb-fg-soft)); font-size: 10px; }
.dsh-ideas-health-chart-key { display: inline-flex; align-items: center; gap: 5px; }
.dsh-ideas-health-chart-key i { width: 7px; height: 7px; border-radius: 2px; background: var(--dsh-ideas-chart-green); }

.dsh-ideas-health-age-summary { display: flex; align-items: baseline; gap: 7px; margin-bottom: 12px; }
.dsh-ideas-health-age-summary strong { font-size: 23px; letter-spacing: -.04em; }
.dsh-ideas-health-age-summary span { color: var(--dsw-alias-label-secondary, var(--dsh-ideas-fb-fg-soft)); font-size: 10px; }
.dsh-ideas-health-segmented { display: flex; height: 16px; border-radius: 6px; overflow: hidden; background: var(--dsh-ideas-chart-track); }
.dsh-ideas-health-segment { height: 100%; transform-origin: left; }
.dsh-ideas-health-age-legend { display: grid; gap: 9px; margin-top: 13px; }
.dsh-ideas-health-age-row { display: grid; grid-template-columns: 48px 1fr auto; align-items: center; gap: 9px; font-size: 10px; }
.dsh-ideas-health-age-row-label { color: var(--dsw-alias-label-secondary, var(--dsh-ideas-fb-fg-soft)); }

.dsh-ideas-health-rank-list { display: grid; gap: 11px; }
.dsh-ideas-health-rank-row { display: grid; grid-template-columns: minmax(80px, 1.1fr) minmax(70px, 2fr) 30px; align-items: center; gap: 10px; width: 100%; padding: 2px 3px; border: 0; border-radius: 7px; background: transparent; color: inherit; text-align: left; cursor: pointer; }
.dsh-ideas-health-rank-row:hover { background: var(--dsh-ideas-chart-track); }
.dsh-ideas-health-rank-row:disabled { cursor: default; }
.dsh-ideas-health-rank-label,
.dsh-ideas-health-tag-label { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: 11px; }
.dsh-ideas-health-tag-label { display: flex; align-items: center; gap: 6px; }
.dsh-ideas-health-tag-label i { width: 8px; height: 8px; border-radius: 3px; flex: none; }
.dsh-ideas-health-rank-track { height: 6px; border-radius: 99px; background: var(--dsh-ideas-chart-track); overflow: hidden; }
.dsh-ideas-health-rank-fill { height: 100%; border-radius: inherit; transform-origin: left; }
.dsh-ideas-health-rank-value { text-align: right; font-size: 11px; font-weight: 700; font-variant-numeric: tabular-nums; }
.dsh-ideas-health-workspace-scroll { overflow-x: auto; }
.dsh-ideas-health-workspace-table { width: 100%; min-width: 520px; border-collapse: collapse; font-size: 10px; }
.dsh-ideas-health-workspace-table th { padding: 0 6px 7px; color: var(--dsw-alias-label-secondary, var(--dsh-ideas-fb-fg-soft)); font-size: 9px; font-weight: 600; text-align: right; }
.dsh-ideas-health-workspace-table th:first-child { text-align: left; }
.dsh-ideas-health-workspace-table td { padding: 7px 6px; border-top: 1px solid var(--dsw-alias-border-l, var(--dsh-ideas-fb-border)); text-align: right; }
.dsh-ideas-health-workspace-table td:first-child { min-width: 120px; text-align: left; }
.dsh-ideas-health-workspace-name { max-width: 220px; padding: 0; overflow: hidden; border: 0; background: transparent; color: var(--dsw-alias-label-primary, var(--dsh-ideas-fb-fg)); font-size: 10px; text-align: left; text-overflow: ellipsis; white-space: nowrap; cursor: pointer; }
.dsh-ideas-health-workspace-name:hover { color: var(--dsh-ideas-chart-blue); text-decoration: underline; }
.dsh-ideas-health-workspace-open { display: inline-grid; grid-template-columns: minmax(40px, 90px) auto; align-items: center; gap: 6px; }
.dsh-ideas-health-workspace-open i { height: 5px; overflow: hidden; border-radius: 99px; background: var(--dsh-ideas-chart-track); }
.dsh-ideas-health-workspace-open i span { display: block; height: 100%; border-radius: inherit; background: var(--dsh-ideas-chart-blue); transform-origin: left; }
.dsh-ideas-health-workspace-metric { font-variant-numeric: tabular-nums; }

.dsh-ideas-health-activity-layout { display: grid; grid-template-columns: minmax(280px, 360px) minmax(0, 1fr); align-items: center; gap: 28px; }
.dsh-ideas-health-activity-heat { min-width: 0; }
.dsh-ideas-health-activity-panel { display: grid; gap: 18px; min-width: 0; padding-left: 20px; border-left: 1px solid var(--dsw-alias-border-l, var(--dsh-ideas-fb-border)); }
.dsh-ideas-health-heatmap-head { display: flex; align-items: center; justify-content: space-between; gap: 10px; margin-bottom: 11px; color: var(--dsw-alias-label-secondary, var(--dsh-ideas-fb-fg-soft)); font-size: 9px; }
.dsh-ideas-health-heatmap { display: grid; grid-auto-flow: column; grid-template-rows: repeat(7, 16px); grid-auto-columns: 16px; gap: 5px; overflow-x: auto; padding: 2px; border-radius: 4px; }
.dsh-ideas-health-heatmap:focus-visible { outline: 2px solid var(--dsh-ideas-chart-blue); outline-offset: 3px; }
.dsh-ideas-health-heat-cell-active { outline: 2px solid var(--dsw-alias-label-primary, var(--dsh-ideas-fb-fg)); outline-offset: 1px; }
.dsh-ideas-health-heat-readout { min-height: 16px; margin-top: 7px; color: var(--dsw-alias-label-secondary, var(--dsh-ideas-fb-fg-soft)); font-size: 10px; }
.dsh-ideas-health-heat-readout b { color: var(--dsw-alias-label-primary, var(--dsh-ideas-fb-fg)); }
.dsh-ideas-health-heat-cell { width: 16px; height: 16px; border-radius: 4px; border: 1px solid var(--dsh-ideas-fb-border); background: var(--dsh-ideas-chart-track); }
.dsh-ideas-health-heat-cell:hover { outline: 1px solid var(--dsw-alias-label-primary, var(--dsh-ideas-fb-fg)); }
.dsh-ideas-health-heat-cell[data-level="1"] { background: color-mix(in srgb, var(--dsh-ideas-chart-blue) 22%, var(--dsh-ideas-chart-track)); }
.dsh-ideas-health-heat-cell[data-level="2"] { background: color-mix(in srgb, var(--dsh-ideas-chart-blue) 44%, var(--dsh-ideas-chart-track)); }
.dsh-ideas-health-heat-cell[data-level="3"] { background: color-mix(in srgb, var(--dsh-ideas-chart-blue) 68%, var(--dsh-ideas-chart-track)); }
.dsh-ideas-health-heat-cell[data-level="4"] { background: var(--dsh-ideas-chart-blue); }
.dsh-ideas-health-heat-legend { display: flex; flex-wrap: wrap; align-items: center; gap: 5px; color: var(--dsw-alias-label-secondary, var(--dsh-ideas-fb-fg-soft)); font-size: 10px; }
.dsh-ideas-health-heat-legend i { width: 12px; height: 12px; border: 1px solid var(--dsh-ideas-fb-border); border-radius: 3px; background: var(--dsh-ideas-chart-track); }
.dsh-ideas-health-heat-legend i:nth-child(3) { background: color-mix(in srgb, var(--dsh-ideas-chart-blue) 22%, var(--dsh-ideas-chart-track)); }
.dsh-ideas-health-heat-legend i:nth-child(4) { background: color-mix(in srgb, var(--dsh-ideas-chart-blue) 44%, var(--dsh-ideas-chart-track)); }
.dsh-ideas-health-heat-legend i:nth-child(5) { background: color-mix(in srgb, var(--dsh-ideas-chart-blue) 68%, var(--dsh-ideas-chart-track)); }
.dsh-ideas-health-heat-legend i:nth-child(6) { background: var(--dsh-ideas-chart-blue); }
.dsh-ideas-health-activity-stats { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 10px; }
.dsh-ideas-health-activity-stat { display: grid; gap: 3px; min-width: 0; }
.dsh-ideas-health-activity-stat b { color: var(--dsw-alias-label-primary, var(--dsh-ideas-fb-fg)); font-size: 20px; line-height: 1; letter-spacing: -.03em; }
.dsh-ideas-health-activity-stat span { color: var(--dsw-alias-label-secondary, var(--dsh-ideas-fb-fg-soft)); font-size: 9px; }

.dsh-ideas-health-quality-list { display: grid; gap: 10px; }
.dsh-ideas-health-quality-row { display: grid; grid-template-columns: 25px 1fr auto 12px; align-items: center; gap: 9px; width: 100%; padding: 0; border: 0; background: transparent; color: inherit; text-align: left; cursor: pointer; }
.dsh-ideas-health-quality-row:disabled { cursor: default; }
.dsh-ideas-health-quality-row:not(:disabled):hover .dsh-ideas-health-quality-name { color: var(--dsh-ideas-chart-blue); }
.dsh-ideas-health-quality-samples { display: grid; gap: 5px; margin-top: 11px; padding-top: 10px; border-top: 1px solid var(--dsw-alias-border-l, var(--dsh-ideas-fb-border)); }
.dsh-ideas-health-quality-sample { overflow: hidden; padding: 5px 7px; border: 1px solid var(--dsw-alias-border-l, var(--dsh-ideas-fb-border)); border-radius: 6px; background: var(--dsh-ideas-chart-track); color: var(--dsw-alias-label-primary, var(--dsh-ideas-fb-fg)); font-size: 9px; text-align: left; text-overflow: ellipsis; white-space: nowrap; cursor: pointer; }
.dsh-ideas-health-quality-sample:hover { border-color: var(--dsh-ideas-chart-blue); }
.dsh-ideas-health-quality-chevron { display: grid; place-items: center; color: var(--dsw-alias-label-secondary, var(--dsh-ideas-fb-fg-soft)); transition: transform .18s ease; }
.dsh-ideas-health-quality-row[aria-expanded="true"] .dsh-ideas-health-quality-chevron { transform: rotate(90deg); }
.dsh-ideas-health-quality-row:disabled .dsh-ideas-health-quality-chevron { opacity: .35; }
.dsh-ideas-health-quality-icon { display: grid; place-items: center; width: 25px; height: 25px; border-radius: 8px; }
.dsh-ideas-health-quality-name { color: var(--dsw-alias-label-secondary, var(--dsh-ideas-fb-fg-soft)); font-size: 10px; }
.dsh-ideas-health-quality-value { font-size: 12px; font-weight: 720; }
.dsh-ideas-health-quality-warn { --quality-tone: var(--dsh-ideas-chart-amber); }
.dsh-ideas-health-quality-ok { --quality-tone: var(--dsh-ideas-chart-green); }
.dsh-ideas-health-quality-info { --quality-tone: var(--dsh-ideas-chart-blue); }
.dsh-ideas-health-quality-icon { color: var(--quality-tone); background: color-mix(in srgb, var(--quality-tone) 13%, transparent); }
.dsh-ideas-health-quality-foot { margin-top: 13px; padding-top: 11px; border-top: 1px solid var(--dsw-alias-border-l, var(--dsh-ideas-fb-border)); color: var(--dsw-alias-label-secondary, var(--dsh-ideas-fb-fg-soft)); font-size: 9px; }

@container (max-width: 1050px) {
  .dsh-ideas-health-figures { grid-template-columns: repeat(2, minmax(0, 1fr)); }
  .dsh-ideas-health-span-7,
  .dsh-ideas-health-span-5,
  .dsh-ideas-health-span-6,
  .dsh-ideas-health-span-8,
  .dsh-ideas-health-span-4 { grid-column: span 6; }
}

@container (max-width: 760px) {
  .dsh-ideas-health-header { align-items: flex-start; flex-direction: column; }
  .dsh-ideas-health-toolbar { align-items: flex-start; flex-direction: column; }
  .dsh-ideas-health-tag-filter { width: 100%; max-width: none; }
  .dsh-ideas-health-range-tabs { width: 100%; }
  .dsh-ideas-health-range-tab { flex: 1; padding-inline: 6px; }
  .dsh-ideas-health-span-7,
  .dsh-ideas-health-span-5,
  .dsh-ideas-health-span-6,
  .dsh-ideas-health-span-8,
  .dsh-ideas-health-span-4 { grid-column: span 12; }
}

@container (max-width: 600px) {
  .dsh-ideas-health-activity-layout { grid-template-columns: 1fr; }
  .dsh-ideas-health-activity-panel { padding-top: 14px; padding-left: 0; border-top: 1px solid var(--dsw-alias-border-l, var(--dsh-ideas-fb-border)); border-left: 0; }
}

@container (max-width: 480px) {
  .dsh-ideas-health-flow-layout,
  .dsh-ideas-health-triage-layout { grid-template-columns: 1fr; justify-items: center; }
  .dsh-ideas-health-legend,
  .dsh-ideas-health-triage-details { width: 100%; }
  .dsh-ideas-health-rank-row { grid-template-columns: minmax(70px, 1fr) minmax(60px, 1.4fr) 26px; gap: 8px; }
}

@media (prefers-reduced-motion: reduce) {
  .dsh-ideas-health,
  .dsh-ideas-health * {
    animation: none !important;
    transition: none !important;
    scroll-behavior: auto !important;
  }
}

/* Priorities view: the ranked open backlog. The wrapper is a flex column
   pinned to the board's remaining height (flex: 1) so a long backlog scrolls
   inside the panel instead of overflowing it; the hint stays put at the top,
   the list owns the scroll area. Delivered shares the same wrapper. */
.dsh-ideas-priorities {
  display: flex;
  flex-direction: column;
  flex: 1 1 0;
  min-height: 0;
  margin-top: 4px;
}

.dsh-ideas-priorities-hint {
  flex: none;
  margin: 4px 0 8px;
  font-size: 11px;
  color: var(--dsw-alias-label-secondary, var(--dsh-ideas-fb-fg-soft));
}

/* "All workspaces" mode (the board wraps the view with
   data-dsh-ideas-grouped): the whole block is ONE scroll surface and the
   per-workspace group headers stay with their rows, so the per-list scroll
   area is disabled and every group renders at its natural height. */
.dsh-ideas-priorities[data-dsh-ideas-grouped] {
  overflow-y: auto;
}

.dsh-ideas-priorities-group {
  display: flex;
  flex-direction: column;
  flex: 1 1 0;
  min-height: 0;
  margin-bottom: 8px;
}

.dsh-ideas-priorities-group-title {
  margin: 10px 0 4px;
  padding: 3px 8px;
  border-radius: 6px;
  border: 1px solid var(--dsw-alias-border-l3, var(--dsh-ideas-fb-border));
  background: var(--dsw-alias-bg-layer-2, var(--dsh-ideas-fb-layer2));
  color: var(--dsw-alias-label-secondary, var(--dsh-ideas-fb-fg-soft));
  font-size: 11px;
  font-weight: 600;
  text-transform: uppercase;
  letter-spacing: 0.04em;
}

.dsh-ideas-priorities[data-dsh-ideas-grouped] .dsh-ideas-priorities-list {
  flex: none;
  min-height: 0;
  overflow: visible;
}

/* In the grouped ("all workspaces") layout the sections stack at their
   natural height and the wrapper block scrolls; without this the flex:1
   below would split the wrapper height between the sections. */
.dsh-ideas-priorities[data-dsh-ideas-grouped] .dsh-ideas-priorities-group {
  flex: none;
}

.dsh-ideas-priorities-list {
  flex: 1 1 0;
  min-height: 0;
  overflow-y: auto;
  margin: 0;
  padding: 0 0 0 8px;
}

.dsh-ideas-priorities-row {
  display: flex;
  align-items: flex-start;
  gap: 8px;
  margin: 2px 0;
  padding: 6px 8px;
  border-radius: 8px;
  border: 1px solid var(--dsw-alias-border-l3, var(--dsh-ideas-fb-border));
  background: var(--dsw-alias-bg-layer-1, var(--dsh-ideas-fb-layer1));
}

/* While dragging, the hovered row shows the insertion point as an accent
   line: above the row (drop before it, cursor in the upper half) or below
   it (drop after it, cursor in the lower half). The shadow bleeds outside
   the opaque row surface, so it reads as a clean separator line. */
.dsh-ideas-priorities-row[data-drop-before] {
  box-shadow: 0 -2px 0 0 var(--dsw-alias-button-primary-fill, var(--dsw-alias-brand-primary, var(--dsh-ideas-fb-accent)));
}

.dsh-ideas-priorities-row[data-drop-after] {
  box-shadow: 0 2px 0 0 var(--dsw-alias-button-primary-fill, var(--dsw-alias-brand-primary, var(--dsh-ideas-fb-accent)));
}

.dsh-ideas-priorities-rank {
  flex: none;
  min-width: 22px;
  margin-top: 4px;
  text-align: center;
  font-size: 11px;
  font-weight: 700;
  color: var(--dsw-alias-label-secondary, var(--dsh-ideas-fb-fg-soft));
}

.dsh-ideas-priorities-grow {
  flex: 1 1 auto;
  min-width: 0;
}

.dsh-ideas-priorities-title {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  color: var(--dsw-alias-label-primary, var(--dsh-ideas-fb-fg));
  font-size: 12px;
  font-weight: 600;
  cursor: pointer;
}

.dsh-ideas-priorities-rationale {
  display: flex;
  align-items: baseline;
  gap: 6px;
  margin-top: 2px;
  font-size: 11px;
  color: var(--dsw-alias-label-secondary, var(--dsh-ideas-fb-fg-soft));
}

.dsh-ideas-priorities-rationale-label {
  flex: none;
  font-weight: 600;
  white-space: nowrap;
}

.dsh-ideas-priorities-rationale-text {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.dsh-ideas-priorities-actions {
  display: flex;
  gap: 4px;
  flex: none;
}

/* Run-state tags on the list rows: their own slot in the row's
   top-right corner, mirroring the Overview card header, and deliberately NOT
   part of the meta line. In the meta line they sat between the topic tags and
   the value/effort badges, where a quiet blue pill reads as one more topic
   label and the eye scans straight past it — a live acceptance run reported
   the "Running" tag as missing from a row that was showing it. The row is
   align-items: flex-start, so this item lands on the title line; the
   auto margin pushes it flush against the row actions. */
.dsh-ideas-row-state {
  display: flex;
  align-items: center;
  gap: 6px;
  flex-wrap: wrap;
  justify-content: flex-end;
  flex: none;
  margin-left: auto;
}

.dsh-ideas-priorities-move {
  min-width: 24px;
  padding: 2px 0;
  border-radius: 6px;
  border: 1px solid var(--dsw-alias-border-l3, var(--dsh-ideas-fb-border));
  background: transparent;
  color: var(--dsw-alias-label-primary, var(--dsh-ideas-fb-fg));
  font-size: 12px;
  cursor: pointer;
}

.dsh-ideas-priorities-move:disabled {
  opacity: 0.35;
  cursor: default;
}

/* Delivered stamp (Delivered log rows): a green delivery pill echoing the
   "status: DELIVERED YYYY-MM-DD" marker of the old IDEAS.md process. Green is
   a fixed hue (not the tag palette) so a delivery always reads as positive. */
.dsh-ideas-delivered-stamp {
  flex: none;
  padding: 1px 8px;
  border-radius: 999px;
  border: 1px solid color-mix(in srgb, hsl(150 55% 40%) 38%, transparent);
  background: color-mix(in srgb, hsl(150 55% 40%) 14%, var(--dsh-ideas-fb-layer2));
  color: color-mix(in srgb, hsl(150 50% 38%) 82%, var(--dsh-ideas-fb-fg));
  font-size: 11px;
  font-weight: 600;
  white-space: nowrap;
}

/* Neutral exit stamp: a manually archived (abandoned) idea in the log — same
   pill shape, muted so delivered rows keep the visual accent. */
.dsh-ideas-archived-stamp {
  flex: none;
  padding: 1px 8px;
  border-radius: 999px;
  border: 1px solid var(--dsw-alias-border-l3, var(--dsh-ideas-fb-border));
  background: var(--dsw-alias-bg-layer-3, var(--dsh-ideas-fb-layer3));
  color: var(--dsw-alias-label-tertiary, var(--dsh-ideas-fb-fg-soft));
  font-size: 11px;
  font-weight: 600;
  white-space: nowrap;
}

/* Delivered badge on an Archived kanban card: same green pill, so a
   delivered idea is visually distinct from a plain archived (abandoned) one.
   Rendered in the card header, to the right of the title. */
.dsh-ideas-delivered-badge {
  flex: none;
  padding: 1px 8px;
  border-radius: 999px;
  border: 1px solid color-mix(in srgb, hsl(150 55% 40%) 38%, transparent);
  background: color-mix(in srgb, hsl(150 55% 40%) 14%, var(--dsh-ideas-fb-layer2));
  color: color-mix(in srgb, hsl(150 50% 38%) 82%, var(--dsh-ideas-fb-fg));
  font-size: 11px;
  font-weight: 600;
  white-space: nowrap;
}

/* Under-review badge on a kanban card: amber pill marking the review gate
   (work finished, human acceptance pending). Rendered in the card header, to
   the right of the title. */
.dsh-ideas-review-badge {
  flex: none;
  padding: 1px 8px;
  border-radius: 999px;
  border: 1px solid color-mix(in srgb, hsl(38 92% 45%) 40%, transparent);
  background: color-mix(in srgb, hsl(38 92% 45%) 14%, var(--dsh-ideas-fb-layer2));
  color: color-mix(in srgb, hsl(38 88% 40%) 85%, var(--dsh-ideas-fb-fg));
  font-size: 11px;
  font-weight: 600;
  white-space: nowrap;
}

/* Failed-task badge on an OPEN kanban card: red pill marking that the last
   observed status of the linked TaskBoard card is failed. The idea
   deliberately stays in the backlog (a failed run delivered nothing) - the
   badge only makes the situation visible. Card header. */
.dsh-ideas-task-failed-badge {
  flex: none;
  padding: 1px 8px;
  border-radius: 999px;
  border: 1px solid color-mix(in srgb, hsl(0 72% 45%) 40%, transparent);
  background: color-mix(in srgb, hsl(0 72% 45%) 14%, var(--dsh-ideas-fb-layer2));
  color: color-mix(in srgb, hsl(0 70% 40%) 88%, var(--dsh-ideas-fb-fg));
  font-size: 11px;
  font-weight: 600;
  white-space: nowrap;
}

/* Running badge on a kanban card: blue pill marking a launch in flight.
   The mirror image of the failed badge - it is what keeps a card from
   looking ordinary the second after the Launch button was clicked, and what the
   session link below hangs from. Card header. */
.dsh-ideas-task-running-badge {
  flex: none;
  display: inline-flex;
  align-items: center;
  gap: 5px;
  padding: 1px 8px;
  border-radius: 999px;
  border: 1px solid color-mix(in srgb, hsl(210 80% 50%) 40%, transparent);
  background: color-mix(in srgb, hsl(210 80% 50%) 14%, var(--dsh-ideas-fb-layer2));
  color: color-mix(in srgb, hsl(210 78% 38%) 88%, var(--dsh-ideas-fb-fg));
  font-size: 11px;
  font-weight: 600;
  white-space: nowrap;
}

/* The pulsing dot inside the running badge. Motion is decorative and the only
   one on the board, so it is disabled wholesale under reduced-motion. */
.dsh-ideas-task-running-dot {
  width: 6px;
  height: 6px;
  border-radius: 50%;
  background: currentColor;
  animation: dsh-ideas-running-pulse 1.4s ease-in-out infinite;
}

@keyframes dsh-ideas-running-pulse {
  0%, 100% { opacity: 1; }
  50% { opacity: 0.25; }
}

@media (prefers-reduced-motion: reduce) {
  .dsh-ideas-task-running-dot { animation: none; opacity: 0.7; }
}

/* Stale badge on an OPEN idea: a deliberately quiet marker, not an
   alarm. Neutral ink, no fill, dashed edge - it says "this one has been quiet"
   without competing with the review gate's amber pill for attention. Rendered
   next to the run-state tags of the Overview card header and the Priorities
   rows, which is exactly the set of open-idea surfaces. */
.dsh-ideas-stale-badge {
  flex: none;
  padding: 1px 7px;
  border-radius: 999px;
  border: 1px dashed color-mix(in srgb, var(--dsh-ideas-fb-fg) 28%, transparent);
  color: color-mix(in srgb, var(--dsh-ideas-fb-fg) 62%, transparent);
  font-size: 11px;
  font-weight: 600;
  white-space: nowrap;
}

/* Delivery note: the one block that gives the review gate something
   to decide on. Sits below the description on the Overview card, above the
   verdict buttons in the editor, and under the exit stamp on a Delivered row.
   Left-ruled and recessed so it reads as quoted output from the run rather
   than as more of the idea's own prose. */
.dsh-ideas-delivery-note {
  display: flex;
  flex-direction: column;
  gap: 3px;
  margin: 6px 0 2px;
  padding: 6px 8px;
  border-left: 2px solid color-mix(in srgb, var(--dsh-ideas-fb-fg) 20%, transparent);
  border-radius: 4px;
  background: color-mix(in srgb, var(--dsh-ideas-fb-fg) 4%, transparent);
}

.dsh-ideas-delivery-note-label {
  color: color-mix(in srgb, var(--dsh-ideas-fb-fg) 55%, transparent);
  font-size: 10px;
  font-weight: 700;
  letter-spacing: 0.04em;
  text-transform: uppercase;
}

/* The harvested text. Clamped rather than truncated in JS: the note is bounded
   host-side, and a runaway model answer must still not push the verdict
   buttons off the card. */
.dsh-ideas-delivery-note-text {
  display: -webkit-box;
  -webkit-line-clamp: 6;
  -webkit-box-orient: vertical;
  overflow: hidden;
  color: color-mix(in srgb, var(--dsh-ideas-fb-fg) 88%, transparent);
  font-size: 12px;
  line-height: 1.45;
  white-space: pre-wrap;
  overflow-wrap: anywhere;
}

/* The "no note" line: italic and dimmer than the text, so an absent delivery
   is legible as an absence rather than read as an empty run. */
.dsh-ideas-delivery-note-empty {
  color: color-mix(in srgb, var(--dsh-ideas-fb-fg) 50%, transparent);
  font-size: 12px;
  font-style: italic;
}

/* Activity timeline: the editor's read-only record of what this
   idea has been through. Quieter than the delivery note — it is bookkeeping,
   not evidence — so it sits below the fields and above the verdict buttons and
   stays recessed. The list is capped in CSS only: the host already bounds the
   log to its last 50 entries. */
.dsh-ideas-activity {
  display: flex;
  flex-direction: column;
  gap: 3px;
  margin: 8px 0 2px;
  padding: 6px 8px;
  border: 1px solid color-mix(in srgb, var(--dsh-ideas-fb-fg) 12%, transparent);
  border-radius: 4px;
  background: color-mix(in srgb, var(--dsh-ideas-fb-fg) 3%, transparent);
}

.dsh-ideas-activity-label {
  color: color-mix(in srgb, var(--dsh-ideas-fb-fg) 55%, transparent);
  font-size: 10px;
  font-weight: 700;
  letter-spacing: 0.04em;
  text-transform: uppercase;
}

.dsh-ideas-activity-list {
  margin: 2px 0 0;
  padding: 0 0 0 2px;
  list-style: none;
  overflow-y: auto;
}

.dsh-ideas-activity-row {
  display: flex;
  flex-direction: column;
  gap: 1px;
  padding: 2px 0;
}

.dsh-ideas-activity-row + .dsh-ideas-activity-row {
  border-top: 1px solid color-mix(in srgb, var(--dsh-ideas-fb-fg) 7%, transparent);
}

.dsh-ideas-activity-when {
  color: color-mix(in srgb, var(--dsh-ideas-fb-fg) 48%, transparent);
  font-size: 10px;
  white-space: nowrap;
}

.dsh-ideas-activity-actor {
  font-weight: 600;
}

.dsh-ideas-activity-summary {
  color: color-mix(in srgb, var(--dsh-ideas-fb-fg) 82%, transparent);
  font-size: 12px;
  line-height: 1.4;
  overflow-wrap: anywhere;
}

/* The "N to review" badge on the sidebar panel row has NO rule here
   on purpose: it is painted inside the plugin's own glyph SVG (see
   panel-registration.tsx), which is the only DOM this plugin owns inside that
   shell-owned row. The panel-row contract has no badge seat and no badge prop,
   so taking the row box back is the only other way to draw one — and that would
   undo the panel registration this plugin exists to use. The pill hangs off the
   glyph's top-right corner through overflow:visible; a shell whose glyph span
   clipped its own overflow would silently drop it, which is a cosmetic
   degradation and never a broken row. */

/* "Open the session" affordance on a card whose run is in flight:
   the only way back into an execution the board started, whether it ran on a
   mirrored card or in a direct chat session. Renders beside the running
   badge, and degrades to nothing when the shell serves no sessions service. */
.dsh-ideas-open-session {
  flex: none;
  display: inline-flex;
  align-items: center;
  gap: 4px;
  padding: 1px 7px;
  border-radius: 999px;
  border: 1px solid transparent;
  background: none;
  color: color-mix(in srgb, hsl(210 78% 45%) 82%, var(--dsh-ideas-fb-fg));
  font: inherit;
  font-size: 11px;
  font-weight: 600;
  white-space: nowrap;
  cursor: pointer;
}

.dsh-ideas-open-session:hover {
  border-color: color-mix(in srgb, hsl(210 80% 50%) 40%, transparent);
  background: color-mix(in srgb, hsl(210 80% 50%) 12%, var(--dsh-ideas-fb-layer2));
}

.dsh-ideas-open-session:focus-visible {
  outline: 2px solid color-mix(in srgb, hsl(210 80% 50%) 70%, transparent);
  outline-offset: 1px;
}

/* Follow-up lineage chip on a child card: neutral pill referencing the parent
   idea the review rejected created it from ("suivi de #N"). */
.dsh-ideas-followup-badge {
  flex: none;
  padding: 1px 8px;
  border-radius: 999px;
  border: 1px solid color-mix(in srgb, hsl(250 40% 55%) 35%, transparent);
  background: color-mix(in srgb, hsl(250 40% 55%) 12%, var(--dsh-ideas-fb-layer2));
  color: color-mix(in srgb, hsl(250 45% 55%) 80%, var(--dsh-ideas-fb-fg));
  font-size: 11px;
  font-weight: 600;
  white-space: nowrap;
}

/* Small hint under a modal field (the suggested-rank explanation). */
.dsh-ideas-field-hint {
  margin-top: 4px;
  font-size: 11px;
  color: var(--dsw-alias-label-tertiary, var(--dsh-ideas-fb-fg-soft));
}

/* --- multi-select and bulk actions --- */

/* Per-row select box: a real checkbox-looking control that stays
   readable on a card surface and in both themes. The native appearance is
   dropped so the mark and the checked fill follow the skin tokens like every
   other control. The tick is a PSEUDO-ELEMENT, not a child span: this box
   renders on every card, and a second node per card is ~140 extra DOM nodes on
   each re-render of a full board. */
.dsh-ideas-select-box,
.dsh-ideas-select-box-checked {
  appearance: none;
  box-sizing: border-box;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 16px;
  height: 16px;
  margin: 2px 0 0;
  padding: 0;
  flex: none;
  border-radius: 4px;
  border: 1px solid var(--dsw-alias-border-l3, var(--dsh-ideas-fb-border));
  background: var(--dsw-alias-bg-layer-1, var(--dsh-ideas-fb-layer1));
  font-size: 11px;
  line-height: 1;
  cursor: pointer;
}

.dsh-ideas-select-box:hover {
  border-color: var(--dsw-alias-button-primary-fill, var(--dsw-alias-brand-primary, var(--dsh-ideas-fb-accent)));
}

.dsh-ideas-select-box-checked {
  background: var(--dsw-alias-button-primary-fill, var(--dsw-alias-brand-primary, var(--dsh-ideas-fb-accent)));
  border-color: transparent;
  color: var(--dsw-alias-label-primary-foreground, var(--dsh-ideas-fb-accent-fg));
  font-weight: 700;
}

.dsh-ideas-select-box-checked::after {
  /* CSS escape for U+2713 (the sheet stays pure ASCII); the TS template
     literal needs the doubled backslash to emit one. */
  content: '\\2713';
}

.dsh-ideas-select-box:focus-visible,
.dsh-ideas-select-box-checked:focus-visible {
  outline: 2px solid var(--dsw-alias-button-primary-fill, var(--dsw-alias-brand-primary, var(--dsh-ideas-fb-accent)));
  outline-offset: 1px;
}

/* Selected card: an accent edge, never a repaint of the whole card — the
   badges, tags and body of a selected row must stay exactly as readable as an
   unselected one. */
.dsh-ideas-card-selected {
  border-color: var(--dsw-alias-button-primary-fill, var(--dsw-alias-brand-primary, var(--dsh-ideas-fb-accent)));
  box-shadow:
    inset 3px 0 0 0 var(--dsw-alias-button-primary-fill, var(--dsw-alias-brand-primary, var(--dsh-ideas-fb-accent))),
    0 1px 2px var(--dsw-alias-border-l3, var(--dsh-ideas-fb-border));
}

/* Deep-link focus: the accent ring the board already paints for a
   focused field, drawn AROUND the card instead of on one control — so "this is
   where the link landed" reads exactly like keyboard focus and never like a
   selection the reader made (that keeps its own inset edge above). The ring is
   drawn on the wrapper because the inner card is clipped by the column's own
   rounded corners; an outline is not clipped by the scroll container, so the
   card stays visible at the top and bottom of a full column. */
.dsh-ideas-card-wrapper[data-dsh-ideas-focused] {
  outline: 2px solid var(--dsw-alias-button-primary-fill, var(--dsw-alias-brand-primary, var(--dsh-ideas-fb-accent)));
  outline-offset: -1px;
  border-radius: 10px;
}

.dsh-ideas-card-wrapper[data-dsh-ideas-focused] .dsh-ideas-card {
  border-color: var(--dsw-alias-button-primary-fill, var(--dsw-alias-brand-primary, var(--dsh-ideas-fb-accent)));
  box-shadow: 0 0 0 4px color-mix(in srgb, var(--dsw-alias-button-primary-fill, var(--dsh-alias-fb-accent)) 18%, transparent);
}

/* A deep-link that could not land: a quiet line, not the error box. It is an
   answer to a request the human made, not a failure of the Host. */
.dsh-ideas-focus-note {
  flex: none;
  padding: 6px 9px;
  border-radius: 8px;
  border: 1px solid var(--dsw-alias-border-l3, var(--dsh-ideas-fb-border));
  background: var(--dsw-alias-bg-layer-1, var(--dsh-ideas-fb-layer1));
  color: var(--dsw-alias-label-secondary, var(--dsh-ideas-fb-fg-soft));
  font-size: 12px;
}

/* Undo row: one quiet line naming the action an Undo reverses, the
   button that does it, and — after the click — a receipt that says which ideas
   went back and which were left alone. It is NOT a timed toast: an undo whose
   result the reader never saw is an undo they press twice. */
.dsh-ideas-undo-bar {
  display: flex;
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;
  flex: none;
  padding: 5px 8px;
  border-radius: 8px;
  border: 1px solid var(--dsw-alias-border-l3, var(--dsh-ideas-fb-border));
  background: var(--dsw-alias-bg-layer-1, var(--dsh-ideas-fb-layer1));
  font-size: 12px;
  color: var(--dsw-alias-label-secondary, var(--dsh-ideas-fb-fg-soft));
}

.dsh-ideas-undo-label {
  font-weight: 600;
  color: var(--dsw-alias-label-primary, var(--dsh-ideas-fb-fg));
}

.dsh-ideas-undo-hint {
  color: var(--dsw-alias-label-tertiary, var(--dsh-ideas-fb-fg-soft));
  background: none;
  border: none;
  padding: 0;
  font: inherit;
  cursor: pointer;
  text-decoration: underline;
}

/* The receipt: the sentence, then one line per idea the drift guard refused. */
.dsh-ideas-undo-result {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  flex-wrap: wrap;
}

.dsh-ideas-undo-refused {
  color: var(--dsw-alias-label-danger, var(--dsh-ideas-fb-danger));
}

/* A step the board could not post. Danger ink like a refusal, because the
   reader has the same problem either way: that idea was not put back. */
.dsh-ideas-undo-failed {
  color: var(--dsw-alias-label-danger, var(--dsh-ideas-fb-danger));
}

.dsh-ideas-undo-failed-note {
  font-style: italic;
}

/* Selection bar: one quiet row above the tab content, like the tag filter row
   above it. It is the place that states "N selected of M shown, in this scope",
   which is what makes a bulk action auditable before it is posted. */
.dsh-ideas-selection-bar {
  display: flex;
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;
  flex: none;
  padding: 5px 8px;
  border-radius: 8px;
  border: 1px solid var(--dsw-alias-border-l3, var(--dsh-ideas-fb-border));
  background: var(--dsw-alias-bg-layer-1, var(--dsh-ideas-fb-layer1));
  font-size: 12px;
  color: var(--dsw-alias-label-secondary, var(--dsh-ideas-fb-fg-soft));
}

.dsh-ideas-selection-count {
  font-weight: 600;
  color: var(--dsw-alias-label-primary, var(--dsh-ideas-fb-fg));
  white-space: nowrap;
}

/* The scope sentence ("workspace X · tags a, b · search …"): it may wrap, the
   count beside it never does. */
.dsh-ideas-selection-scope {
  min-width: 0;
  flex: 1 1 160px;
  overflow-wrap: anywhere;
  color: var(--dsw-alias-label-tertiary, var(--dsh-ideas-fb-fg-soft));
}

.dsh-ideas-selection-actions {
  display: flex;
  align-items: center;
  gap: 6px;
  flex-wrap: wrap;
  margin-left: auto;
}

/* Bulk report: the per-idea answer to a batch. Applied rows are a plain list;
   skipped and failed rows carry the accent/danger ink so a partial failure can
   never read as a blanket success. */
.dsh-ideas-bulk-summary {
  font-size: 13px;
  font-weight: 600;
  color: var(--dsw-alias-label-primary, var(--dsh-ideas-fb-fg));
}

.dsh-ideas-bulk-items {
  display: flex;
  flex-direction: column;
  gap: 4px;
  max-height: 220px;
  overflow-y: auto;
  padding: 6px 8px;
  border-radius: 8px;
  background: var(--dsw-alias-bg-layer-1, var(--dsh-ideas-fb-layer1));
}

.dsh-ideas-bulk-item {
  display: flex;
  align-items: baseline;
  gap: 8px;
  font-size: 12px;
  color: var(--dsw-alias-label-secondary, var(--dsh-ideas-fb-fg-soft));
}

.dsh-ideas-bulk-item-title {
  flex: 1 1 auto;
  min-width: 0;
  overflow-wrap: anywhere;
}

.dsh-ideas-bulk-item-reason,
.dsh-ideas-bulk-item-note {
  flex: none;
  max-width: 45%;
  overflow-wrap: anywhere;
  text-align: right;
}

.dsh-ideas-bulk-item-skipped .dsh-ideas-bulk-item-reason {
  color: var(--dsw-alias-label-tertiary, var(--dsh-ideas-fb-fg-soft));
}

.dsh-ideas-bulk-item-failed .dsh-ideas-bulk-item-reason {
  color: var(--dsw-alias-state-error-primary, var(--dsh-ideas-fb-danger));
}

.dsh-ideas-bulk-item-failed .dsh-ideas-bulk-item-note {
  font-style: italic;
  color: var(--dsw-alias-label-tertiary, var(--dsh-ideas-fb-fg-soft));
}

/* Progress of a running batch: the run is serial on purpose, so the author
   watches it settle idea by idea rather than waiting on one opaque request. */
.dsh-ideas-bulk-progress {
  padding: 8px 12px;
  border-radius: 8px;
  background: var(--dsw-alias-bg-layer-1, var(--dsh-ideas-fb-layer1));
  color: var(--dsw-alias-label-secondary, var(--dsh-ideas-fb-fg-soft));
  font-size: 12px;
}

.dsh-ideas-bulk-warning {
  margin-top: 4px;
  padding: 6px 8px;
  border-radius: 8px;
  background: var(--dsw-alias-warn-bg, color-mix(in srgb, var(--dsw-alias-state-warn-primary, var(--dsh-ideas-fb-accent)) 12%, transparent));
  color: var(--dsw-alias-label-primary, var(--dsh-ideas-fb-fg));
  font-size: 12px;
}

/* --- Portable synchronization (read-only preview, explicit decisions, apply) --- */

.dsh-ideas-sync {
  display: flex;
  flex-direction: column;
  gap: 12px;
  max-width: 760px;
}

.dsh-ideas-sync-title {
  margin: 0;
  font-size: 16px;
  font-weight: 600;
  color: var(--dsw-alias-label-primary, var(--dsh-ideas-fb-fg));
}

.dsh-ideas-sync-intro {
  margin: 0;
  font-size: 13px;
  line-height: 1.5;
  color: var(--dsw-alias-label-tertiary, var(--dsh-ideas-fb-fg-soft));
}

.dsh-ideas-sync-not-restore {
  margin: 0;
  padding: 8px 10px;
  border-radius: 8px;
  background: var(--dsw-alias-warn-bg, color-mix(in srgb, var(--dsw-alias-state-warn-primary, var(--dsh-ideas-fb-accent)) 12%, transparent));
  color: var(--dsw-alias-label-primary, var(--dsh-ideas-fb-fg));
  font-size: 12px;
  line-height: 1.45;
}

.dsh-ideas-sync-form {
  display: flex;
  flex-direction: column;
  gap: 8px;
  padding: 12px 16px;
}

.dsh-ideas-sync-form-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  flex-wrap: wrap;
}

.dsh-ideas-sync-form-row .dsh-ideas-settings-select {
  max-width: 360px;
}

.dsh-ideas-sync-consent {
  display: flex;
  align-items: flex-start;
  gap: 8px;
  font-size: 12px;
  line-height: 1.45;
  color: var(--dsw-alias-label-secondary, var(--dsh-ideas-fb-fg-soft));
}

.dsh-ideas-sync-consent input {
  margin-top: 3px;
  flex: none;
}

.dsh-ideas-sync-actions {
  display: flex;
  align-items: center;
  justify-content: flex-end;
  gap: 8px;
  flex-wrap: wrap;
}

.dsh-ideas-sync-key {
  font-family: var(--dsw-font-mono, monospace);
  font-size: 11px;
  overflow-wrap: anywhere;
  color: var(--dsw-alias-label-secondary, var(--dsh-ideas-fb-fg-soft));
}

.dsh-ideas-sync-pairing {
  display: flex;
  flex-direction: column;
  gap: 6px;
  margin: 0 16px 8px;
  padding: 10px;
  border: 1px solid var(--dsw-alias-border-primary, var(--dsh-ideas-fb-border));
  border-radius: 8px;
  background: var(--dsw-alias-surface-raised, var(--dsh-ideas-fb-surface));
}

.dsh-ideas-sync-pairing-grid {
  display: grid;
  grid-template-columns: minmax(120px, 0.35fr) minmax(0, 1fr);
  gap: 4px 12px;
  align-items: start;
  font-size: 12px;
  line-height: 1.45;
}

.dsh-ideas-sync-pairing-grid code {
  min-width: 0;
  overflow-wrap: anywhere;
  color: var(--dsw-alias-label-primary, var(--dsh-ideas-fb-fg));
}

.dsh-ideas-sync-import-notice {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  flex-wrap: wrap;
  margin-top: 8px;
  padding: 10px;
  border: 1px solid var(--dsw-alias-state-accent-primary, var(--dsh-ideas-fb-accent));
  border-radius: 8px;
  background: var(--dsw-alias-accent-bg, color-mix(in srgb, var(--dsw-alias-state-accent-primary, var(--dsh-ideas-fb-accent)) 12%, transparent));
  color: var(--dsw-alias-label-primary, var(--dsh-ideas-fb-fg));
  font-size: 12px;
  line-height: 1.45;
}

.dsh-ideas-sync-summary {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(120px, 1fr));
  gap: 8px;
  padding: 12px 16px;
}

.dsh-ideas-sync-figure {
  display: flex;
  flex-direction: column;
  gap: 2px;
  min-width: 0;
  padding: 8px 10px;
  border: 1px solid var(--dsw-alias-border-l, var(--dsh-ideas-fb-border));
  border-radius: 8px;
  background: var(--dsw-alias-bg-layer-1, var(--dsh-ideas-fb-layer1));
}

.dsh-ideas-sync-figure-label {
  font-size: 10px;
  text-transform: uppercase;
  letter-spacing: 0.04em;
  color: var(--dsw-alias-label-secondary, var(--dsh-ideas-fb-fg-soft));
}

.dsh-ideas-sync-figure-value {
  font-size: 17px;
  font-weight: 600;
  color: var(--dsw-alias-label-primary, var(--dsh-ideas-fb-fg));
}

.dsh-ideas-sync-list {
  display: flex;
  flex-direction: column;
  gap: 6px;
  max-height: 260px;
  overflow-y: auto;
  padding: 0 16px 12px;
}

.dsh-ideas-sync-operation {
  display: flex;
  align-items: baseline;
  gap: 8px;
  padding: 6px 8px;
  border-radius: 6px;
  background: var(--dsw-alias-bg-layer-1, var(--dsh-ideas-fb-layer1));
  font-size: 12px;
  color: var(--dsw-alias-label-secondary, var(--dsh-ideas-fb-fg-soft));
}

.dsh-ideas-sync-operation-action {
  flex: none;
  min-width: 70px;
  font-weight: 600;
  color: var(--dsw-alias-label-primary, var(--dsh-ideas-fb-fg));
}

.dsh-ideas-sync-operation-title {
  flex: 1 1 auto;
  min-width: 0;
  overflow-wrap: anywhere;
}

.dsh-ideas-sync-bulk-actions {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  flex-wrap: wrap;
  padding: 0 16px 8px;
}

.dsh-ideas-sync-bulk-confirm {
  display: flex;
  flex-direction: column;
  gap: 8px;
  margin: 0 16px 8px;
  padding: 10px;
  border: 1px solid var(--dsw-alias-state-warn-primary, var(--dsh-ideas-fb-accent));
  border-radius: 8px;
  background: var(--dsw-alias-warn-bg, color-mix(in srgb, var(--dsw-alias-state-warn-primary, var(--dsh-ideas-fb-accent)) 12%, transparent));
  color: var(--dsw-alias-label-primary, var(--dsh-ideas-fb-fg));
  font-size: 12px;
  line-height: 1.45;
}

.dsh-ideas-sync-conflicts {
  display: flex;
  flex-direction: column;
  gap: 8px;
  padding: 0 16px 12px;
  max-height: 520px;
  overflow-y: auto;
}

.dsh-ideas-sync-conflict {
  display: flex;
  flex-direction: column;
  gap: 8px;
  padding: 10px;
  border: 1px solid var(--dsw-alias-state-warn-primary, var(--dsh-ideas-fb-accent));
  border-radius: 8px;
  background: var(--dsw-alias-bg-layer-1, var(--dsh-ideas-fb-layer1));
}

.dsh-ideas-sync-conflict-heading {
  display: flex;
  flex-direction: column;
  gap: 2px;
  font-size: 12px;
  color: var(--dsw-alias-label-primary, var(--dsh-ideas-fb-fg));
}

.dsh-ideas-sync-conflict-kind {
  font-size: 11px;
  color: var(--dsw-alias-label-secondary, var(--dsh-ideas-fb-fg-soft));
}

.dsh-ideas-sync-conflict-values {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 8px;
}

.dsh-ideas-sync-conflict-value {
  display: flex;
  flex-direction: column;
  gap: 4px;
  min-width: 0;
}

.dsh-ideas-sync-conflict-label {
  font-size: 10px;
  font-weight: 600;
  text-transform: uppercase;
  letter-spacing: 0.04em;
  color: var(--dsw-alias-label-secondary, var(--dsh-ideas-fb-fg-soft));
}

.dsh-ideas-sync-conflict-value pre {
  margin: 0;
  max-height: 180px;
  overflow: auto;
  padding: 8px;
  border-radius: 6px;
  background: var(--dsw-alias-bg-layer-3, var(--dsh-ideas-fb-layer3));
  color: var(--dsw-alias-label-primary, var(--dsh-ideas-fb-fg));
  font-family: var(--dsw-font-mono, monospace);
  font-size: 11px;
  white-space: pre-wrap;
  overflow-wrap: anywhere;
}

.dsh-ideas-sync-conflict-choices {
  display: flex;
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;
}

.dsh-ideas-sync-conflict-choices .dsh-ideas-settings-select {
  max-width: 280px;
}

.dsh-ideas-sync-truncated {
  font-size: 11px;
  font-style: italic;
  color: var(--dsw-alias-label-tertiary, var(--dsh-ideas-fb-fg-soft));
}

.dsh-ideas-sync-duplicates {
  display: flex;
  flex-direction: column;
  gap: 4px;
  margin: 0;
  padding: 0 16px 12px;
  list-style: none;
  font-size: 12px;
  color: var(--dsw-alias-label-secondary, var(--dsh-ideas-fb-fg-soft));
}

.dsh-ideas-sync-success {
  display: flex;
  flex-direction: column;
  gap: 8px;
  padding: 12px 16px;
  color: var(--dsw-alias-label-primary, var(--dsh-ideas-fb-fg));
  font-size: 12px;
}

.dsh-ideas-sync-success-summary {
  font-weight: 600;
}

@media (max-width: 620px) {
  .dsh-ideas-sync-conflict-values {
    grid-template-columns: 1fr;
  }
}

/* --- About panel (standardized plugin settings section) --- */

.dsh-plugin-about-panel {
  display: flex;
  flex-direction: column;
  gap: 12px;
  padding: 16px 20px 12px;
  color: var(--dsw-alias-label-primary, var(--dsh-ideas-fb-fg));
  font-family: var(--dsw-font-family);
}

.dsh-plugin-about-header {
  display: flex;
  align-items: center;
  gap: 8px;
  font-size: 14px;
}

.dsh-plugin-about-repo-link {
  color: var(--dsw-alias-color-accent, var(--dsh-ideas-fb-accent));
  text-decoration: none;
  font-weight: 500;
  word-break: break-all;
}

.dsh-plugin-about-repo-link:hover {
  text-decoration: underline;
}

.dsh-plugin-about-details {
  display: flex;
  flex-direction: column;
  gap: 6px;
  padding: 12px 0;
  border-top: 1px solid var(--dsw-alias-border-l3, var(--dsh-ideas-fb-border));
  border-bottom: 1px solid var(--dsw-alias-border-l3, var(--dsh-ideas-fb-border));
  font-size: 13px;
}

.dsh-plugin-about-row {
  display: flex;
  gap: 8px;
}

.dsh-plugin-about-label {
  flex: none;
  min-width: 110px;
  font-weight: 600;
  color: var(--dsw-alias-label-secondary, var(--dsh-ideas-fb-fg-soft));
}

.dsh-plugin-about-value {
  flex: 1;
  word-break: break-word;
}

.dsh-plugin-about-support {
  margin: 12px 0 0;
  color: var(--dsw-alias-label-secondary, var(--dsh-ideas-fb-muted));
  font-size: 12px;
  line-height: 1.5;
}

.dsh-plugin-about-support a {
  color: var(--dsw-alias-state-accent-primary, var(--dsh-ideas-fb-accent));
  text-decoration: none;
}

.dsh-plugin-about-support a:hover {
  text-decoration: underline;
}

.dsh-plugin-about-star-icon {
  width: 14px;
  height: 14px;
  vertical-align: -2px;
  fill: #f5c518;
}

.dsh-plugin-about-check-update {
  align-self: flex-start;
  padding: 6px 14px;
  border: 1px solid var(--dsw-alias-border-l3, var(--dsh-ideas-fb-border));
  border-radius: 6px;
  background: var(--dsw-alias-bg-layer-2, var(--dsh-ideas-fb-layer2));
  color: var(--dsw-alias-label-primary, var(--dsh-ideas-fb-fg));
  font-size: 13px;
  font-weight: 500;
  cursor: pointer;
  transition: background-color 0.12s ease;
}

.dsh-plugin-about-check-update:hover {
  background: var(--dsw-alias-bg-layer-3, var(--dsh-ideas-fb-layer3));
}

.dsh-plugin-about-check-update:active {
  border-color: var(--dsw-alias-color-accent, var(--dsh-ideas-fb-accent));
}
`

/** Class map consumed by the panel registration and the board JSX. */
export const classes = {
  boardView: 'dsh-ideas-board-view',
  board: 'dsh-ideas-board',
  boardHeader: 'dsh-ideas-board-header',
  boardTitle: 'dsh-ideas-board-title',
  backButton: 'dsh-ideas-back-button',
  detailMeta: 'dsh-ideas-detail-meta',
  search: 'dsh-ideas-search',
  jump: 'dsh-ideas-jump',
  jumpInput: 'dsh-ideas-jump-input',
  jumpGo: 'dsh-ideas-jump-go',
  workspaceSelect: 'dsh-ideas-workspace-select',
  mdToggle: 'dsh-ideas-md-toggle',
  mdToggleButton: 'dsh-ideas-md-toggle-button',
  mdToggleActive: 'dsh-ideas-md-toggle-active',
  primaryButton: 'dsh-ideas-primary-button',
  ghostButton: 'dsh-ideas-ghost-button',
  settingsGear: 'dsh-ideas-settings-gear',
  error: 'dsh-ideas-error',
  focusNote: 'dsh-ideas-focus-note',
  launchGate: 'dsh-ideas-launch-gate',
  launchGateActions: 'dsh-ideas-launch-gate-actions',
  defaultModelActions: 'dsh-ideas-default-model-actions',
  columns: 'dsh-ideas-columns',
  column: 'dsh-ideas-column',
  columnHeader: 'dsh-ideas-column-header',
  columnTitle: 'dsh-ideas-column-title',
  columnCount: 'dsh-ideas-column-count',
  quickAdd: 'dsh-ideas-quick-add',
  columnBody: 'dsh-ideas-column-body',
  columnResizer: 'dsh-ideas-column-resizer',
  // the scrollable sizer of a windowed column. Its height is the
  // whole column; its children are only the cards inside the window.
  virtualList: 'dsh-ideas-virtual-list',
  openColumnNotice: 'dsh-ideas-open-column-notice',
  empty: 'dsh-ideas-empty',
  card: 'dsh-ideas-card',
  cardHeader: 'dsh-ideas-card-header',
  cardBadges: 'dsh-ideas-card-badges',
  cardTitle: 'dsh-ideas-card-title',
  cardNumber: 'dsh-ideas-card-number',
  cardGrip: 'dsh-ideas-card-grip',
  cardBody: 'dsh-ideas-card-body',
  bodyClickable: 'dsh-ideas-body-clickable',
  markdownBody: 'dsh-ideas-markdown-body',
  cardMeta: 'dsh-ideas-card-meta',
  tag: 'dsh-ideas-tag',
  score: 'dsh-ideas-score',
  workspaceChip: 'dsh-ideas-workspace-chip',
  updated: 'dsh-ideas-updated',
  overlay: 'dsh-ideas-overlay',
  modal: 'dsh-ideas-modal',
  modalTitle: 'dsh-ideas-modal-title',
  field: 'dsh-ideas-field',
  fieldRow: 'dsh-ideas-field-row',
  fieldRowBetween: 'dsh-ideas-field-row-between',
  modelRow: 'dsh-ideas-model-row',
  rankLevelRow: 'dsh-ideas-rank-level-row',
  fieldLabel: 'dsh-ideas-field-label',
  input: 'dsh-ideas-input',
  textarea: 'dsh-ideas-textarea',
  bodyTextarea: 'dsh-ideas-body-textarea',
  select: 'dsh-ideas-select',
  preview: 'dsh-ideas-preview',
  modalActions: 'dsh-ideas-modal-actions',
  editActions: 'dsh-ideas-edit-actions',
  tagFilterRow: 'dsh-ideas-tag-filter-row',
  tagFilterLabel: 'dsh-ideas-tag-filter-label',
  tagFilterSearch: 'dsh-ideas-tag-filter-search',
  tagFilterChips: 'dsh-ideas-tag-filter-chips',
  tagFilterNoMatch: 'dsh-ideas-tag-filter-no-match',
  settingsSection: 'dsh-ideas-settings-section',
  settingsTitle: 'dsh-ideas-settings-title',
  settingsIntro: 'dsh-ideas-settings-intro',
  settingsCard: 'dsh-ideas-settings-card',
  settingsGroup: 'dsh-ideas-settings-group',
  settingsRow: 'dsh-ideas-settings-row',
  settingsRowText: 'dsh-ideas-settings-row-text',
  settingsRowTextWithTitleControl: 'dsh-ideas-settings-row-text-with-title-control',
  settingsRowHeading: 'dsh-ideas-settings-row-heading',
  settingsRowTitle: 'dsh-ideas-settings-row-title',
  settingsRowDesc: 'dsh-ideas-settings-row-desc',
  settingsNumber: 'dsh-ideas-settings-number',
  settingsSelect: 'dsh-ideas-settings-select',
  settingsToggle: 'dsh-ideas-settings-toggle',
  settingsError: 'dsh-ideas-settings-error',
  settingsNote: 'dsh-ideas-settings-note',
  backupActions: 'dsh-ideas-backup-actions',
  backupList: 'dsh-ideas-backup-list',
  backupItem: 'dsh-ideas-backup-item',
  backupItemMeta: 'dsh-ideas-backup-item-meta',
  backupItemActions: 'dsh-ideas-backup-item-actions',
  backupStatus: 'dsh-ideas-backup-status',
  backupStatusWarn: 'dsh-ideas-backup-status-warn',
  backupDownload: 'dsh-ideas-backup-download',
  backupFile: 'dsh-ideas-backup-file',
  filterChip: 'dsh-ideas-filter-chip',
  filterChipActive: 'dsh-ideas-filter-chip-active',
  dragHint: 'dsh-ideas-drag-hint',
  cardWrapper: 'dsh-ideas-card-wrapper',
  cardSelected: 'dsh-ideas-card-selected',
  selectBox: 'dsh-ideas-select-box',
  selectBoxChecked: 'dsh-ideas-select-box-checked',
  selectionBar: 'dsh-ideas-selection-bar',
  selectionCount: 'dsh-ideas-selection-count',
  selectionScope: 'dsh-ideas-selection-scope',
  selectionActions: 'dsh-ideas-selection-actions',
  bulkSummary: 'dsh-ideas-bulk-summary',
  bulkItems: 'dsh-ideas-bulk-items',
  bulkItem: 'dsh-ideas-bulk-item',
  bulkItemApplied: 'dsh-ideas-bulk-item-applied',
  bulkItemSkipped: 'dsh-ideas-bulk-item-skipped',
  bulkItemFailed: 'dsh-ideas-bulk-item-failed',
  bulkItemTitle: 'dsh-ideas-bulk-item-title',
  bulkItemReason: 'dsh-ideas-bulk-item-reason',
  bulkItemNote: 'dsh-ideas-bulk-item-note',
  bulkProgress: 'dsh-ideas-bulk-progress',
  bulkWarning: 'dsh-ideas-bulk-warning',
  undoBar: 'dsh-ideas-undo-bar',
  undoLabel: 'dsh-ideas-undo-label',
  undoHint: 'dsh-ideas-undo-hint',
  undoResult: 'dsh-ideas-undo-result',
  undoRefused: 'dsh-ideas-undo-refused',
  undoFailed: 'dsh-ideas-undo-failed',
  undoFailedNote: 'dsh-ideas-undo-failed-note',
  cardActions: 'dsh-ideas-card-actions',
  actionButton: 'dsh-ideas-action-button',
  dangerButton: 'dsh-ideas-danger-button',
  confirmLabel: 'dsh-ideas-confirm-label',
  tabs: 'dsh-ideas-tabs',
  tab: 'dsh-ideas-tab',
  tabActive: 'dsh-ideas-tab-active',
  priorities: 'dsh-ideas-priorities',
  prioritiesHint: 'dsh-ideas-priorities-hint',
  prioritiesGroup: 'dsh-ideas-priorities-group',
  prioritiesGroupTitle: 'dsh-ideas-priorities-group-title',
  prioritiesList: 'dsh-ideas-priorities-list',
  prioritiesRow: 'dsh-ideas-priorities-row',
  prioritiesRank: 'dsh-ideas-priorities-rank',
  prioritiesGrow: 'dsh-ideas-priorities-grow',
  prioritiesTitle: 'dsh-ideas-priorities-title',
  prioritiesRationale: 'dsh-ideas-priorities-rationale',
  prioritiesRationaleLabel: 'dsh-ideas-priorities-rationale-label',
  prioritiesRationaleText: 'dsh-ideas-priorities-rationale-text',
  prioritiesActions: 'dsh-ideas-priorities-actions',
  rowState: 'dsh-ideas-row-state',
  prioritiesMove: 'dsh-ideas-priorities-move',
  deliveredStamp: 'dsh-ideas-delivered-stamp',
  deliveredBadge: 'dsh-ideas-delivered-badge',
  archivedStamp: 'dsh-ideas-archived-stamp',
  reviewBadge: 'dsh-ideas-review-badge',
  taskFailedBadge: 'dsh-ideas-task-failed-badge',
  taskRunningBadge: 'dsh-ideas-task-running-badge',
  taskRunningDot: 'dsh-ideas-task-running-dot',
  openSession: 'dsh-ideas-open-session',
  followUpBadge: 'dsh-ideas-followup-badge',
  staleBadge: 'dsh-ideas-stale-badge',
  deliveryNote: 'dsh-ideas-delivery-note',
  deliveryNoteLabel: 'dsh-ideas-delivery-note-label',
  deliveryNoteText: 'dsh-ideas-delivery-note-text',
  deliveryNoteEmpty: 'dsh-ideas-delivery-note-empty',
  activity: 'dsh-ideas-activity',
  activityLabel: 'dsh-ideas-activity-label',
  activityList: 'dsh-ideas-activity-list',
  activityRow: 'dsh-ideas-activity-row',
  activityWhen: 'dsh-ideas-activity-when',
  activityActor: 'dsh-ideas-activity-actor',
  activitySummary: 'dsh-ideas-activity-summary',
  tabCount: 'dsh-ideas-tab-count',
  health: 'dsh-ideas-health',
  healthHeader: 'dsh-ideas-health-header',
  healthEyebrow: 'dsh-ideas-health-eyebrow',
  healthTitle: 'dsh-ideas-health-title',
  healthDesc: 'dsh-ideas-health-desc',
  healthScope: 'dsh-ideas-health-scope',
  healthScopeDot: 'dsh-ideas-health-scope-dot',
  healthToolbar: 'dsh-ideas-health-toolbar',
  healthTagFilter: 'dsh-ideas-health-tag-filter',
  healthGuide: 'dsh-ideas-health-guide',
  healthGuideBody: 'dsh-ideas-health-guide-body',
  healthRangeTabs: 'dsh-ideas-health-range-tabs',
  healthRangeTab: 'dsh-ideas-health-range-tab',
  healthRefresh: 'dsh-ideas-health-refresh',
  healthRefreshButton: 'dsh-ideas-health-refresh-button',
  healthFigures: 'dsh-ideas-health-figures',
  healthKpi: 'dsh-ideas-health-kpi',
  healthKpiTop: 'dsh-ideas-health-kpi-top',
  healthKpiLabel: 'dsh-ideas-health-kpi-label',
  healthKpiIcon: 'dsh-ideas-health-kpi-icon',
  healthKpiValue: 'dsh-ideas-health-kpi-value',
  healthKpiHint: 'dsh-ideas-health-kpi-hint',
  healthStale: 'dsh-ideas-health-stale',
  healthSrOnly: 'dsh-ideas-health-sr-only',
  healthMore: 'dsh-ideas-health-more',
  healthNote: 'dsh-ideas-health-note',
  healthGrid: 'dsh-ideas-health-grid',
  healthSpan7: 'dsh-ideas-health-span-7',
  healthSpan5: 'dsh-ideas-health-span-5',
  healthSpan6: 'dsh-ideas-health-span-6',
  healthSpan8: 'dsh-ideas-health-span-8',
  healthSpan4: 'dsh-ideas-health-span-4',
  healthCard: 'dsh-ideas-health-card',
  healthCardHead: 'dsh-ideas-health-card-head',
  healthCardTitle: 'dsh-ideas-health-card-title',
  healthCardSub: 'dsh-ideas-health-card-sub',
  healthCardAction: 'dsh-ideas-health-card-action',
  healthFlowLayout: 'dsh-ideas-health-flow-layout',
  healthDonut: 'dsh-ideas-health-donut',
  healthDonutTrack: 'dsh-ideas-health-donut-track',
  healthDonutOpen: 'dsh-ideas-health-donut-open',
  healthDonutOpenActive: 'dsh-ideas-health-donut-open-active',
  healthDonutReview: 'dsh-ideas-health-donut-review',
  healthDonutReviewActive: 'dsh-ideas-health-donut-review-active',
  healthDonutCenter: 'dsh-ideas-health-donut-center',
  healthDonutValue: 'dsh-ideas-health-donut-value',
  healthDonutLabel: 'dsh-ideas-health-donut-label',
  healthLegend: 'dsh-ideas-health-legend',
  healthLegendRow: 'dsh-ideas-health-legend-row',
  healthLegendRowActive: 'dsh-ideas-health-legend-row-active',
  healthLegendDot: 'dsh-ideas-health-legend-dot',
  healthLegendName: 'dsh-ideas-health-legend-name',
  healthLegendValue: 'dsh-ideas-health-legend-value',
  healthFlowNote: 'dsh-ideas-health-flow-note',
  healthTriageLayout: 'dsh-ideas-health-triage-layout',
  healthProgressRing: 'dsh-ideas-health-progress-ring',
  healthRingTrack: 'dsh-ideas-health-ring-track',
  healthRingProgress: 'dsh-ideas-health-ring-progress',
  healthRingCenter: 'dsh-ideas-health-ring-center',
  healthRingValue: 'dsh-ideas-health-ring-value',
  healthRingLabel: 'dsh-ideas-health-ring-label',
  healthTriageDetails: 'dsh-ideas-health-triage-details',
  healthMiniStat: 'dsh-ideas-health-mini-stat',
  healthMiniStatLabel: 'dsh-ideas-health-mini-stat-label',
  healthMiniStatValue: 'dsh-ideas-health-mini-stat-value',
  healthMiniBar: 'dsh-ideas-health-mini-bar',
  healthTriageCta: 'dsh-ideas-health-triage-cta',
  healthBarChart: 'dsh-ideas-health-bar-chart',
  healthFlowStats: 'dsh-ideas-health-flow-stats',
  healthFlowStat: 'dsh-ideas-health-flow-stat',
  healthFlowStatWarn: 'dsh-ideas-health-flow-stat-warn',
  healthFlowStatOk: 'dsh-ideas-health-flow-stat-ok',
  healthContextNote: 'dsh-ideas-health-context-note',
  healthBarCol: 'dsh-ideas-health-bar-col',
  healthBar: 'dsh-ideas-health-bar',
  healthBarLabel: 'dsh-ideas-health-bar-label',
  healthChartFoot: 'dsh-ideas-health-chart-foot',
  healthChartKey: 'dsh-ideas-health-chart-key',
  healthAgeSummary: 'dsh-ideas-health-age-summary',
  healthSegmented: 'dsh-ideas-health-segmented',
  healthSegment: 'dsh-ideas-health-segment',
  healthAgeLegend: 'dsh-ideas-health-age-legend',
  healthAgeRow: 'dsh-ideas-health-age-row',
  healthAgeRowLabel: 'dsh-ideas-health-age-row-label',
  healthRankList: 'dsh-ideas-health-rank-list',
  healthRankRow: 'dsh-ideas-health-rank-row',
  healthRankLabel: 'dsh-ideas-health-rank-label',
  healthTagLabel: 'dsh-ideas-health-tag-label',
  healthRankTrack: 'dsh-ideas-health-rank-track',
  healthRankFill: 'dsh-ideas-health-rank-fill',
  healthRankValue: 'dsh-ideas-health-rank-value',
  healthWorkspaceTable: 'dsh-ideas-health-workspace-table',
  healthWorkspaceScroll: 'dsh-ideas-health-workspace-scroll',
  healthWorkspaceName: 'dsh-ideas-health-workspace-name',
  healthWorkspaceOpen: 'dsh-ideas-health-workspace-open',
  healthWorkspaceMetric: 'dsh-ideas-health-workspace-metric',
  healthHeatmapHead: 'dsh-ideas-health-heatmap-head',
  healthHeatmap: 'dsh-ideas-health-heatmap',
  healthHeatCell: 'dsh-ideas-health-heat-cell',
  healthHeatCellActive: 'dsh-ideas-health-heat-cell-active',
  healthHeatReadout: 'dsh-ideas-health-heat-readout',
  healthHeatLegend: 'dsh-ideas-health-heat-legend',
  healthActivityLayout: 'dsh-ideas-health-activity-layout',
  healthActivityHeat: 'dsh-ideas-health-activity-heat',
  healthActivityPanel: 'dsh-ideas-health-activity-panel',
  healthActivityStats: 'dsh-ideas-health-activity-stats',
  healthActivityStat: 'dsh-ideas-health-activity-stat',
  healthQualityList: 'dsh-ideas-health-quality-list',
  healthQualityRow: 'dsh-ideas-health-quality-row',
  healthQualityIcon: 'dsh-ideas-health-quality-icon',
  healthQualityName: 'dsh-ideas-health-quality-name',
  healthQualityValue: 'dsh-ideas-health-quality-value',
  healthQualityWarn: 'dsh-ideas-health-quality-warn',
  healthQualityOk: 'dsh-ideas-health-quality-ok',
  healthQualityInfo: 'dsh-ideas-health-quality-info',
  healthQualityFoot: 'dsh-ideas-health-quality-foot',
  healthQualitySamples: 'dsh-ideas-health-quality-samples',
  healthQualitySample: 'dsh-ideas-health-quality-sample',
  healthQualityChevron: 'dsh-ideas-health-quality-chevron',
  scoreIcon: 'dsh-ideas-score-icon',
  fieldHint: 'dsh-ideas-field-hint',
  relations: 'dsh-ideas-relations',
  relationRow: 'dsh-ideas-relation-row',
  relationChips: 'dsh-ideas-relation-chips',
  relationChip: 'dsh-ideas-relation-chip',
  relationChipLocked: 'dsh-ideas-relation-chip-locked',
  relationChipConflict: 'dsh-ideas-relation-chip-conflict',
  relationChipRelatesTo: 'dsh-ideas-relation-chip-relates-to',
  relationChipBlocks: 'dsh-ideas-relation-chip-blocks',
  relationChipBlockedBy: 'dsh-ideas-relation-chip-blocked-by',
  relationGlyph: 'dsh-ideas-relation-glyph',
  relationRemove: 'dsh-ideas-relation-remove',
  relationEmpty: 'dsh-ideas-relation-empty',
  relationMore: 'dsh-ideas-relation-more',
  sync: 'dsh-ideas-sync',
  syncTitle: 'dsh-ideas-sync-title',
  syncIntro: 'dsh-ideas-sync-intro',
  syncNotRestore: 'dsh-ideas-sync-not-restore',
  syncForm: 'dsh-ideas-sync-form',
  syncFormRow: 'dsh-ideas-sync-form-row',
  syncConsent: 'dsh-ideas-sync-consent',
  syncActions: 'dsh-ideas-sync-actions',
  syncKey: 'dsh-ideas-sync-key',
  syncPairing: 'dsh-ideas-sync-pairing',
  syncPairingGrid: 'dsh-ideas-sync-pairing-grid',
  syncImportNotice: 'dsh-ideas-sync-import-notice',
  syncSummary: 'dsh-ideas-sync-summary',
  syncFigure: 'dsh-ideas-sync-figure',
  syncFigureLabel: 'dsh-ideas-sync-figure-label',
  syncFigureValue: 'dsh-ideas-sync-figure-value',
  syncList: 'dsh-ideas-sync-list',
  syncOperation: 'dsh-ideas-sync-operation',
  syncOperationAction: 'dsh-ideas-sync-operation-action',
  syncOperationTitle: 'dsh-ideas-sync-operation-title',
  syncConflicts: 'dsh-ideas-sync-conflicts',
  syncConflict: 'dsh-ideas-sync-conflict',
  syncConflictHeading: 'dsh-ideas-sync-conflict-heading',
  syncConflictKind: 'dsh-ideas-sync-conflict-kind',
  syncConflictValues: 'dsh-ideas-sync-conflict-values',
  syncConflictValue: 'dsh-ideas-sync-conflict-value',
  syncConflictLabel: 'dsh-ideas-sync-conflict-label',
  syncConflictChoices: 'dsh-ideas-sync-conflict-choices',
  syncBulkActions: 'dsh-ideas-sync-bulk-actions',
  syncBulkConfirm: 'dsh-ideas-sync-bulk-confirm',
  syncTruncated: 'dsh-ideas-sync-truncated',
  syncDuplicates: 'dsh-ideas-sync-duplicates',
  syncSuccess: 'dsh-ideas-sync-success',
  syncSuccessSummary: 'dsh-ideas-sync-success-summary',
  aboutPanel: 'dsh-plugin-about-panel',
  aboutRepoLink: 'dsh-plugin-about-repo-link',
  aboutDetails: 'dsh-plugin-about-details',
  aboutRow: 'dsh-plugin-about-row',
  aboutLabel: 'dsh-plugin-about-label',
  aboutValue: 'dsh-plugin-about-value',
  aboutCheckUpdate: 'dsh-plugin-about-check-update',
} as const

/** Inject the stylesheet once per page (idempotent, plugin-owned tag). */
export function ensureIdeasStyle(): void {
  if (typeof document === 'undefined') return
  if (document.querySelector(`style[data-plugin-css="${STYLE_TAG_ID}"]`) !== null) return
  const tag = document.createElement('style')
  tag.dataset.plugin = 'dsh-plugin-ideas-manager'
  tag.dataset.pluginCss = STYLE_TAG_ID
  tag.textContent = CSS_TEXT
  document.head.appendChild(tag)
}
