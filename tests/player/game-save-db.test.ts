/** Lưu tiến trình game (docs/nghiep-vu/107 §5): the statements of src/lib/save/server.ts as Prisma sends them, on a Postgres with every migration replayed. */
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { createServer, type AddressInfo } from 'node:net';
import type { PGlite } from '@electric-sql/pglite';
import type { PGLiteSocketServer } from '@electric-sql/pglite-socket';
import type { GameSave } from '../../src/lib/save/standard';

let db: PGlite;
let server: PGLiteSocketServer;
let prisma: typeof import('../../src/lib/prisma').prisma;
let saves: typeof import('../../src/lib/save/server');
const ME = '98000000-0000-4000-8000-0000000000aa';
const G = 'g9k-2048';
const level = (n: number): GameSave => ({ version: 2, level: n, score: n * 10, data: { n } });
/** The table takes one write per game each half second. */
const later = () => db.exec(`UPDATE "GameSave" SET "updatedAt" = "updatedAt" - interval '1 minute'`);

const freePort = () =>
    new Promise<number>((resolve, reject) => {
        const s = createServer().once('error', reject);
        s.listen(0, '127.0.0.1', () => {
            const { port } = s.address() as AddressInfo;
            s.close(() => resolve(port));
        });
    });

before(async () => {
    const { migratedDb } = await import('../../tools/db-test/migrated-db.mjs');
    const { PGLiteSocketServer: Server } = await import('@electric-sql/pglite-socket');
    db = (await migratedDb()).db;
    await db.exec(`INSERT INTO "User"(id, email) VALUES ('${ME}', 's98@example.test'); INSERT INTO "Player"(id, status, "userId", "linkedAt") VALUES ('${ME}', 'LINKED', '${ME}', now());`);
    const port = await freePort();
    server = new Server({ db, port, host: '127.0.0.1' });
    await server.start();
    process.env.DATABASE_URL = process.env.DIRECT_URL = `postgresql://postgres:postgres@127.0.0.1:${port}/postgres?sslmode=disable&connection_limit=1`;
    ({ prisma } = await import('../../src/lib/prisma'));
    saves = await import('../../src/lib/save/server');
});
after(async () => {
    await prisma?.$disconnect();
    await server?.stop();
    await db?.close();
});

test('write, read back, write on; a device that has not seen the last one is told', async () => {
    assert.equal(await saves.readGameSave(ME, G), null);
    const first = await saves.writeGameSave(ME, G, level(3), null, false);
    assert.equal(first.ok && first.rev, 1);
    assert.deepEqual((await saves.readGameSave(ME, G))!.state, level(3));
    assert.deepEqual(await saves.writeGameSave(ME, G, level(4), 1, false), { ok: false, busy: true }, 'too soon');
    await later();
    const second = await saves.writeGameSave(ME, G, level(4), 1, false);
    assert.equal(second.ok && second.rev, 2);
    for (const base of [null, 1]) {
        const stale = await saves.writeGameSave(ME, G, level(1), base, false);
        assert.ok(!stale.ok && 'conflict' in stale && stale.conflict.rev === 2 && stale.conflict.state!.level === 4, String(base));
    }
    assert.equal((await saves.readGameSave(ME, G))!.state!.level, 4);
});

test('the copy put aside: after a choice, a start over, or a save clearly behind; not after an ordinary save', async () => {
    const previous = async () => (await db.query<{ previous: GameSave | null; version: number }>(`SELECT "previous", "version" FROM "GameSave" WHERE "gameSlug" = '${G}'`)).rows[0];
    assert.deepEqual(await previous(), { previous: null, version: 2 });
    await saves.writeGameSave(ME, G, level(5), 2, true);
    assert.equal((await previous()).previous!.level, 4);
    await later();
    await saves.writeGameSave(ME, G, level(6), 3, false);
    assert.equal((await previous()).previous!.level, 4);
    await later();
    await saves.writeGameSave(ME, G, null, 4, false);
    assert.equal((await previous()).previous!.level, 6);
    const now = await saves.readGameSave(ME, G);
    assert.deepEqual([now!.state, now!.rev], [null, 5]);
});

test('the list says level and score, never what is inside', async () => {
    await saves.writeGameSave(ME, 'g9k-sudoku', { version: 1, level: 2, score: 7, data: { secret: 1 } }, null, false);
    await saves.writeGameSave(ME, 'g9k-river-detective', { version: 1, done: true, data: {} }, null, false);
    const list = await saves.listGameSaves(ME);
    assert.deepEqual(list.map((s) => [s.game, s.level, s.score, s.open, s.rev]).sort(), [['g9k-2048', null, null, false, 5], ['g9k-river-detective', null, null, false, 1], ['g9k-sudoku', 2, 7, true, 1]]);
    assert.doesNotMatch(JSON.stringify(list), /secret/);
});
