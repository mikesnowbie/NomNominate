import { readFileSync } from 'node:fs';
import { afterAll, beforeAll, beforeEach, describe, it } from 'vitest';
import {
  assertFails,
  assertSucceeds,
  initializeTestEnvironment,
  type RulesTestEnvironment,
} from '@firebase/rules-unit-testing';
import {
  collection,
  doc,
  getDoc,
  getDocs,
  query,
  setDoc,
  updateDoc,
  where,
} from 'firebase/firestore';

let env: RulesTestEnvironment;

const SESSION = 'sessions/s1';
const dbFor = (uid: string) => env.authenticatedContext(uid).firestore();
const nomination = (submittedBy: unknown) => ({
  text: 'Tacos',
  normalizedKey: 'tacos',
  source: 'freeText',
  submittedBy,
});

beforeAll(async () => {
  env = await initializeTestEnvironment({
    projectId: 'demo-nomnominate-rules',
    firestore: { rules: readFileSync(new URL('../../firestore.rules', import.meta.url), 'utf8') },
  });
});

beforeEach(async () => {
  await env.clearFirestore();
  await env.withSecurityRulesDisabled(async (ctx) => {
    const db = ctx.firestore();
    await setDoc(doc(db, SESSION), { creatorUid: 'creator', status: 'nominating' });
    await setDoc(doc(db, `${SESSION}/participants/creator`), { nickname: 'Host' });
    await setDoc(doc(db, `${SESSION}/participants/voter`), { nickname: 'TacoLover' });
  });
});

afterAll(async () => {
  await env.cleanup();
});

describe('sessions', () => {
  const createAs = (provider: 'google.com' | 'anonymous', creatorUid = 'host') =>
    setDoc(
      doc(env.authenticatedContext('host', { firebase: { sign_in_provider: provider } }).firestore(), 'sessions/new'),
      { creatorUid, status: 'nominating' }
    );

  it('lets a Google account create a session', async () => {
    await assertSucceeds(createAs('google.com'));
  });

  it('stops an anonymous guest from creating a session', async () => {
    await assertFails(createAs('anonymous'));
  });

  it('stops a host from creating a session for someone else', async () => {
    await assertFails(createAs('google.com', 'other'));
  });

  it('lets a signed-in user open a session they have the ID for', async () => {
    await assertSucceeds(getDoc(doc(dbFor('stranger'), SESSION)));
  });

  it('lets a creator list their own sessions', async () => {
    const mine = query(collection(dbFor('creator'), 'sessions'), where('creatorUid', '==', 'creator'));
    await assertSucceeds(getDocs(mine));
  });

  it('stops anyone from listing all sessions', async () => {
    await assertFails(getDocs(collection(dbFor('stranger'), 'sessions')));
  });

  it("stops anyone from listing another creator's sessions", async () => {
    const theirs = query(collection(dbFor('stranger'), 'sessions'), where('creatorUid', '==', 'creator'));
    await assertFails(getDocs(theirs));
  });

  it('stops signed-out reads', async () => {
    await assertFails(getDoc(doc(env.unauthenticatedContext().firestore(), SESSION)));
  });
});

describe('nominations', () => {
  const ref = (uid: string) => doc(dbFor(uid), `${SESSION}/nominations/n1`);

  it('lets a participant nominate as themselves', async () => {
    await assertSucceeds(setDoc(ref('voter'), nomination(['voter'])));
  });

  it('stops a participant from nominating as someone else', async () => {
    await assertFails(setDoc(ref('voter'), nomination(['creator'])));
  });

  it('stops a participant from padding the nomination count', async () => {
    await assertFails(setDoc(ref('voter'), nomination(['voter', 'creator', 'ghost'])));
  });

  it('stops nominations from someone who has not joined', async () => {
    await assertFails(setDoc(ref('stranger'), nomination(['stranger'])));
  });

  it('stops nominations once voting has started', async () => {
    await assertSucceeds(updateDoc(doc(dbFor('creator'), SESSION), { status: 'voting' }));
    await assertFails(setDoc(ref('voter'), nomination(['voter'])));
  });
});
