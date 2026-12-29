# em Documentation

The in-repo documentation for **em**. The GitHub wiki is being deprecated in favour of these files; everything lives alongside the code now.

Two directories here are not documentation and are not kept true as the code moves: `plans/` holds Compound Engineering plans, one per piece of work, and `solutions/` holds the learnings captured when work finishes. Both are point-in-time records for the session that acts on them, and `docs-sync` leaves them alone.

## Architecture

- [Folder Structure](folder-structure.md) — Top-level layout of `src/`.
- [Data Model](data-model.md) — Thoughts, contexts, paths, lexemes, and views.
- [Persistence](persistence.md) — How thoughts are stored and synced.
- [Metaprogramming](metaprogramming.md) — Hidden `=` attributes that change app behaviour.
- [Cursor and Caret](cursor-and-caret.md) — The cursor (active thought) vs. the browser selection (caret).
- [Drag and Drop](drag-and-drop.md) — react-dnd integration and drop targets.
- [Layout Rendering](layout-rendering.md) — How thoughts are positioned in the absolute-flat-list layout, including visible-thought scroll clamping, virtualization, and how the cursor is scrolled into view.
- [Debug Log](debug-log.md) — The on-device rolling log that survives a freeze, how to get it off a device, and how to compare two of them.
- [Learning Journey](learning.md) — Pinning a command to the corner widget, its gesture tooltip and practice-progress ring, reps, local learning state, and the help genie.
- [Help Genie Architecture](help-genie.md) — Diagrams of how the help genie's modules fit together: its place in the app, its module dependencies, and one frame of its animation.
- [iOS Safari Viewport](ios-safari-viewport.md) — How mobile Safari places fixed elements while the keyboard is open, what it reports to the page, overscroll and stale-rendering bugs, and the approaches that failed.

## Agents

- [Agent Infrastructure](agents/readme.md) — How coding agents work on this repo: what the Copilot cloud agent reads, the skills they run, the environment and MCP servers behind them, the TDD workflow, how Codex and Claude Code share the same suite, and commit attribution hooks.

## Reference

- [Glossary](glossary.md) — Project-specific terms (cliff, autofocus, lexeme, tangential context, tsid, …) with cross-links to the deeper docs. Start here if you encounter unfamiliar vocabulary.
- [Commands](commands.md) — All user-facing commands and keyboard shortcuts, plus the architecture of the command system.
- [Converting Figma lighting to CSS](liminal-ui/figma-to-css.md) — How the Command Universe's desktop lighting gradients and masks were derived from Figma, and how to check a conversion.
- [Testing](testing.md) — Testing approach, platforms, and frameworks.
- [Native app development](capacitor.md) — iOS and Android development builds, troubleshooting, testing bundled web assets, and how em switches between main, PR previews and local servers.
