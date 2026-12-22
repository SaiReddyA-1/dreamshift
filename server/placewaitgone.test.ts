// The chats of a person who is no longer on the server stay (removeperson.ts). One that waited for a place (its
// computer offline, or server memory) must not stop the 20 s retry of held turns for everyone else.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'td-placewaitgone-'));
Object.assign(process.env, {
  HOME: dir,
  USERPROFILE: dir,
  TASKDESK_DATA: dir,
  TASKDESK_MODE: 'server',
  TASKDESK_MOBILE: '0',
  TASKDESK_CLAUDE: path.join(dir, 'no-claude'),
  TASKDESK_ACCOUNT_USAGE: 'off',
});
// Only Ana is on the server: Bob was removed.
const ana = { id: 'ana', name: 'ana', linuxUser: 'td-ana', admin: true, git: { name: 'ana', email: 'ana@example.com' }, gateway: { port: 7400 }, accountOrder: [], allowAgentWake: 'no' };
fs.writeFileSync(path.join(dir, 'people.json'), JSON.stringify({ people: [ana] }));

const store = await import('./store.ts');
const { retryPlaceWaits } = await import('./runner.ts');

test("a removed person's chat that waits for a place: the retry passes over it and Ana's held turn goes on", async () => {
  const held = (owner: string, since: number) => {
    const id = store.createTask({ prompt: 'x', cwd: dir, model: 'opus', owner }).id;
    store.updateTask(id, { status: 'working', placeWait: { since, reason: 'your computer is offline', text: 'x', mode: 'continue' } } as never);
    return id;
  };
  held('bob', 1);
  const anas = held('ana', 2);
  await assert.doesNotReject(retryPlaceWaits());
  assert.equal(store.getTask(anas)!.placeWait ?? null, null);
});
