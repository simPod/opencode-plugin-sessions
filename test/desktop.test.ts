import { strict as assert } from 'node:assert';
import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import type {
  FormAnswer,
  FormFields,
  FormMetadata,
  SessionTransferData,
} from '@opencode/client';
import type { CommandInvocation } from '@opencode/plugin/promise/command';
import { Session } from '@opencode/schema/session';
import { Skill } from '@opencode/schema/skill';
import type { DesktopHost } from '../src/desktop-client.ts';
import { desktopCommands } from '../src/desktop.ts';
import {
  Bundle,
  type ArchiveBundle,
  type ArchiveStorage,
  type RestoreMapping,
  type WorktreeRequest,
  type WorktreeSnapshot,
} from '../src/schema.ts';
import type { WorktreeGateway } from '../src/worktrees.ts';

const archiveID = randomUUID();
function transfer(id: string, projectID = 'project-a'): SessionTransferData {
  return {
    info: {
      id,
      projectID,
      title: `Title ${id}`,
      location: { directory: '/synthetic/project' },
      cost: 0,
      tokens: {
        input: 0,
        output: 0,
        reasoning: 0,
        cache: { read: 0, write: 0 },
      },
      time: { created: 1, updated: 2 },
    },
    messages: [
      {
        id: `msg_${id}`,
        type: 'user',
        time: { created: 1 },
        text: `Private transcript ${id}: č 🌱`,
      },
    ],
  };
}

function fixture(restoreMappings: RestoreMapping[] = []) {
  const state = new Map<string, SessionTransferData>([
    ['ses_owner', transfer('ses_owner')],
  ]);
  const bundles = new Map<string, ArchiveBundle>();
  const questions: Array<{
    sessionID: string;
    title: string;
    fields: FormFields;
    metadata?: FormMetadata;
  }> = [];
  const reports: string[] = [];
  const reportMetadata: Array<FormMetadata | undefined> = [];
  const answers: Array<FormAnswer | undefined> = [];
  const events: string[] = [];
  const lookups: Array<string | undefined> = [];
  const recovery = {
    missing: false,
    requests: [] as WorktreeRequest[],
  };
  const worktrees: WorktreeGateway = {
    async capture() {
      return [];
    },
    async missing(locations) {
      return recovery.missing ? locations : [];
    },
    async prepare(request) {
      recovery.requests.push(request);
      return {
        projectID: request.projectID,
        directory: request.directory,
        repository: request.repository,
        worktree: request.worktree,
        commit: 'a'.repeat(40),
      };
    },
    async recreate() {
      events.push('recreate');
    },
  };
  const abort = new AbortController();
  let beforeAnswer: (() => void) | undefined;
  let answerGate: Promise<void> | undefined;
  let reportFailure = false;
  const storage: ArchiveStorage = {
    async list(sessionID?: string) {
      lookups.push(sessionID);
      return [...bundles.values()]
        .filter((bundle) =>
          !sessionID ||
          bundle.sessions.some((session) => session.info.id === sessionID),
        )
        .map((bundle) => ({
          id: bundle.id,
          rootSessionID: bundle.rootSessionID,
          title: bundle.sessions[0]?.info.title ?? '',
          createdAt: bundle.createdAt,
          sessionCount: bundle.sessions.length,
        }));
    },
    async read(id) {
      const bundle = bundles.get(id);
      assert(bundle);
      return structuredClone(bundle);
    },
    async save() {
      assert.fail('Desktop restore must not save an archive file');
    },
  };
  const host: DesktopHost = {
    sessions: {
      async resolveProject() {
        return 'project-a';
      },
      async get(id) {
        const item = state.get(id);
        assert(item);
        return structuredClone(item.info);
      },
      async children(id) {
        return [...state.values()]
          .filter((item) => item.info.parentID === id)
          .map((item) => structuredClone(item.info));
      },
      async messages(id) {
        const item = state.get(id);
        assert(item);
        return structuredClone(item.messages);
      },
      async busy() {
        return false;
      },
      async export() {
        assert.fail('Desktop restore must not export sessions');
      },
      async existing() {
        return new Set(state.keys());
      },
      async archived() {
        return [...state.values()]
          .filter((item) => item.info.time.archived !== undefined)
          .map((item) => structuredClone(item.info));
      },
      async setArchived(id, archived) {
        const item = state.get(id);
        assert(item);
        assert.equal(archived, false);
        events.push(`restore:${id}`);
        delete item.info.time.archived;
      },
      async remove() {
        assert.fail('Desktop session commands must not delete sessions');
      },
      async import(data) {
        events.push('import');
        state.set(data.info.id, structuredClone(data));
        return structuredClone(data.info);
      },
    },
    async ask(sessionID, title, fields, metadata) {
      questions.push({
        sessionID,
        title,
        fields,
        ...(metadata === undefined ? {} : { metadata }),
      });
      beforeAnswer?.();
      await answerGate;
      return answers.shift();
    },
    async report(_sessionID, _title, message, metadata) {
      if (reportFailure) throw new Error('UI unavailable');
      reports.push(message);
      reportMetadata.push(metadata);
    },
  };
  const command = desktopCommands(
    async () => host,
    storage,
    { projectID: 'project-a', directory: '/synthetic/project' },
    abort.signal,
    restoreMappings,
    worktrees,
  ).find((item) => item.name === 'session-restore');
  assert(command);
  const restore = (
    prompt: string | CommandInvocation['prompt'] = '',
    delivery: CommandInvocation['delivery'] = 'steer',
  ) =>
    command.execute({
      sessionID: Session.ID.make('ses_owner'),
      prompt: typeof prompt === 'string' ? { text: prompt } : prompt,
      delivery,
    });
  function archived(
    projectID = 'project-a',
    id = archiveID,
    descendant = false,
    snapshots?: WorktreeSnapshot[],
  ) {
    const child = transfer('ses_child', projectID);
    child.info.parentID = 'ses_archived';
    const bundle = Bundle.parse({
      format: 'opencode-session-archive',
      ...(snapshots ? { version: 2, worktrees: snapshots } : { version: 1 }),
      id,
      createdAt: 3,
      rootSessionID: 'ses_archived',
      projectID,
      sessions: [
        transfer('ses_archived', projectID),
        ...(descendant ? [child] : []),
      ],
    });
    bundles.set(bundle.id, bundle);
  }
  return {
    restore,
    state,
    bundles,
    questions,
    reports,
    reportMetadata,
    answers,
    events,
    lookups,
    recovery,
    abort,
    archived,
    onAnswer(callback: () => void) {
      beforeAnswer = callback;
    },
    failReport() {
      reportFailure = true;
    },
    holdAnswer(gate: Promise<void>) {
      answerGate = gate;
    },
  };
}

