import type { CommandDefinition } from '@opencode/plugin/promise/command';
import type { DesktopHost } from './desktop-client.ts';
import { NativeSessionArchive, restoreArchives } from './native-archive.ts';
import { fingerprint } from './fingerprint.ts';
import { canRestore } from './restore-storage.ts';
import {
  restorePickerMetadataKey,
  restorePickerTargetMetadataKey,
  restoreResultMetadataKey,
} from './restore-picker.ts';
import {
  ArchiveID,
  SessionID,
  type ArchiveStorage,
  type RestoreMapping,
} from './schema.ts';
import { SessionArchive } from './service.ts';
import { restoreRecoveryMessage } from './worktree-recovery.ts';
import type { WorktreeGateway } from './worktrees.ts';

export function desktopCommands(
  connect: () => Promise<DesktopHost>,
  storage: ArchiveStorage,
  scope: { projectID: string; directory: string },
  signal: AbortSignal,
  restoreMappings: RestoreMapping[],
  worktrees: WorktreeGateway | undefined,
): CommandDefinition[] {
  let running = false;

  async function restore(
    host: DesktopHost,
    sessionID: string,
    argument: string,
  ): Promise<void> {
    const native = new NativeSessionArchive(host.sessions);
    const targetSessionID = SessionID.safeParse(argument).success
      ? argument
      : undefined;
    let id = targetSessionID ? '' : argument;
    if (id && !ArchiveID.safeParse(id).success)
      throw new Error('Use /session-restore [sessionID | archiveUUID].');
    if (!id) {
      const archives = await restoreArchives(
        native,
        storage,
        scope,
        targetSessionID,
      );
      if (!archives.length) {
        await host.report(
          sessionID,
          'Session archives',
          targetSessionID
            ? `No session archives for ${targetSessionID} in this project.`
            : 'No session archives in this project.',
        );
        return;
      }
      const single = archives.length === 1 ? archives[0] : undefined;
      if (targetSessionID && single) {
        id = single.id;
      } else {
        const answer = await host.ask(
          sessionID,
          'Session archives — select to restore',
          [
            {
              key: 'archive',
              type: 'string',
              title: 'Archive',
              required: true,
              custom: true,
              options: archives.map((archive) => ({
                value: archive.id,
                label: archive.title,
                description: `${archive.sessionCount} session(s) · ${new Date(archive.createdAt).toLocaleString()} · ${archive.id}`,
              })),
            },
          ],
          {
            [restorePickerMetadataKey]: archives,
            ...(targetSessionID && {
              [restorePickerTargetMetadataKey]: targetSessionID,
            }),
          },
        );
        if (!answer) return;
        if (
          typeof answer.archive !== 'string' ||
          !archives.some((archive) => archive.id === answer.archive)
        )
          throw new Error(
            'Select an archive from this project. Nothing was restored.',
          );
        id = answer.archive;
      }
    }
    if (SessionID.safeParse(id).success) {
      signal.throwIfAborted();
      const result = await native.restore(id, scope, targetSessionID);
      await reportRestore(
        host,
        sessionID,
        result,
        `${result.sessionIDs.length} session(s). Restored from the native archive.`,
      );
      return;
    }
    const bundle = await storage.read(id);
    if (!canRestore(bundle, scope, restoreMappings))
      throw new Error(
        'The archive belongs to another project. Nothing was restored.',
      );
    if (
      targetSessionID &&
      !bundle.sessions.some((session) => session.info.id === targetSessionID)
    )
      throw new Error(
        `The archive does not contain ${targetSessionID}. Nothing was restored.`,
      );
    signal.throwIfAborted();
    const result = await new SessionArchive(
      host.sessions,
      storage,
      worktrees,
    ).restore(id, fingerprint(bundle), restoreMappings);
    const message = `${result.sessionIDs.length} session(s). Archive retained: ${id}${restoreRecoveryMessage(result.recovery)}`;
    await reportRestore(host, sessionID, result, message);
  }

  async function reportRestore(
    host: DesktopHost,
    sessionID: string,
    result: { rootSessionID: string; sessionIDs: string[] },
    message: string,
  ): Promise<void> {
    try {
      await host.report(
        sessionID,
        'Session tree restored',
        `${message}\nOpen ${result.rootSessionID} in the session list.`,
        {
          [restoreResultMetadataKey]: {
            rootSessionID: result.rootSessionID,
            sessionIDs: result.sessionIDs,
            message,
          },
        },
      );
    } catch {
      throw new Error(
        `The tree was restored, but the desktop result could not be shown. Open ${result.rootSessionID}; do not restore it again.`,
      );
    }
  }

  return [
    {
      name: 'session-restore',
      description:
        'Restore a native session archive or legacy file archive from this project',
      async execute({ sessionID, prompt, delivery }) {
        if (running)
          throw new Error('Another session operation is in progress.');
        running = true;
        try {
          signal.throwIfAborted();
          if (delivery === 'queue')
            throw new Error(
              'Session commands run immediately and cannot be queued.',
            );
          if (
            prompt.files?.length ||
            prompt.agents?.length ||
            prompt.skills?.length
          )
            throw new Error(
              'Session commands do not accept attachments or mentions.',
            );
          const host = await connect();
          const session = await host.sessions.get(sessionID);
          if (session.projectID !== scope.projectID)
            throw new Error(
              'The command belongs to another project. Nothing was changed.',
            );
          await restore(host, sessionID, prompt.text.trim());
        } finally {
          running = false;
        }
      },
    },
  ];
}
