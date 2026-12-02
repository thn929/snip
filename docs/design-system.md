# Snip design reference for agents

Use this document to reproduce Snip's interface language in another app. Values
below are extracted from the implementation, not a proposed redesign. Source
links are relative to this repository. Read the quick start first; consult the
remaining sections as needed. No application behavior is changed by this document.

For the reasoning and character behind these values, read
[the human-readable design choices](design-choices.md).

## Agent quick start

1. Use the semantic color tokens below, including their light/dark pairs.
2. Use system sans-serif for UI; reserve Lora 600 for the wordmark.
3. Start with 14px controls, 44px minimum button height, 14px control corners,
   18px group corners, and 28px panel corners.
4. Group related choices in bordered segmented controls. Show selection with
   `selected` fill, `accent` text, and stronger weight.
5. Keep ordinary surfaces flat. Use shadows for floating elements.
6. Use direct finger tracking during gestures; animate settling and state changes.
7. Implement the tick/confirm/delete haptic vocabulary through a platform adapter.
8. Check the final CSS cascade before copying a component: this stylesheet has
   older declarations overridden later in the file.

Reusable across apps: token roles, typography, control geometry, selection states,
icon style, menu/sheet treatment, motion vocabulary, and haptic semantics.
App-specific: the four editing modes, canvas overlays, cut choreography, marker
textures, image gestures, and exact editor layout. Reuse those only when relevant.

## Color tokens

Default palette: Wasabi. These are the actual CSS values, in semantic order.

| Token | Role | Light | Dark |
| --- | --- | --- | --- |
| `canvas` | App background and input background | `#fafaf1` | `#202116` |
| `surface` | Dialogs and menus | `#fffff7` | `#2a2d1b` |
| `ink` | Main text and icons | `#303222` | `#f4f5dc` |
| `muted` | Secondary labels and explanations | `#696b4f` | `#c3c6a0` |
| `line` | Borders and separators | `#d9dbbd` | `#575b35` |
| `soft` | Group background and hover fill | `#f0f1db` | `#34391f` |
| `accent` | Selected text, focus, editing handles | `#606516` | `#e9f056` |
| `selected` | Selected and primary-action fill | `#edf0ae` | `#484f20` |
| `stage` | Main editing workspace | `#e9ebd4` | `#15170e` |

Other complete palettes: Persimmon, Cool Blue, Jade, and Plum Noir. Copy a full
palette rather than replacing only the accent. All nine roles change together.
The palette's preview swatch is not necessarily its UI accent.

Sources: [palette values and role order](../web/palettes.mjs),
[JSON palette data](../web/theme-palettes.json),
[initial tokens and theme styles](../web/style.css).

## Typography, geometry, and spacing

| Item | Implemented value |
| --- | --- |
| UI family | `-apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif` |
| Wordmark | `600 21px Lora, Georgia, serif` |
| Default button | 14px / weight 550 / padding 8px 12px |
| Segmented label | 13px / selected weight 650 |
| Main action | Weight 700 / height 48px |
| Dialog heading | 20px |
| Dialog paragraph | 15px / line-height 1.6 |
| Tool labels, hints | Commonly 13px; status 12px |
| Menu row text | 15px |
| Control radius | 14px |
| Group radius | 18px |
| Panel radius | 28px |
| Ordinary border | 1px solid `line` |
| Focus ring | 2px solid `accent`, offset 2px |
| Disabled control | Opacity 0.4 |

There is no formal spacing scale in the source. Recurring values are 4, 6, 8,
12, 16, 18, and 24px. Use the component measurements below rather than claiming
that every gap follows one grid. Small style-preview labels can be 10–11px;
do not use those as the default text size for another app.

Lora is bundled in [assets](../web/assets/), with its license. A Fraunces file is
also present; file presence does not make it the interface font. The `.brand`
rule uses Lora. Sources: [CSS](../web/style.css), [markup](../web/index.html).

## Component recipes

### Buttons and segmented choices

Ordinary button: transparent background and transparent 1px border, 14px radius,
minimum height 44px. Hover uses `soft`. A primary editor action uses `selected`
background and `accent` text, rather than a solid accent block.

Segment container: `soft` background, 1px `line` border, 18px radius, 3px padding,
2px gap. Children share width, have 4px padding, and 13px labels. Selection uses
`selected` background, `accent` text, weight 650, and a border of
`color-mix(in srgb, var(--accent) 30%, transparent)`.

Use `aria-pressed` for persistent choices. Do not communicate selection by color
alone: retain fill, border, and weight changes. Source selectors: `button`,
`.segments`, `.segments button[aria-pressed="true"]`, `.actions .primary`.

### Icons

Inline SVG, normally 20×20px, no fill, `currentColor` stroke, 1.7 stroke width,
round caps and joins. Label tool choices; icon-only utilities have accessible
names. Long-press hints supplement labels. Sources: `button svg` in
[CSS](../web/style.css), SVGs in [markup](../web/index.html).

### Menus

Menu surface: 224px wide, capped at viewport minus 24px, 6px padding, 18px radius,
1px `line` border, `surface` background, shadow `0 8px 32px #0002`.
Rows: minimum height 48px, 12px padding, 12px icon/text gap, 12px radius,
15px text. Hover/focus fills the row with `soft`.

Snip anchors the menu near the upper right (`top:60px; right:12px`). Anchor to
the triggering control in a different app rather than assuming that coordinate.
Source: final `#appMenu` rules in [CSS](../web/style.css).

### Dialogs and sheets

General dialog: `surface` background, 1px `line` border, 28px radius, 24px padding,
width `calc(100% - 24px)`, max-width 510px, max-height 85dvh, scrolling content.
Backdrop: `#30231b66`. Title and close button share a horizontal header.