test('desktop descendant lookup offers both native and legacy archives but excludes foreign native roots', async () => {
  const f = fixture();
  f.archived('project-a', archiveID, true);
  const file = f.bundles.get(archiveID);
  assert(file);
  file.createdAt = 6;
  const native = transfer('ses_native');
  native.info.time.archived = 4;
  const child = transfer('ses_child', 'project-b');
  child.info.parentID = 'ses_native';
  child.info.location.directory = '/synthetic/foreign';
  child.info.time.archived = 4;
  const foreign = transfer('ses_foreign', 'project-b');
  foreign.info.time.archived = 5;
  f.state.set(native.info.id, native);
  f.state.set(child.info.id, child);
  f.state.set(foreign.info.id, foreign);
  await f.restore();
  const field = f.questions[0]?.fields[0];
  assert(field?.type === 'string');
  assert.deepEqual(field.options?.map((option) => option.value), [
    archiveID,
    'ses_native',
  ]);
  f.answers.push({ archive: 'ses_native' });
  await f.restore('ses_child');
  assert.equal(f.questions.length, 2, 'Native and file matches need a picker');
  assert.equal(native.info.time.archived, undefined);
  assert.equal(child.info.time.archived, undefined);
  assert.equal(foreign.info.time.archived, 5);
  assert(!f.state.has('ses_archived'));
  assert(f.bundles.has(archiveID));
  assert.match(f.reports[0] ?? '', /Open ses_native/);
});

test('desktop restore by archive, root, or descendant ID imports the whole tree without a picker', async (t) => {
  for (const argument of [archiveID, 'ses_archived', 'ses_child'])
    for (const mapped of [false, true])
      await t.test(
        `${argument} ${mapped ? 'mapped root' : 'original root'}`,
        async () => {
          const f = fixture(
            mapped
              ? [
                  {
                    from: {
                      projectID: 'project-old',
                      directory: '/synthetic/project',
                    },
                    to: {
                      projectID: 'project-a',
                      directory: '/synthetic/project',
                    },
                  },
                ]
              : [],
          );
          f.archived(mapped ? 'project-old' : 'project-a', archiveID, true);
          const original = structuredClone(f.bundles.get(archiveID));
          await f.restore(argument);
          assert(f.state.has('ses_archived'));
          assert(f.state.has('ses_child'));
          assert(f.bundles.has(archiveID));
          assert.deepEqual(f.questions, []);
          assert.deepEqual(f.events, ['import', 'import']);
          assert.deepEqual(f.lookups, argument === archiveID ? [] : [argument]);
          assert.equal(f.state.get('ses_archived')?.info.projectID, 'project-a');
          assert.deepEqual(f.bundles.get(archiveID), original);
        },
      );
});

