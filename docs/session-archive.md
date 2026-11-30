# Session Archive Requirements

## Goal

Remove conversations from the active OpenCode session list with native archive
flags while retaining their IDs, transcripts, and runtime state in the database.
Keep native and existing file archives restorable, with permanent deletion
available separately.

The native TUI picker must hide archived rows. Use native creation now; postpone
file migration. Do not rewrite, move, or remove
existing files, automatically change unrelated native archive state, replace the
native picker, or patch its filters.

## Commands and clients

Provide `/session-restore [session-id | archive-id]` in Desktop and the terminal.
Do not invoke a model. Keep the old `/session-unarchive` and `/session-archives`
names removed, without aliases.

Archive, restore, and delete run immediately without confirmation and cannot be
queued. Without an ID, slash delete uses the open session and slash restore
opens a picker. Selecting a row restores it immediately; cancellation makes no
changes.

Register **Archive session tree** under **Session archives** in the TUI Ctrl+P
command palette. Target only the open session and its current descendants. The
action requires an open session and works with no available model. Remove the
server `/session-archive` command. Do not provide an archive slash alias, a
sidebar action, or an upstream change. Desktop and Web use OpenCode's built-in
**Archive session** to archive the selected session only. See
[ADR 0017](adr/0017-tui-palette-archive-creation.md).

Register delete only in the terminal, under `/session-delete`, without aliases.
It uses the same handler as the terminal palette and bypasses the model check.
Desktop keeps its built-in Delete action. Retain the permanent-delete warning.
See [ADR 0015](adr/0015-single-terminal-delete-command.md).

Desktop uses native question panels. Terminal restore recognizes plugin-marked
selection forms for the visible session. Await cancellation of the original form
through the public connected-client API before opening the searchable popup used
by the palette action. The native form may appear briefly before cancellation
completes, but must not remain behind the popup. Failed cancellation must not open
the popup or run restore. The server's cancelled selection returns no answer and
performs no restore. After a choice, the TUI restores the exact selected archive
through the existing restore engine, using the form event's location and any
original target session-ID constraint. Do not reply to the cancelled form, parse
the selected archive ID as a new lookup, or open a second picker. Cancellation,
failure, or plugin unload before a choice must make no session changes.

Unambiguous explicit-ID slash restore remains server-executed. The terminal
acknowledges its marked result and refreshes the family without repeating restore.
The popup path opens the restored root and shows a toast. The server-result path
opens it only if the invoking session is still visible. Desktop retains native
selection when no TUI takes over and does not automatically open a session.

Show archive start and result toasts from the TUI action. After all archive
updates are verified, use the existing `leaveTree` flow with the archived
session IDs before showing the success toast. Close only tabs for those IDs. If
the TUI is viewing the tree, switch to a surviving tab or return home if none
remains. Keep unrelated views and tabs open. Keep the saved model and report when
the catalog shows that it is unavailable. An unreadable catalog does not
prevent success. Archive does not need result forms, slash result events, or
listeners for native archive events. Palette delete retains its existing
departure and tab cleanup.

Slash restore requires the host's managed-service registration and verifies that
the connection reaches the hosting plugin instance. Refuse standalone or
embedded slash restore hosts without it. Terminal-local slash commands and
palette actions use their existing connected client, with server RPCs for
archive storage and recovery. Support remote and standalone connections. Never
discover or start another server. Forms have no originating-client identity:
another client viewing the same session can answer them. Use one client for
restore; the cancelled form is not an exclusive client claim. After successful
cancellation, the popup is not durable. Cancellation or reload before a choice
requires running the command again; do not promise a pending native-form
fallback. Use no private form-cache or renderer patches to hide forms.

## Native archive creation

Use the existing `NativeSessionArchive` for the TUI action. Collect the open
session and its current descendants, including cross-project descendants. Keep
root-project scope and exact-directory scope for the shared non-Git `global`
project. Use the connected client's public session update API with
`archived: true` for each session, descendants before the root, and read back
each flag to verify the update.

