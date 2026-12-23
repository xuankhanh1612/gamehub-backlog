// Lưu tiến trình game (docs/nghiep-vu/107-luu-tien-trinh-game.md): SDK, chuẩn bản lưu, máy và tài khoản, ba game mẫu.
import { beforeEach, test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import vm from 'node:vm';
import { IDBFactory } from 'fake-indexeddb';
import { inTx, setIndexedDBFactory } from '../../src/lib/player/db';
import { commitLink, getOrCreateGuest, signOutDevice } from '../../src/lib/player/identity';
import { parseSdkMessage } from '../../src/lib/player/playSession';
import { readFrameEvent } from '../../src/lib/playground/inspector';
import type { ActiveIdentity } from '../../src/lib/player/types';
import { allSaves, readSave, writeSave, type LocalSave } from '../../src/lib/save/book';
import { pushAll, savedGames } from '../../src/lib/save/cloud';
import { decide, sameState, type RemoteSave } from '../../src/lib/save/decide';
import { createDesk, type DeskOptions, type SaveDesk } from '../../src/lib/save/desk';
import { checkSave, clearlyFurther, isEmpty, keepRound, SAVE_MAX_BYTES, withoutRound, type GameSave } from '../../src/lib/save/standard';

const read = (f: string) => readFileSync(f, 'utf8');
const plain = <T>(x: T): T => JSON.parse(JSON.stringify(x));
const tick = (ms = 0) => new Promise((r) => setTimeout(r, ms));
const GAME = 'g9k-2048';
const ME = '11111111-1111-4111-8111-111111111111';
const ACCOUNT: ActiveIdentity = { kind: 'account', playerId: ME, userId: 'u1', ephemeral: false };
const GUEST: ActiveIdentity = { kind: 'guest', playerId: ME, secret: 's', registered: true, ephemeral: false };

const desks: SaveDesk[] = [];
beforeEach(async () => {
    // A desk of the test before still has a timer: it goes now, not into the next test's store.
    desks.splice(0).forEach((d) => d.leave());
    await tick(20);
    setIndexedDBFactory(new IDBFactory());
});

// ─── The standard ────────────────────────────────────────────────────────────
test('a save: plain JSON with a version, at most 32 KB, nothing about the player', () => {
    assert.deepEqual(checkSave({ version: 1, level: 3, data: { a: [1] } }).save, { version: 1, level: 3, data: { a: [1] } });
    const errors: [unknown, string][] = [
        ['{', 'json'], [null, 'json'], [[1], 'json'], [{ level: 1 }, 'version'], [{ version: 1.5 }, 'version'], [{ version: 0 }, 'version'], [{ version: 1, stars: 3 }, 'field'],
        [{ version: 1, score: -1 }, 'number'], [{ version: 1, level: '3' }, 'number'], [{ version: 1, done: 1 }, 'done'], [{ version: 1, data: 'x'.repeat(SAVE_MAX_BYTES) }, 'size'],
        [{ version: 1, data: 'a\u0000b' }, 'text'], [{ version: 1, data: '\ud83d' }, 'text'], [{ version: 1, data: { who: 'an.nguyen@example.com' } }, 'personal'],
    ];
    for (const [input, code] of errors) assert.equal(checkSave(input).error, code, JSON.stringify(input)?.slice(0, 60));
    // Vietnamese letters take more than one byte each.
    assert.equal(checkSave({ version: 1, data: 'ế'.repeat(11_000) }).error, 'size');
});

test('clearly further: a higher level, else over a tenth more progress', () => {
    const s = (level: number | null, progress: number): GameSave => ({ version: 1, level, progress, data: {} });
    assert.equal(clearlyFurther(s(5, 0), s(4, 900)), true);
    assert.equal(clearlyFurther(s(4, 900), s(5, 0)), false);
    assert.equal(clearlyFurther(s(null, 1050), s(null, 1000)), false, 'a little ahead is not worth a question');
    assert.equal(clearlyFurther(s(null, 1200), s(null, 1000)), true);
    assert.equal(clearlyFurther(s(null, 1), null), true);
    assert.equal(clearlyFurther(null, s(null, 1)), false);
});

// ─── g9k.js ──────────────────────────────────────────────────────────────────
function sdk({ framed = true, storage = {} as Record<string, string> } = {}) {
    const listeners: Record<string, ((e: unknown) => void)[]> = {};
    const sent: Record<string, unknown>[] = [], said: string[] = [];
    const parent = { postMessage: (m: Record<string, unknown>) => sent.push(plain(m)) };
    const document = { currentScript: null, hidden: false, addEventListener: (t: string, f: () => void) => void (listeners['doc:' + t] ??= []).push(f) };
    const win: Record<string, unknown> = {
        document, console: { warn: (t: string) => said.push(t), error: (t: string) => said.push(t) }, location: { pathname: '/g/x.html' },
        localStorage: { getItem: (k: string) => storage[k] ?? null, setItem: (k: string, v: string) => void (storage[k] = v), removeItem: (k: string) => void delete storage[k] },
        addEventListener: (t: string, f: (e: unknown) => void) => void (listeners[t] ??= []).push(f),
        removeEventListener: (t: string, f: unknown) => void (listeners[t] = (listeners[t] ?? []).filter((x) => x !== f)),
    };
    win.window = win;
    win.parent = framed ? parent : win;
    vm.runInNewContext(read('public/g/g9k.js'), Object.assign(win, { setTimeout, clearTimeout, URL, Date }));
    const fire = (type: string, e: unknown = {}) => [...(listeners[type] ?? [])].forEach((f) => f(e));
    type Api = { load: (o?: object) => Promise<GameSave | null>; save: (s: unknown) => boolean; clearSave: () => void; unsaved: () => unknown };
    return { G9K: win.G9K as Api, sent, said, storage, document, fire, answer: (data: object, source: unknown = parent) => fire('message', { source, data }) };
}

test('G9K.load asks the page once, waits as long as the page says, and gives the save back', async () => {
    const s = sdk();
    assert.equal(s.G9K.save({ version: 1 }), false, 'nothing is saved before load() has answered');
    const p = s.G9K.load();
    assert.equal(s.G9K.load(), p);
    assert.deepEqual(s.sent, [{ type: 'g9k:load', own: null }]);
    s.answer({ type: 'g9k:restore', wait: true });
    s.answer({ type: 'g9k:restore', state: { version: 9 } }, {}); // another window
    s.answer({ type: 'g9k:restore', state: { version: 1, level: 4 }, known: true });
    assert.deepEqual(plain(await p), { version: 1, level: 4 });
});

test('G9K.save joins calls within a second, sends the last when the tab hides, and refuses a bad save out loud', async () => {
    const s = sdk();
    const p = s.G9K.load();
    s.answer({ type: 'g9k:restore', state: null, known: true });
    assert.equal(await p, null);
    const saves = () => s.sent.filter((m) => m.type === 'g9k:save').map((m) => (m.state as GameSave).level);
    for (let level = 1; level <= 50; level++) assert.equal(s.G9K.save({ version: 1, level }), true);
    assert.deepEqual(saves(), [1]);
    s.document.hidden = true;
    s.fire('doc:visibilitychange');
    assert.deepEqual(saves(), [1, 50]);
    s.G9K.save({ version: 1, level: 51 });
    assert.deepEqual(plain(s.G9K.unsaved()), { version: 1, level: 51 }, 'the page can take the one still waiting');
    assert.equal(s.G9K.unsaved(), null);
    for (const [bad, why] of [[{ version: 1, data: 'x'.repeat(40_000) }, /bytes, and the limit is 32768/], [{ version: 1, coins: 3 }, /"coins" is not a field/], [{ level: 1 }, /version/], [{ version: 1, data: 'me@example.com' }, /e-mail/], [{ version: 1, score: 1.5 }, /score must be a whole number/]] as const) {
        assert.equal(s.G9K.save(bad), false);
        assert.match(s.said.at(-1)!, why);
        assert.notEqual(checkSave(bad).error, null, 'the page would refuse it too');
    }
});

test('old localStorage moves once, and is removed only when Game9K says the save is kept', async () => {
    const convert = (text: string) => ({ version: 1, level: Number(text), round: { x: 1 } });
    const s = sdk({ storage: { old: '7' } });
    const p = s.G9K.load({ oldKey: 'old', convert });
    s.answer({ type: 'g9k:restore', state: null, known: false });
    assert.equal((await p)!.level, 7);
    assert.deepEqual(s.sent.at(-1), { type: 'g9k:save', state: { version: 1, level: 7, round: { x: 1 } }, moved: true });
    assert.equal(s.storage.old, '7');
    s.answer({ type: 'g9k:saved', ok: true });
    assert.equal(s.storage.old, undefined);

    // Started over elsewhere, or already moved: the old number does not come back.
    const again = sdk({ storage: { old: '7' } });
    const q = again.G9K.load({ oldKey: 'old', convert });
    again.answer({ type: 'g9k:restore', state: null, known: true });
    assert.equal(await q, null);

    // A challenge starts a new round, and the whole old save is still handed over.
    const fresh = sdk({ storage: { old: '7' } });
    const r = fresh.G9K.load({ oldKey: 'old', convert });
    fresh.answer({ type: 'g9k:restore', state: null, known: false, fresh: true });
    assert.deepEqual(plain(await r), { version: 1, level: 7 });
    assert.deepEqual((fresh.sent.at(-1)!.state as GameSave).round, { x: 1 });
});

test('alone, without Game9K around it, the game keeps its save in this browser and hands it over later', async () => {
    const s = sdk({ framed: false, storage: { old: '3' } });
    assert.equal((await s.G9K.load({ oldKey: 'old', convert: (t: string) => ({ version: 1, level: Number(t) }) }))!.level, 3);
    assert.equal(s.storage.old, undefined);
    await tick(1_010);
    s.G9K.save({ version: 1, level: 4 });
    assert.equal(s.sent.length, 0);
    const later = sdk({ storage: s.storage });
    void later.G9K.load();
    assert.equal((later.sent[0].own as { state: GameSave }).state.level, 4);
    later.answer({ type: 'g9k:restore', state: { version: 1, level: 4 }, known: true });
    assert.deepEqual(later.storage, {});
});

test('the page and the studio tester read the three messages, from the game’s own origin only', () => {
    const o = 'https://game9k.com';
    assert.deepEqual(parseSdkMessage({ type: 'g9k:save', state: { version: 1 }, moved: 1 }, o, [o]), { type: 'save', state: { version: 1 }, moved: false });
    assert.deepEqual(parseSdkMessage({ type: 'g9k:load' }, o, [o]), { type: 'load', own: null });
    assert.equal(parseSdkMessage({ type: 'g9k:clear' }, 'https://other.test', [o]), null);
    assert.equal(readFrameEvent({ type: 'g9k:save', state: { version: 1, x: 1 } }, 5)!.problem, 'field');
    assert.equal(readFrameEvent({ type: 'g9k:save', state: { version: 1 } }, 5)!.problem, undefined);
});

// ─── Which copy ──────────────────────────────────────────────────────────────
const at = (minutes: number) => new Date(Date.UTC(2026, 11, 23, 10, minutes)).toISOString();
const here = (o: Partial<LocalSave> & { state: GameSave | null }): LocalSave => ({ game: GAME, at: at(0), base: 1, dirty: true, ...o });
const level = (n: number): GameSave => ({ version: 1, level: n, data: { n } });

test('two devices: one that grew out of the other goes on; apart, the newest wins unless the older is clearly further', () => {
    const there = (state: GameSave | null, rev: number, m: number): RemoteSave => ({ state, rev, at: at(m) });
    assert.equal(decide(null, there(level(3), 1, 0)), 'remote');
    assert.equal(decide(here({ state: level(3), base: null }), null), 'local');
    assert.equal(decide(here({ state: level(3) }), there(level(2), 1, 0)), 'local', 'played on from it');
    assert.equal(decide(here({ state: level(3), dirty: false }), there(level(5), 4, 9)), 'remote');
    assert.equal(decide(here({ state: level(3), dirty: false }), there(level(1), 4, 9)), 'remote', 'the other device knew level 3 and started over');
    assert.equal(decide(here({ state: level(3), at: at(5) }), there({ ...level(3), data: { n: 4 } }, 2, 1)), 'local');
    assert.equal(decide(here({ state: level(3), at: at(5) }), there(level(3), 2, 9)), 'same');
    assert.equal(decide(here({ state: level(2), at: at(5) }), there(level(9), 2, 1)), 'ask');
    assert.equal(decide(here({ state: level(9), at: at(1) }), there(level(2), 2, 5)), 'ask');
    assert.equal(decide(here({ state: level(9), at: at(5) }), there(level(2), 2, 1)), 'local');
    assert.equal(decide(here({ state: null }), there(level(2), 2, 1)), 'remote');
    // This phone's clock is an hour ahead: by the server's clock its save is the older one.
    assert.equal(decide(here({ state: { version: 1, score: 100, data: { a: 1 } }, at: at(59) }), there({ version: 1, score: 100, data: { a: 2 } }, 2, 20), -3_600_000), 'remote');
    assert.equal(sameState({ a: 1, b: [{ c: 1, d: 2 }] }, { b: [{ d: 2, c: 1 }], a: 1 }), true, 'jsonb changes the order of keys');
});

// ─── The desk ────────────────────────────────────────────────────────────────
/** An account's copy, with the rules of src/lib/save/server.ts; the real statements run in game-save-db.test.ts. */
function cloud(start: RemoteSave | null = null) {
    const c = { save: start, previous: null as GameSave | null, puts: [] as { base: number | null; keep?: boolean; state: GameSave | null }[], down: false, daily: null as object | null };
    const json = (status: number, body: object) => new Response(JSON.stringify(body), { status });
    const fetchImpl = (async (url: string, init?: RequestInit) => {
        if (c.down) throw new TypeError('offline');
        if (url === '/api/daily') return json(200, c.daily ?? { challenge: null });
        if (init?.method !== 'PUT') return json(200, { save: c.save, now: new Date().toISOString() });
        const b = JSON.parse(String(init.body)) as (typeof c.puts)[number];
        c.puts.push(b);
        if (c.save && c.save.rev !== b.base) return json(409, { save: c.save });
        if (b.keep) c.previous = c.save?.state ?? null;
        c.save = { state: b.state, rev: (c.save?.rev ?? 0) + 1, at: new Date().toISOString() };
        return json(200, { rev: c.save.rev });
    }) as unknown as typeof fetch;
    return Object.assign(c, { fetchImpl });
}
function open(o: Partial<DeskOptions> = {}, c = cloud()) {
    const replies: Record<string, unknown>[] = [], asked: unknown[] = [], fresh: unknown[] = [];
    const desk = createDesk({
        game: GAME, challenge: false, reply: (m) => replies.push(plain(m)), identity: async () => ACCOUNT, onFresh: (w) => fresh.push(w), fetchImpl: c.fetchImpl,
        ask: async (a, b) => (asked.push([a.level, b.level]), 'here'), ...o,
    });
    desks.push(desk);
    return { desk, replies, asked, fresh, c };
}
const row = (game = GAME) => inTx(['meta'], 'readonly', (tx) => readSave(tx, ME, game));
const put = (s: LocalSave) => inTx(['meta'], 'readwrite', (tx) => writeSave(tx, ME, s));

test('a guest: kept on the device, back on the next visit, nothing sent', async () => {
    const a = open({ identity: async () => GUEST });
    await a.desk.save(level(1));
    assert.equal(await row(), null, 'not before the game has asked');
    await a.desk.load(null);
    await a.desk.save(level(2));
    a.desk.leave();
    assert.deepEqual(a.replies.at(-1), { type: 'g9k:saved', ok: true });
    const b = open({ identity: async () => GUEST });
    await b.desk.load(null);
    assert.deepEqual(b.replies[0], { type: 'g9k:restore', state: level(2), known: true, fresh: false });
    assert.equal(a.c.puts.length + b.c.puts.length, 0);
});

test('an account: the second device opens at the same level', async () => {
    const a = open();
    await a.desk.load(null);
    await a.desk.save(level(6));
    a.desk.leave();
    await tick(20);
    assert.equal((await row())!.dirty, false);
    setIndexedDBFactory(new IDBFactory()); // another machine
    const b = open({}, a.c);
    await b.desk.load(null);
    assert.deepEqual(b.replies[0].state, level(6));
});

test('two devices apart: asked once, before the game starts; the copy not chosen is put aside on both sides', async () => {
    await put(here({ state: level(2), base: 1, at: new Date().toISOString() }));
    const c = cloud({ state: level(9), rev: 4, at: at(0) });
    const mine = open({}, c);
    await mine.desk.load(null);
    assert.deepEqual(mine.asked, [[2, 9]]);
    assert.deepEqual(mine.replies.map((r) => r.state), [level(2)]);
    assert.deepEqual([c.save!.state, c.previous], [level(2), level(9)]);
    await tick(10);
    assert.deepEqual((await row())!.prev!.state, level(9));

    await put(here({ state: level(2), base: 1, at: new Date().toISOString() }));
    const other = open({ ask: async () => 'there' }, cloud({ state: level(9), rev: 4, at: at(0) }));
    await other.desk.load(null);
    assert.deepEqual(other.replies[0].state, level(9));
    await tick(10);
    assert.deepEqual([(await row())!.state, (await row())!.prev!.state, (await row())!.dirty], [level(9), level(2), false]);
});

test('while playing: a copy clearly further on the server is never written over, and nobody is interrupted', async () => {
    const c = cloud();
    const a = open({}, c);
    await a.desk.load(null);
    await a.desk.save(level(2));
    c.save = { state: level(8), rev: 5, at: at(1) };
    a.desk.leave();
    await tick(20);
    assert.deepEqual([c.save.state, a.asked.length, (await row())!.dirty], [level(8), 0, true]);
    const next = open({}, c);
    await next.desk.load(null);
    assert.deepEqual(next.asked, [[2, 8]], 'asked at the next opening');

    // Behind this one: this device's save goes through and the other copy is put aside.
    c.save = { state: level(1), rev: 9, at: at(1) };
    await next.desk.save(level(3));
    next.desk.leave();
    await tick(20);
    assert.deepEqual([c.save.state, c.previous], [level(3), level(1)]);
});

test('an answer that comes after the game was opened again does not bring the old save back', async () => {
    const c = cloud();
    let go = () => undefined as void;
    const slow = (async (url: string, init?: RequestInit) => {
        if (init?.method === 'PUT') await new Promise<void>((r) => (go = r));
        return c.fetchImpl(url, init);
    }) as unknown as typeof fetch;
    const a = open({ fetchImpl: slow });
    await a.desk.load(null);
    await a.desk.save(level(2));
    a.desk.leave();
    await tick(10);
    const b = open({}, c);
    await b.desk.load(null);
    await tick(5);
    await b.desk.save(level(3));
    go();
    await tick(20);
    assert.deepEqual([(await row())!.state, (await row())!.dirty], [level(3), true]);
    b.desk.leave();
    await tick(20);
    assert.deepEqual([c.save!.state, (await row())!.dirty], [level(3), false]);
});

test('no network: the game opens with the device’s copy and the save goes later', async () => {
    const c = cloud();
    c.down = true;
    const a = open({}, c);
    await a.desk.load(null);
    await a.desk.save(level(4));
    a.desk.leave();
    await tick(10);
    assert.equal((await row())!.dirty, true);
    c.down = false;
    await open({}, c).desk.load(null).then(() => pushAll(ME, c.fetchImpl));
    assert.deepEqual(c.save!.state, level(4));
});

const ROUND: GameSave = { version: 1, level: 3, score: 500, progress: 500, data: { stars: 7 }, round: { moves: 'lurd' } };
test('a challenge, and today’s daily game, start a new round; the unfinished one waits untouched', async () => {
    assert.equal(withoutRound({ version: 1, score: 90, round: { a: 1 } }), null, 'the score was that round’s');
    assert.deepEqual(keepRound(null, { version: 1, score: 40, round: { a: 1 } }), { version: 1 });
    assert.equal(isEmpty({ version: 1, level: 2 }), false, 'a game may keep its level and nothing else');
    assert.deepEqual(keepRound(ROUND, { version: 1, level: 4, score: 20, data: { stars: 8 }, round: { moves: 'x' } }), { ...ROUND, level: 4, data: { stars: 8 } });

    for (const why of ['challenge', 'daily'] as const) {
        setIndexedDBFactory(new IDBFactory());
        await put(here({ state: ROUND, base: null }));
        const c = cloud();
        if (why === 'daily') c.daily = { challenge: { gameSlug: GAME }, progress: { done: false } };
        const a = open({ challenge: why === 'challenge', identity: async () => GUEST }, c);
        await a.desk.load(null);
        const { round: _r, ...rest } = ROUND;
        assert.deepEqual(a.replies[0], { type: 'g9k:restore', state: rest, known: true, fresh: true });
        assert.deepEqual(a.fresh, [why]);
        await a.desk.save({ version: 1, score: 40, data: { stars: 9 }, round: { moves: 'l' } });
        await a.desk.save({ version: 1 }); // the new round is over
        assert.deepEqual((await row())!.state, { ...ROUND, data: { stars: 9 } });
    }
    const done = cloud();
    done.daily = { challenge: { gameSlug: GAME }, progress: { done: true } };
    await put(here({ state: ROUND, base: null }));
    const b = open({ identity: async () => GUEST }, done);
    await b.desk.load(null);
    assert.deepEqual(b.replies[0].state, ROUND, 'the challenge is done: the old round opens again');
});

test('start over: the save goes on every device, the last one is put aside, and the old localStorage does not return', async () => {
    const c = cloud();
    const a = open({}, c);
    await a.desk.load(null);
    await a.desk.save(level(5));
    await a.desk.clear();
    assert.deepEqual([c.save!.state, (await row())!.state, (await row())!.prev!.state], [null, null, level(5)]);
    const b = open({}, c);
    await b.desk.load(null);
    assert.deepEqual([b.replies[0].state, b.replies[0].known], [null, true]);
});

test('a save clearly behind the last one keeps that one aside; a bad one is refused and changes nothing', async () => {
    const a = open({ identity: async () => GUEST });
    await a.desk.load(null);
    await a.desk.save(level(5));
    await a.desk.save(level(1));
    assert.deepEqual((await row())!.prev!.state, level(5));
    await a.desk.save({ version: 1, data: 'x'.repeat(40_000) });
    assert.deepEqual(a.replies.at(-1), { type: 'g9k:saved', ok: false, error: 'size' });
    assert.deepEqual((await row())!.state, level(1));
});

test('played alone, then on Game9K: taken in, unless Game9K has one clearly further', async () => {
    const own = { state: level(4), at: Date.now() };
    const a = open({ identity: async () => GUEST });
    await a.desk.load(own);
    assert.deepEqual(a.replies[0].state, level(4));
    await a.desk.save(level(9));
    const b = open({ identity: async () => GUEST });
    await b.desk.load({ state: level(2), at: Date.now() + 5_000 });
    assert.deepEqual(b.replies[0].state, level(9));
});

test('without a device store the game is told to keep its own', async () => {
    const a = open({ identity: async () => ({ kind: 'ephemeral', playerId: ME, ephemeral: true }) });
    await a.desk.load(null);
    assert.deepEqual(a.replies, [{ type: 'g9k:restore', off: true, fresh: false }]);
});

// ─── Sign-in, sign-out, the list ─────────────────────────────────────────────
test('sign-in takes the guest’s saves to the account and sends them; sign-out leaves none behind', async () => {
    const guest = await getOrCreateGuest();
    await inTx(['meta'], 'readwrite', (tx) => writeSave(tx, guest.playerId, here({ state: level(3), base: null })));
    await commitLink(guest.playerId, { playerId: ME, userId: 'u1', linkedAt: at(0) });
    assert.deepEqual([(await row())!.state, (await row())!.dirty], [level(3), true]);
    assert.deepEqual(await inTx(['meta'], 'readonly', (tx) => allSaves(tx, guest.playerId)), []);
    const c = cloud();
    await pushAll(ME, c.fetchImpl);
    assert.deepEqual([c.save!.state, (await row())!.base, (await row())!.dirty], [level(3), 1, false]);
    await signOutDevice();
    assert.equal(await row(), null);
});

test('sign-in on an account that already has the game: nothing is written over, the next opening compares', async () => {
    await put(here({ state: level(3), base: null }));
    const c = cloud({ state: level(9), rev: 2, at: at(0) });
    await pushAll(ME, c.fetchImpl);
    assert.deepEqual([c.save!.state, (await row())!.dirty], [level(9), true]);
});

test('"Đang chơi dở" lists what is unfinished, once, newest first; not what is done or started over', async () => {
    await put(here({ game: 'g9k-a', state: level(2), base: null, at: at(5) }));
    await put(here({ game: 'g9k-b', state: { ...level(9), done: true }, base: null }));
    await put(here({ game: 'g9k-c', state: null, base: null }));
    await put(here({ game: 'g9k-d', state: level(1), base: 1, dirty: false, at: at(1) }));
    const saves = [{ game: 'g9k-d', level: 4, score: null, open: true, rev: 2, at: at(9) }, { game: 'g9k-e', level: 1, score: 10, open: false, rev: 2, at: at(9) }];
    const list = await savedGames(ACCOUNT, (async () => new Response(JSON.stringify({ saves }))) as unknown as typeof fetch);
    assert.deepEqual(list.map((s) => [s.game, s.level]), [['g9k-d', 4], ['g9k-a', 2]]);
    assert.deepEqual((await savedGames(GUEST)).map((s) => s.game), ['g9k-a', 'g9k-d']);
});

// ─── A save is for playing on ────────────────────────────────────────────────
test('no score, record, XP or challenge is read from a save, and none is sent as one', () => {
    for (const f of ['desk', 'cloud', 'book', 'decide', 'server']) assert.doesNotMatch(read(`src/lib/save/${f}.ts`), /ROUND_END|\.record\(|PlayerGameStat|PlayEvent|XpLedger|ingest_events|recordEvent/, f);
    assert.doesNotMatch(read('src/app/api/player/saves/route.ts'), /PlayerGameStat|PlayEvent|ingest_events/);
    for (const f of ['src/lib/leaderboard', 'src/lib/daily/server.ts', 'src/lib/player/record.ts']) if (f.endsWith('.ts')) assert.doesNotMatch(read(f), /GameSave|lib\/save/, f);
});

// ─── The three sample games ──────────────────────────────────────────────────
const require = createRequire(import.meta.url);

test('molecule-lab: a session comes back whole; a challenge keeps the notebook and starts a new session', () => {
    const L = require('../../public/g/molecule-lab/core.js');
    const s = L.fresh();
    L.build(s, 'H2O'); L.finishTask(s); L.solve(s, 'fes', [1, 1, 1]); s.samples = 5000; L.buy(s, 'fes', 6); s.pages = 3; s.sessions = 2; s.best = 21;
    const save = plain(L.pack(s, 1000, ['hands-o'])) as GameSave;
    assert.equal(checkSave(save).error, null);
    assert.deepEqual([save.level, save.score], [3, s.stars]);
    assert.deepEqual(L.unpack(save), s);
    const next = L.unpack(withoutRound(save));
    assert.deepEqual([next.pages, next.sessions, next.best, next.book.H2O, next.n.fes, next.stars, next.samples], [3, 2, 21, 1, 0, 0, 0]);
    assert.equal(L.unpack(plain(L.pack(s, 1000, [], true))).stars, 0, 'a closed session is not closed twice');
    // A number typed into the save is not a star.
    assert.equal(L.unpack({ ...save, score: 30, round: { ...(save.round as object), stars: 30 } }).stars, s.stars);
    for (const bad of [null, {}, { version: 2, data: {} }, { version: 1 }]) assert.equal(L.unpack(bad), null);
    const js = read('public/g/molecule-lab/game.js');
    assert.match(js, /oldKey: 'g9k_molecule_lab_v1'/);
    assert.doesNotMatch(js, /localStorage/);
});

test('river-detective: the trips are made again by the rules, so a changed save is not a way to more points', () => {
    const P = require('../../public/g/river-detective/core.js');
    const p = P.puzzle({ type: 'kg', n: 4 }), s = P.create(p), path = P.solve(p).path;
    for (const m of path.slice(0, 3)) { for (let i = 0; i < p.who.length; i++) if ((m >> i) & 1) P.toggle(s, i); assert.equal(P.row(s), null); }
    P.hint(s);
    const back = P.replay(p, plain(P.tripsOf(s)), s.hints);
    assert.deepEqual([back.far, back.side, back.cost, back.trips, back.hints], [s.far, s.side, s.cost, 3, 1]);
    assert.equal(P.replay(p, path, 0), null, 'already across');
    for (const bad of [[31], [path[0], 0], ['x'], [1.5], [-1], null]) assert.equal(P.replay(p, bad, 0), null, JSON.stringify(bad));
    assert.equal(P.replay(null, [], 0), null);
    const js = read('public/g/river-detective/game.js');
    assert.match(js, /oldKey: KEY/);
    assert.match(js, /!rival && ref\.type !== 'day'/, 'today’s ferry and a friend’s code are never resumed');
    assert.doesNotMatch(js, /localStorage/);
});

test('merge-2048: the save is the seed and the moves; the score is worked out again', () => {
    const js = read('public/g/merge-2048.js');
    assert.match(js, /round: \{ seed: seed, moves: moves \}/);
    assert.doesNotMatch(js, /score = saved|saved\.score|localStorage/);
    // The longest round it saves fits the limit.
    assert.equal(checkSave({ version: 1, score: 1e9, progress: 1e9, round: { seed: -2147483648, moves: 'l'.repeat(30_000) } }).error, null);
});