test('desktop restore without an ID restores immediately after selection and retains its archive', async (t) => {
  for (const mapped of [false, true])
    await t.test(mapped ? 'mapped root' : 'original root', async () => {
      const f = fixture(
        mapped
          ? [
              {
                from: {
                  projectID: 'project-old',
                  directory: '/synthetic/project',
                },
                to: { projectID: 'project-a', directory: '/synthetic/project' },
              },
            ]
          : [],
      );
      f.archived(mapped ? 'project-old' : 'project-a');
      const original = structuredClone(f.bundles.get(archiveID));
      f.answers.push({ archive: archiveID });
      await f.restore();
      assert(f.state.has('ses_archived'));
      assert(f.bundles.has(archiveID));
      assert.equal(f.questions.length, 1);
      assert.deepEqual(f.questions[0]?.metadata, {
        'simpod.session-restore.archives': [
          {
            id: archiveID,
            rootSessionID: 'ses_archived',
            title: 'Title ses_archived',
            createdAt: 3,
            sessionCount: 1,
          },
        ],
      });
      assert.deepEqual(f.events, ['import']);
      assert.match(f.reports[0] ?? '', /Open ses_archived/);
      const result = f.reportMetadata[0]?.['simpod.session-restore.result'];
      assert(result && typeof result === 'object' && !Array.isArray(result));
      assert.equal(result.rootSessionID, 'ses_archived');
      assert.deepEqual(result.sessionIDs, ['ses_archived']);
      assert.equal(f.state.get('ses_archived')?.info.projectID, 'project-a');
      assert.deepEqual(f.bundles.get(archiveID), original);
    });
});

test('desktop restore picker cancellation, invalid selection, and project mismatch never import', async (t) => {
  for (const answers of [[undefined], [{ archive: randomUUID() }]]) {
    await t.test(JSON.stringify(answers), async () => {
      const f = fixture();
      f.archived();
      f.answers.push(...answers);
      if (answers[0]?.archive && answers[0].archive !== archiveID)
        await assert.rejects(f.restore(), /Select an archive/);
      else await f.restore();
      assert.deepEqual(f.events, []);
    });
  }
  const f = fixture();
  f.archived('project-b');
  await assert.rejects(f.restore(archiveID), /another project/);
  assert.deepEqual(f.events, []);
});

test('desktop session lookup limits repeated archives to the picker and rejects other selections', async (t) => {
  for (const outcome of ['restore', 'cancel', 'invalid', 'nonmatching', 'changed'])
    await t.test(outcome, async () => {
      const f = fixture();
      const secondID = randomUUID();
      const unrelatedID = randomUUID();
      f.archived('project-a', archiveID, true);
      f.archived('project-a', secondID, true);
      f.archived('project-a', unrelatedID);
      f.answers.push(
        outcome === 'cancel'
          ? undefined
          : {
              archive:
                outcome === 'invalid'
                  ? randomUUID()
                  : outcome === 'nonmatching'
                    ? unrelatedID
                    : secondID,
            },
      );
      if (outcome === 'changed')
        f.onAnswer(() => {
          f.archived('project-a', secondID);
        });
      if (outcome === 'invalid' || outcome === 'nonmatching')
        await assert.rejects(
          f.restore('ses_child'),
          /Select an archive/,
        );
      else if (outcome === 'changed')
        await assert.rejects(
          f.restore('ses_child'),
          /does not contain.*ses_child/,
        );
      else await f.restore('ses_child');
      const question = f.questions[0];
      assert(question);
      assert.equal(
        question.metadata?.['simpod.session-restore.targetSessionID'],
        'ses_child',
      );
      const field = question.fields[0];
      assert(field.type === 'string');
      assert.deepEqual(field.options?.map((option) => option.value), [
        archiveID,
        secondID,
      ]);
      assert.deepEqual(f.lookups, ['ses_child']);
      assert.deepEqual(f.events, outcome === 'restore' ? ['import', 'import'] : []);
      assert.equal(f.state.has('ses_child'), outcome === 'restore');
    });
});

