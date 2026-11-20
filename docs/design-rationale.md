# Phase 6: UI/UX Design Rationale

## Typography

**Lora** (serif) for document titles and the editor body — it signals "writing surface",
not "app dashboard". The slight warmth of a serif at reading size makes long-form text
comfortable and separates this from the Inter/system-font default that every AI-generated
app uses.

**DM Sans** for all UI chrome (navigation, labels, buttons) — a geometric grotesque that
pairs well with Lora without competing. Slightly technical feel without being cold.

**JetBrains Mono** for the connection status indicator only — monospace for live system
state creates a subtle "terminal readout" feeling that is appropriate for a technical
status, and visually distinct from the document content.

## Color Palette

Off-white surface (`#f5f2ed`) instead of pure white or `#f5f5f5`. This single choice
does more work than any other: it makes the editor feel like paper rather than a screen,
kills the "cloud SaaS" look, and makes the amber accent read as warm rather than
alarming.

Single accent: `#b85c2c` (deep amber-red). Used only for:
- The cursor caret in the editor
- The active connection-loss indicator
- Hover states on links

Nowhere else. One accent used consistently reads as intentional; two or more accents read
as decoration.

Presence/cursor colors are drawn from a curated 8-color palette of desaturated,
distinguishable hues — not random hex generation. Random hex produces ugly, clashing
colors that look broken.

## Layout

The editor canvas is max 680px wide, centered, with generous vertical padding — it is
literally a writing surface, not a card floating in a dashboard. The topbar is 48px, not
64px — it does not compete with the content.

The document list is a flat table-style list with a bottom border separating items, not
a grid of cards. Cards imply "items to browse"; a list implies "documents to work in".
The distinction feels minor but the result looks like a real tool.

## Details that signal craft

- Connection status uses a monospace font and a 6px dot — intentionally minimal, not a
  full toast or banner
- Presence avatars overlap with negative margin and a white border — a real design
  decision, not just `display: flex; gap: 8px`
- Empty state has an inline SVG document icon at 32px, not an emoji
- Title input uses the document typeface (Lora) so renaming feels like editing the doc
  itself, not a form field
