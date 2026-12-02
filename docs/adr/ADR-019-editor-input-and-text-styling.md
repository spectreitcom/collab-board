# ADR-019 – Wheel Navigation, Context Menu and Text Styling

- **Status:** Accepted — editor improvements requested by the user
- **Date:** 2026-12-02

## Context

Spec 23 lists "Mouse wheel zoom". In practice the plain wheel (and two-finger trackpad scroll, which arrives as
wheel events) zoomed the board, so scrolling to look around kept changing the zoom. The user asked for zoom only while
⌘ is held, a canvas context menu, colour choice for the pen and highlighter before drawing, text styling (size, bold,
italic, colour, heading or other text type) and pasting plain text onto the board. The UI kit had no menu primitive.

## Decision

- **The wheel pans; ⌘ + wheel zooms** (Ctrl + wheel on other systems; trackpad pinches arrive as Ctrl + wheel, so
  pinch-to-zoom keeps working). Shift + wheel pans sideways; Firefox line deltas are converted to pixels. Zoom speed
  depends on the delta size (trackpad vs. mouse notch). Pure function `resolveWheel` (`apps/web/.../utils/wheel.ts`).
  This deviates from spec 23 "Mouse wheel zoom" at the user's request.
- **Context menu** built on `@radix-ui/react-context-menu` 2.4.1 (peer `react ^19`), wrapped in `@board/ui`
  (`context-menu.tsx`, shadcn style) — same Radix family as the existing dialog. A right click selects the clicked item
  first (unless it is already in the selection), so actions apply to it; empty canvas clears the selection. Menu
  actions call the existing editor commands. Copy and paste from the menu use the async Clipboard API (the browser may
  ask for permission; failures show a message). Keys pressed inside an open menu are not editor shortcuts.
- **Text styling is stored in the element**, as three new optional `TEXT` properties in `@board/contracts`:
  `fontWeight` (`normal` | `bold`), `fontStyle` (`normal` | `italic`) and `textStyle` (`heading1` | `heading2` |
  `heading3` | `body` | `small`). Optional and flat, like connector labels: boxes saved earlier stay valid (the editor
  fills the defaults on load), and shallow property patches never overwrite each other. Picking a text style applies a
  size and weight preset; size and weight can then be changed independently, and the style name is kept as the
  semantic role. Changing the size refits the box height (measured with Konva text layout).
- **Tool styles are a per-browser preference**, not board data: pen and highlighter colour/width and the text style for
  new boxes live in `useToolStyleStore` (localStorage `board.toolStyles`, validated with Zod on load). They are shown
  in a "tool options" panel while the tool is active. Elements already on the board are changed through the properties
  panel. Colour swatches gained a custom colour picker (committed when the native picker closes — one undo step).
- **Pasted plain text becomes a text box** at the pointer with the text tool's style, sized to its content (lines wrap
  at 480 world units). Copied board elements and URLs keep their previous behaviour (elements, link cards).

## Consequences

- No API or database change: the API validates properties with the shared schemas, so the new fields are accepted
  and stored in the existing JSON properties column.
- Users who relied on wheel zoom must hold ⌘/Ctrl; the zoom controls and keyboard shortcuts are unchanged.
- Sticky notes and shapes do not get bold/italic yet; the same optional fields can be added to them later.