test('desktop missing-directory restore without recorded metadata fails without questions or writes', async () => {
  const f = fixture();
  f.archived();
  f.recovery.missing = true;
  await assert.rejects(
    f.restore(archiveID),
    /archive lacks a recorded repository and commit/,
  );
  assert.deepEqual(f.questions, []);
  assert.deepEqual(f.events, []);
  assert(!f.state.has('ses_archived'));
  assert(f.bundles.has(archiveID));
});

test('desktop automatically recovers saved worktrees without questions and reports recovery limits', async () => {
  const f = fixture();
  const saved: WorktreeSnapshot = {
    projectID: 'project-a',
    directory: '/synthetic/project',
    repository: '/synthetic/source',
    worktree: '/synthetic/project',
    commit: 'a'.repeat(40),
    branch: 'old-branch',
    dirty: true,
  };
  f.archived('project-a', archiveID, false, [saved]);
  f.recovery.missing = true;
  await f.restore(archiveID);
  assert.deepEqual(f.questions, []);
  const message = f.reports[0] ?? '';
  assert.match(message, /Open ses_archived/);
  assert.match(message, /Archive retained:/);
  assert.match(
    message,
    /Automatically recreated 1 Git worktree\(s\) at the recorded commits/,
  );
  assert.match(message, /Only committed files were restored/);
  assert.match(message, /Dependencies and environment files were not restored/);
  assert.match(message, /Uncommitted or untracked files were not recovered/);
  assert.equal(f.recovery.requests[0]?.ref, saved.commit);
  assert.deepEqual(f.events, ['recreate', 'import']);
});

test('desktop stops restoration before writes when the plugin unloads', async () => {
  const f = fixture();
  f.archived();
  f.answers.push({ archive: archiveID });
  f.onAnswer(() => f.abort.abort());
  await assert.rejects(f.restore(), {
    name: 'AbortError',
  });
  assert.deepEqual(f.events, []);
});

test('desktop reports no archives for the project or requested session without restoration', async (t) => {
  for (const argument of ['', 'ses_missing'])
    await t.test(argument || 'project', async () => {
      const f = fixture();
      if (argument) f.archived();
      await f.restore(argument);
      assert.match(
        f.reports[0] ?? '',
        argument
          ? /No session archives.*ses_missing.*this project/
          : /No session archives/,
      );
      assert.deepEqual(f.questions, []);
      assert.deepEqual(f.events, []);
    });
});

test('desktop restore rejects a different invoking project ID even at the same directory', async () => {
  const f = fixture();
  f.state.set('ses_owner', transfer('ses_owner', 'project-alias'));
  f.archived();
  await assert.rejects(
    f.restore(archiveID),
    /command belongs to another project/,
  );
  assert.deepEqual(f.events, []);
});

test('desktop restore rejects queued delivery, attachments, and mentions before writes', async () => {
  const f = fixture();
  f.archived();
  await assert.rejects(f.restore(archiveID, 'queue'), /cannot be queued/);
  for (const attachment of [
    { files: [{ uri: 'file:///synthetic/project/file.txt' }] },
    { agents: [{ name: 'reviewer' }] },
    { skills: [{ id: Skill.ID.make('review') }] },
  ])
    await assert.rejects(
      f.restore({ text: archiveID, ...attachment }),
      /do not accept attachments or mentions/,
    );
  assert.deepEqual(f.events, []);
});

test('desktop refuses a second restore while the first waits for archive selection', async () => {
  const f = fixture();
  const entered = new Promise<void>((resolve) => f.onAnswer(resolve));
  let release!: () => void;
  f.holdAnswer(
    new Promise<void>((resolve) => {
      release = resolve;
    }),
  );
  f.archived();
  const pending = f.restore();
  await entered;
  try {
    await assert.rejects(f.restore(archiveID), /operation is in progress/);
  } finally {
    release();
    await pending;
  }
  assert.deepEqual(f.events, []);
});

test('desktop result failure states that restoration completed and must not be retried', async () => {
  const f = fixture();
  f.archived();
  f.failReport();
  await assert.rejects(
    f.restore(archiveID),
    /was restored.*do not restore it again/,
  );
  assert(f.state.has('ses_archived'));
  assert(f.bundles.has(archiveID));
  assert.deepEqual(f.questions, []);
});
