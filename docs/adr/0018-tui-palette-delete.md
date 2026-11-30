# 0018: Delete sessions from the TUI palette

## Status

Accepted. Supersedes [ADR 0015](0015-single-terminal-delete-command.md).
Implements the [session archive requirements](../session-archive.md).

## Context

The plugin provided a long palette label and a separate slash entry point that
could target a session by ID. The user chose the palette with a shorter label.

## Decision

Label the palette action **Delete** and make it available in an open session.
Remove `/session-delete` and its ID argument.

## Consequences

The existing terminal action still permanently deletes the open session and its
descendants and keeps existing archive files. To delete a different session,
open that session before using the palette.
