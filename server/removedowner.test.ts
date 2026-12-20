// The chats of a person who is no longer on the server stay (removeperson.ts). The service's own clock goes over all
// chats and must pass over theirs: one that waited at a limit ended the service at every start.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'td-removedowner-'));
fs.mkdirSync(path.join(dir, 'events'), { recursive: true });
Object.assign(process.env, {
  HOME: dir,
  USERPROFILE: dir,
  TASKDESK_DATA: dir,
  TASKDESK_MODE: 'server',
  TASKDESK_MOBILE: '0',
  TASKDESK_PEOPLE_HOME: path.join(dir, 'home'),
  TASKDESK_SECRETS_DIR: path.join(dir, 'secrets'),
  TASKDESK_AS: path.join(dir, 'none'),
  TASKDESK_SUDO: path.join(dir, 'none'),
  TASKDESK_CLAUDE: path.join(dir, 'no-claude'), // no agent runs: the turn of a chat that moved stops on this
  TASKDESK_ACCOUNT_USAGE: 'off',
  // One Claude account of the server with room: chats that wait at a Claude limit may go on.
  TASKDESK_ACCOUNT_TEST_TOKEN: 'not-a-real-token',
  TASKDESK_ACCOUNT_TEST_EMAIL: 'team@example.com',
  TASKDESK_ACCOUNT_TEST_SHARED: '*',
});
// Only Ana is on the server: Bob was removed.
const ana = { id: 'ana', name: 'ana', linuxUser: 'td-ana', admin: true, git: { name: 'ana', email: 'ana@example.com' }, gateway: { port: 7400 }, accountOrder: [], allowAgentWake: 'no' };
fs.writeFileSync(path.join(dir, 'people.json'), JSON.stringify({ people: [ana] }));
fs.writeFileSync(path.join(dir, 'providers.json'), JSON.stringify([{ id: 'codex', kind: 'codex', name: 'Codex', models: [] }]));

const store = await import('./store.ts');
const { tick, resumeOnServerAccount, resumeOnFallback, returnFromLimit } = await import('./runner.ts');

const chat = (owner: string, over: object) => {
  const id = store.createTask({ prompt: 'x', cwd: dir, model: 'opus', owner }).id;
  store.updateTask(id, { status: 'input', ...over } as never);
  return id;
};
const end = (...ids: string[]) => ids.forEach((id) => store.updateTask(id, { status: 'archived', pending: null, workflow: undefined } as never));

test("a removed person's chat waits at a Claude limit: the check at start and on the timer does not throw", () => {
  const bobs = chat('bob', { pending: 'limit', limitResetsAt: Date.now() + 9e6 });
  assert.doesNotThrow(() => resumeOnServerAccount());
  assert.equal(store.getTask(bobs)!.pending, 'limit');
  end(bobs);
});

test("a removed person's chat waits at a limit: the chats after it still move to a provider with room", async () => {
  const limit = { pending: 'limit', provider: 'codex', model: 'gpt-5', limitResetsAt: Date.now() + 9e6 };
  // The list has the newest chat first.
  const anas = chat('ana', limit);
  const bobs = chat('bob', limit);
  await resumeOnFallback();
  assert.equal(store.getTask(anas)!.provider ?? 'claude', 'claude');
  assert.equal(store.getTask(bobs)!.provider, 'codex');
  end(anas, bobs);
});

test("a removed person's scheduled job comes due (removed by hand, so not paused): it does not run", () => {
  const due = Date.now() - 1000;
  const bobs = chat('bob', { pending: null, workflow: { jobs: [{ id: 'j1', cron: '0 9 * * *', prompt: 'Check the mail', fresh: true, nextRunAt: due }] } });
  assert.doesNotThrow(() => tick());
  const job = store.getTask(bobs)!.workflow!.jobs[0];
  assert.deepEqual([job.nextRunAt, job.lastRunAt, job.tally?.runs], [due, undefined, undefined]);
  end(bobs);
});

test("a removed person's chat that moved off its provider at a limit: the way back on the timer does not throw", async () => {
  const bobs = chat('bob', { provider: 'codex', model: 'gpt-5', limitFrom: { provider: 'claude', model: 'opus', until: Date.now() - 1000 } });
  assert.equal(await returnFromLimit(), 0);
  assert.equal(store.getTask(bobs)!.provider, 'codex');
  assert.equal(store.getTask(bobs)!.limitFrom?.provider, 'claude');
  end(bobs);
});