Archive and delete use the same project matching. If the root's stored project
ID differs from the current project ID, allow it only when both IDs refer to
known Git projects with the same canonical repository. Check that both server
directories remain readable and resolve to that canonical repository; cached
location metadata alone is insufficient. Reject unknown IDs, non-Git aliases,
and unrelated repositories. Preserve exact-directory scope for `global`. This
does not change restore lookup or eligibility, which still uses exact project
IDs and may require the native API to restore an aliased archive.

Preserve session IDs, transcripts, parent links, fork/revert state, workspace
identity, and other runtime fields in place. Do not export, delete, import, or
write JSON files. Do not require settled snapshots or reject active sessions
because of file-import limits: archive flags do not stop active runs. Do not add
new concurrency safeguards or change the existing operation guard.

These per-session updates are not atomic and do not freeze the tree or capture
a historical batch. Report verified partial progress on failure, leave completed
updates in place, and advise inspection before retrying. Do not roll back or fall
back to export/delete/import. Missing locations can cause the server to reject an
update. Native state is not a backup or automatic worktree recovery.

## Native archive restore

Require OpenCode 2.1.4 or newer. Use the public session update API with
`archived: false` to restore each session in the selected root and current subtree,
including descendants in other projects. Keep root-project and exact `global`
directory scope. An unavailable native API must fail without a file
export/delete/import fallback.

Group native archived sessions by adjacent archived parent links. A supplied root
or descendant ID selects its highest archived ancestor's family. Native state
does not record archive batches: restore traverses the current subtree, including
descendants archived in separate operations. This differs from a file archive's
exact saved tree.

Native archive state does not record worktree snapshots or recovery metadata.
Native restore does not apply file mappings, recreate removed directories or
worktrees, or restore project files. Missing locations can cause native updates
to fail in server middleware; explain that the required location must be made
available separately.

Tree updates are not atomic. Report verified partial progress on failure without
claiming rollback or full success. Leave completed updates in place and advise
inspection before retrying. Native archives are not backups and remain subject
to permanent native deletion.

## Combined restore picker

List eligible native archived root families and existing file archives together,
newest archive date first, not newest conversation activity first. Keep rows
compact: title, session count, and short archive date. Search title words, root
session IDs, and archive IDs case-insensitively without changing date order. Use
native keyboard navigation and scrolling.

Session-ID lookup searches eligible root and descendant IDs in both sources.
One match restores immediately; multiple matches show only matching rows. No
match, cancellation, or invalid selection makes no changes. Recheck the selected
family's eligibility before restoration. Keep legacy archive UUID input
compatible. Native scope uses the archived root's project, plus exact directory
for `global`; file scope retains explicit mapped-source eligibility. Do not
return transcript bodies in summary RPCs or widen project scope.

## Legacy file restore and storage

Keep version-1 and version-2 JSON archives readable, including cross-project
families and non-Git descendants. Do not create new file archives or migrate
existing ones. Retain checksums, private storage checks, archive identity, and
exact saved session trees. Storage still defaults to
`~/.opencode-session-archives` on the server, configurable by `storageDirectory`.
Stable project keys isolate repositories; Git worktrees share project storage
and non-Git locations include their directory. Native archives do not use it.

Retain exact `restoreMappings` from original project ID and absolute directory to
destination project ID and absolute directory. Default to none; do not infer
projects, match prefixes, chain mappings, or accept duplicate source pairs. Only
explicitly mapped root pairs make source files eligible in a destination picker.
Do not move files, create missing mapped-source folders, rewrite transcript paths
or permissions, or change archive bytes. Refuse duplicate eligible archive UUIDs.

File restore imports parents before children at validated locations. Refuse
existing session IDs, missing external parents, duplicate message IDs, and
visible workspace IDs. Before any import, check every effective directory exists,
is readable, and resolves to its expected original or mapped project. Use fresh
filesystem checks and verify imported IDs, parent links, projects, locations, and
transcripts. Do not silently reassign projects.

