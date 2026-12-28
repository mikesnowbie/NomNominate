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
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  query,
  serverTimestamp,
  setDoc,
  Timestamp,
  updateDoc,
  where,
  writeBatch,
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
  const HOUR = 60 * 60 * 1000;
  const hostDb = (provider = 'google.com') =>
    env.authenticatedContext('host', { firebase: { sign_in_provider: provider } }).firestore();

  /** Creates sessions the way the app does: together with the host's daily count. */
  const create = ({
    db = hostDb(),
    creatorUid = 'host',
    ids = ['new'],
    limit = { windowStart: serverTimestamp(), count: 1, lastSessionId: 'new' } as object | null,
  } = {}) => {
    const batch = writeBatch(db);
    if (limit) batch.set(doc(db, 'hostLimits/host'), limit);
    for (const id of ids) batch.set(doc(db, `sessions/${id}`), { creatorUid, status: 'nominating' });
    return batch.commit();
  };

  /** Records earlier sessions, with the day starting the given number of hours ago. */
  const seedLimit = async (count: number, hoursAgo: number) => {
    const windowStart = Timestamp.fromMillis(Date.now() - hoursAgo * HOUR);
    await env.withSecurityRulesDisabled((ctx) =>
      setDoc(doc(ctx.firestore(), 'hostLimits/host'), { windowStart, count, lastSessionId: 'old' })
    );
    return windowStart;
  };

  it('lets a Google account create a session', async () => {
    await assertSucceeds(create());
  });

  it('stops an anonymous guest from creating a session', async () => {
    await assertFails(create({ db: hostDb('anonymous') }));
  });

  it('stops a host from creating a session for someone else', async () => {
    await assertFails(create({ creatorUid: 'other' }));
  });

  it('stops a session that is not counted', async () => {
    await assertFails(create({ limit: null }));
  });

  it('stops two sessions that are counted as one', async () => {
    await assertFails(create({ ids: ['new', 'extra'] }));
  });

  it('allows the fifth session in a day and stops the sixth', async () => {
    const windowStart = await seedLimit(4, 1);
    await assertSucceeds(create({ limit: { windowStart, count: 5, lastSessionId: 'new' } }));
    await assertFails(create({ ids: ['next'], limit: { windowStart, count: 6, lastSessionId: 'next' } }));
  });

  it('stops a host from resetting or lowering the count early', async () => {
    const windowStart = await seedLimit(5, 23);
    await assertFails(create());
    await assertFails(create({ limit: { windowStart, count: 1, lastSessionId: 'new' } }));
    await assertFails(deleteDoc(doc(hostDb(), 'hostLimits/host')));
  });

  it('stops a host from backdating or postdating the day', async () => {
    const windowStart = Timestamp.fromMillis(Date.now() - 48 * HOUR);
    await assertFails(create({ limit: { windowStart, count: 1, lastSessionId: 'new' } }));
    await seedLimit(2, 1);
    await assertFails(create({ limit: { windowStart, count: 3, lastSessionId: 'new' } }));
  });

  it('starts a new count after a day', async () => {
    await seedLimit(5, 25);
    await assertSucceeds(create());
  });

  it('lets an unlimited host create sessions without counting them', async () => {
    await env.withSecurityRulesDisabled((ctx) =>
      setDoc(doc(ctx.firestore(), 'unlimitedHosts/host'), {})
    );
    await seedLimit(5, 1);
    await assertSucceeds(create({ limit: null }));
    await assertFails(create({ ids: ['other'], creatorUid: 'other', limit: null }));
    await assertFails(create({ ids: ['guest'], db: hostDb('anonymous'), limit: null }));
  });

  it('stops anyone from making themselves unlimited or seeing who is', async () => {
    const mine = doc(hostDb(), 'unlimitedHosts/host');
    await assertFails(setDoc(mine, {}));
    await assertFails(deleteDoc(mine));
    await assertSucceeds(getDoc(mine));
    await assertFails(getDoc(doc(dbFor('stranger'), 'unlimitedHosts/host')));
  });

  it("stops anyone from reading or changing another host's count", async () => {
    await seedLimit(1, 1);
    const theirs = doc(dbFor('stranger'), 'hostLimits/host');
    await assertFails(getDoc(theirs));
    await assertFails(setDoc(theirs, { windowStart: serverTimestamp(), count: 1, lastSessionId: 'x' }));
    await assertSucceeds(getDoc(doc(hostDb(), 'hostLimits/host')));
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
  const ref = (uid: string, id = `${uid}_0`) => doc(dbFor(uid), `${SESSION}/nominations/${id}`);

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

  it('allows 20 nominations per person and stops the 21st', async () => {
    const db = dbFor('voter');
    const batch = writeBatch(db);
    for (let i = 0; i < 20; i++) {
      batch.set(doc(db, `${SESSION}/nominations/voter_${i}`), nomination(['voter']));
    }
    await assertSucceeds(batch.commit());
    await assertFails(setDoc(ref('voter', 'voter_20'), nomination(['voter'])));
  });

  it('stops nominations that dodge the limit with another ID', async () => {
    for (const id of ['n1', 'creator_0', 'voter_', 'voter_00', 'voter_-1', 'xvoter_0', 'voter_0x']) {
      await assertFails(setDoc(ref('voter', id), nomination(['voter'])));
    }
  });

  it('stops nominations once voting has started', async () => {
    await assertSucceeds(updateDoc(doc(dbFor('creator'), SESSION), { status: 'voting' }));
    await assertFails(setDoc(ref('voter'), nomination(['voter'])));
  });
});
