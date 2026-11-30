# 0017: Archive session trees from the TUI palette

## Status

Accepted. Supersedes [ADR 0016](0016-server-only-archive-creation.md) and
implements the updated [session archive requirements](../session-archive.md).
Retains the native archive semantics in
[ADR 0013](0013-native-archive-creation.md).

## Context

OpenCode automatically unarchives the session that submitted a server command
after successful dispatch. When `/session-archive` archives the open tree, this
can undo its archive and leave the session in the picker. The TUI also checks
for an available model before dispatch, although tree archiving does not need
one. The user chose the TUI command palette as the plugin entry point.

## Decision

Add **Archive session tree** under **Session archives** in the TUI Ctrl+P
palette. Run it immediately when selected, without confirmation. Use
`NativeSessionArchive` through the connected client's native session API for
the open session and its current descendants, preserving project checks and
cross-project descendant handling. Verify each native update, with the root
last. On success, use the existing `leaveTree` flow to switch away from the
archived tree and close its tabs before showing the result.

Remove the server archive command and its result events and forms. Add no
archive slash alias or sidebar action and make no upstream change. Restore and
delete keep their existing paths.

## Consequences

The TUI can archive the open tree even when no model is available, using its
existing server connection. The action accepts no target ID. Desktop and Web
use OpenCode's built-in **Archive session**, which archives only the selected
session. Archive remains a series of verified, non-atomic updates.