Retain automatic missing-worktree recovery from version-2 metadata: exact source
repository, project/directory pair, worktree root, saved commit, branch label,
and dirty state. Never use the branch's current tip. Preflight the whole family
before creation or import. Missing recovery metadata, including for a mapped
destination, stops recovery and import; version-1 files still restore at existing
locations. Explain how to recreate the location or map to an existing destination.

Create detached worktrees without moving branches, replacing paths, fetching,
running hooks, configured filters, or startup commands. Never create arbitrary
missing non-Git directories. Recovery runs on the server and requires its
managed-service registration. Revalidate resulting locations before import.
Report that only committed files are recreated, not dirty/untracked files,
dependencies, or environment files; warn when saved metadata marks dirty files.

Retain archive files and created worktrees after success or partial failure. Do
not roll back by deleting imported sessions or created worktrees. A partial
import needs inspection because a normal retry refuses existing IDs. File
transcript import does not restore full runtime state, workspace identity, or
fork/revert state. These limits do not apply to native flag changes.

## Permanent deletion and safety

Delete remains native recursive deletion, without archive creation or file
changes. It stops active work and accepts active, forked, or reverted trees.
Retain root scope, hosting-instance checks, connected-client use, and the shared
operation guard. Recheck captured IDs, parents, projects, locations, and titles
before deletion; refuse changes. Verify known IDs are absent afterward. Never
attach results to a deleted session.

Deletion is irreversible, includes cross-project descendants, and has no backup
or later cancellation step. The tree recheck is not atomic with recursive
deletion: a new descendant in the final gap can also be removed. Recommend
stopping other clients and automation when the captured set must stay fixed.
Native archive is not protection from permanent deletion. Never claim automatic
rollback or a backup after failure.

Project folders and picker scope are not separate authorization boundaries. Use a
server and file storage trusted for all projects in a family. File transcripts
can contain secrets and are not encrypted; retain private permissions and never
publish them through Git or HTTP.

## Non-goals

No direct SQLite edits, synthetic native events, automatic scheduled archiving,
custom desktop buttons, arbitrary-file imports, archive-file deletion, new file
archive creation, file migration, custom native picker/filter patches, native
worktree recovery, or full runtime/project backups. Do not change global
configuration or mutate real user sessions during validation.

## Acceptance and rollout

Verify that the Ctrl+P action archives the open session and its descendants with
no available model, and cannot archive when no session is open. Verify that
there is no plugin archive slash command or sidebar action. Check that the
connected client updates and reads back native flags with the root last,
preserves project scope, accepts active trees, and retains IDs, transcripts,
and runtime fields without file writes, transcript export/import, or session
deletion. Verify that success uses the exact archived IDs to clean up affected
tabs and views before its toast, leaving unrelated tabs and views open. Retain
partial-failure reporting without rollback.

Verify that native restore clears flags without transcript import. Retain
mixed-source picker and ID lookup coverage, private file validation,
exact-commit recovery, deletion guards, and distinct slash/palette feedback.
Verify cancellation completes before popup selection, failed cancellation cannot
start restore, and the selected archive is restored exactly once without a form
reply or another lookup. Retain server-executed explicit-ID restore and desktop
native selection.
No rollout step migrates files or automatically rewrites unrelated native
archives. File migration remains postponed and is not a prerequisite for native
creation.

Tests use temporary files and simulated APIs, not real user session mutations.
Keep the package unpublished on npm and install the built checkout. See
[ADR 0017](adr/0017-tui-palette-archive-creation.md) for the TUI archive action,
[ADR 0013](adr/0013-native-archive-creation.md) for native archive semantics, and
[ADR 0011](adr/0011-native-session-archives.md) for the earlier deferral and retained
mixed-source restore decisions,
[ADR 0008](adr/0008-immediate-session-deletion.md) for deletion, and
[ADR 0010](adr/0010-terminal-restore-and-automatic-recovery.md) for terminal
restore history and legacy worktree recovery, refined by
[ADR 0012](adr/0012-popup-only-terminal-restore.md) for popup-only selection.