At viewport widths ≤500px, general dialogs become full-width bottom sheets,
with 28px top corners and square bottom corners. Settings has a dedicated
bottom-sheet layout even on larger screens: width up to 360px, 18px padding,
max-height `calc(100dvh - 32px)`, bottom padding respecting the safe area.

Input recipe: `canvas` fill, 1px `line` border, 14px radius, 10px padding.
Sources: `dialog`, `.sheet-head`, `#settingsPanel`, `#exportName` in
[CSS](../web/style.css); `showSheet` in [app](../web/app.mjs).

### Floating feedback

Toast: `ink` fill, `canvas` text, 18px radius, 12px 18px padding, 14px type,
max-width 90%, centered 100px above the viewport bottom. Visible for 3000ms.
Floating Fit button uses a light shadow (`0 2px 12px #0002`). The image itself
has only a faint outline (`0 0 0 1px #00000014`). Avoid spreading floating-layer
shadows to every ordinary control.

## Layout reference

Snip stacks: compact brand/menu header → segmented tool selector → collapsible
tool options → expanding workspace → status → bottom action row. The workspace
gets remaining vertical space; controls do not shrink away.

App width is capped at 760px. Header minimum height is 54px. Main action buttons
are 48px high. At widths ≥800px, the app becomes a centered bordered panel with
28px corners and 20px top margin. Bottom controls account for device safe areas.
These dimensions describe an editor, not a required layout for every app.

## Motion specification

| Interaction | Timing and behavior | Source |
| --- | --- | --- |
| Button hover | Background 150ms | `button` in CSS |
| Menu enter/exit | 180ms; opacity `ease`; transform `cubic-bezier(.2,.8,.2,1)`; from `translateY(-8px) scale(.96)`; origin top right | Final `#appMenu` CSS |
| Tool drawer settling | 220ms `cubic-bezier(.22,1,.36,1)`; height and content translation move together | `web/tool-drawer.mjs` |
| Sheet entrance | 220ms `cubic-bezier(.2,.8,.2,1)`; from `translateY(100%)` | `showSheet` in app |
| Cut | Removed strip exits along its long axis for 220ms, then retained pieces move together for 240ms | `animateOperation` in app |
| Crop | Discarded pieces fade for 160ms; retained image moves/scales for 240ms | `animateOperation` in app |
| Cut/crop easing | `cubic-bezier(.2,.7,.25,1)` | `animateOperation` in app |
| Selection edge snap | 220ms cubic ease-out, `1-(1-t)^3` | `snapResizeToEdge` in app |
| Redaction release | Editing outline squashes/settles over 480ms, `ease-in-out`; opaque mask stays stationary | `settleRedaction` in app |
| Precision loupe switches sides | 130ms `cubic-bezier(.2,.8,.2,1)` | App loupe logic |
| Zoom return to fit | Critically damped progress `1-(1+18t)*exp(-18t)`, t in seconds; completes at 600ms | `web/editor/elastic-zoom.mjs` |

Motion rules to carry across apps:

- Track the finger directly during manipulation. Ease the release, not the drag.
- Animate the affected object or panel so the state change remains legible.
- Keep routine UI transitions near 180–220ms; longer motion needs a specific role.
- Interrupt an in-flight drawer animation from its current rendered position.
- Keep content opaque when it is concealing private information; only animate its
  editing outline.
- Respect reduced motion. Snip checks browser preference and exposes Android's
  animator setting through the platform adapter. Coverage varies by effect (for
  example, `settleRedaction` checks the browser media query only); a new app should
  use a shared reduced-motion check for every effect.

Zoom permits up to 22% resisted undershoot below fit while pinching. This is an
image-manipulation detail, not a reason to add bounce to every control.

## Haptic specification

| Semantic event | Browser fallback | Android native |
| --- | --- | --- |
| `tick` | Vibrate 5ms | `CLOCK_TICK` |
| `confirm` (default) | Vibrate 8ms | `CONTEXT_CLICK` |
| `delete` | Vibrate 12ms | `LONG_PRESS` |

`tick` accompanies changed tool/options, undo/redo, selection/grab moments,
arrival at an image edge, and various navigation/close controls. `confirm`
accompanies applied edits, including finished redaction changes. `delete`
accompanies deleting a redaction box. Refer to `editHaptic` call sites for exact
conditions; do not fire a tick on every pointer-move frame.

Feedback is optional and must never block or fail an edit. Browser support is
device-dependent; native Android uses OS feedback rather than the browser's
millisecond patterns. Keep semantics at call sites and device behavior in an
adapter. Sources: [app call sites](../web/app.mjs),
[browser adapter](../web/platform/browser.mjs),
[Android adapter](../web/platform/android.mjs),
[native mapping](../app/src/main/java/com/snip/MainActivity.java).

## Writing and implementation handoff

Use short verb labels: “Open Image”, “Save PNG”, “Share”, “Undo”. Add brief
consequences where useful: “A lossless PNG copy. Your original stays unchanged.”
Keep technical information in help or details unless it is needed for a decision.

Suggested instruction when handing this reference to another agent:

> Read docs/design-system.md in the Snip repository and follow its reusable
> tokens, component recipes, typography, motion, and haptic semantics. Adapt the
> layout to this app's task. Use the linked implementation for details; check
> final CSS overrides. Identify any new design decisions instead of describing
> them as existing Snip rules.

Before considering an implementation matched, check light/dark states, selected,
disabled and focus states, phone-sized layout, touch targets, reduced motion,
and unsupported haptics. If sharing an interactive preview, follow the repository's
private HTTPS/mobile preview instructions in [development.md](development.md).

This is a source-based reference, not a screenshot atlas or a fresh visual audit.
When modifying it, verify values against the current source. Do not turn observed
one-off values into universal tokens without explicitly making that design choice.
