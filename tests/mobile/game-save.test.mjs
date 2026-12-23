// Lưu tiến trình game (docs/nghiep-vu/107-luu-tien-trinh-game.md): on the play page a game opens where the player left it,
// "Chơi lại từ đầu" asks once, a challenge starts a new round, two devices ask one question, /me/notebook lists what
// is unfinished, and the studio tester gives a save back. SAVE_SHOTS=<dir> saves pictures.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync } from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { BASE, ENGINES, launch } from './helpers.mjs';
import { playSession } from '../../tools/games/molecule-lab-sim.mjs';

const L = createRequire(import.meta.url)('../../public/g/molecule-lab/core.js');
const SHOTS = process.env.SAVE_SHOTS || '';
if (SHOTS) mkdirSync(SHOTS, { recursive: true });
const SIZES = [
    { name: '390', viewport: { width: 390, height: 844 }, hasTouch: true },
    { name: '1440', viewport: { width: 1440, height: 900 }, hasTouch: false },
];
const ME = '98000000-0000-4000-8000-000000000098';

/** `cloud`: signed in, with this as the account's copy of every game ({ [game]: { state, rev, at } }). */
async function start(browser, size, { cloud = null, storage = null } = {}) {
    const ctx = await browser.newContext({ viewport: size.viewport, hasTouch: size.hasTouch, deviceScaleFactor: SHOTS ? 2 : 1, locale: 'vi-VN', serviceWorkers: 'block' });
    const page = await ctx.newPage(), errors = [], puts = [];
    page.setDefaultTimeout(15_000);
    page.on('pageerror', (e) => errors.push(e.message));
    await page.route(/^https?:\/\/(?!localhost|127\.0\.0\.1)/, (r) => r.abort());
    await page.route('**/api/auth/session', (r) => r.fulfill({ json: cloud ? { user: { id: ME, name: 'Phi hành gia' }, expires: '2099-01-01T00:00:00.000Z' } : null }));
    if (cloud) {
        await page.route('**/api/player/notes', (r) => r.fulfill({ json: { notes: {} } }));
        await page.route('**/api/player/link', (r) => r.fulfill({ json: { playerId: ME, merged: false } }));
        await page.route('**/api/player/saves**', (r) => {
            const now = new Date().toISOString(), game = new URL(r.request().url()).searchParams.get('game');
            if (r.request().method() === 'PUT') {
                const b = r.request().postDataJSON(), there = cloud[b.game];
                puts.push(b);
                if (there && there.rev !== b.base) return r.fulfill({ status: 409, json: { save: there } });
                cloud[b.game] = { state: b.state, rev: (there?.rev ?? 0) + 1, at: now };
                return r.fulfill({ json: { rev: cloud[b.game].rev, at: now } });
            }
            if (game) return r.fulfill({ json: { save: cloud[game] ?? null, now } });
            return r.fulfill({ json: { saves: Object.entries(cloud).map(([g, s]) => ({ game: g, level: s.state?.level ?? null, score: s.state?.score ?? null, open: !!s.state, rev: s.rev, at: s.at })), now } });
        });
    }
    if (storage) await page.addInitScript((s) => { if (!sessionStorage.seeded) { sessionStorage.seeded = 1; for (const k in s) localStorage.setItem(k, s[k]); } }, storage);
    const shot = async (name) => SHOTS && page.screenshot({ path: path.join(SHOTS, `${name}-${size.name}.png`) });
    return { ctx, page, errors, puts, shot };
}
async function play(page, game, file, ready) {
    await page.goto(`${BASE}/play/${game}`, { waitUntil: 'load' });
    let frame;
    for (let i = 0; i < 80 && !(frame = page.frames().find((f) => f.url().includes('/g/' + file))); i++) await page.waitForTimeout(200);
    await frame.waitForFunction(ready);
    return frame;
}
const LAB = () => !!window.LabGame, RIVER = () => !!window.RiverNow && (document.querySelector('.cta') || window.RiverNow.state());
const board = (f) => f.evaluate(() => [document.getElementById('score').textContent, [...document.querySelectorAll('.cell')].map((c) => c.textContent).join(',')]);
/** Waits until this device holds the save with that score: a test reloads faster than a person can. */
const kept = (page, game, score) => page.waitForFunction(([g, n]) => new Promise((done) => {
    const o = indexedDB.open('game9k');
    o.onsuccess = () => { const q = o.result.transaction('meta').objectStore('meta').getAll(); q.onsuccess = () => { o.result.close(); done(q.result.some((r) => r.key.endsWith(':' + g) && r.value.state?.score === n)); }; };
}), [game, score]);
const fits = async (page) => assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth + 1), false);

for (const engine of ENGINES) for (const size of SIZES) {
    const on = (name, fn) => test(`${engine} ${size.name}: ${name}`, async () => { const browser = await launch(engine); try { await fn(browser); } finally { await browser.close(); } });

    on('merge-2048 opens on the very board that was left, by leaving at once; start over asks first', async (browser) => {
        const { page, errors, shot } = await start(browser, size);
        const g = await play(page, 'g9k-2048', 'merge-2048', () => document.querySelector('.go'));
        await g.locator('.go').click();
        for (let i = 0; i < 40; i++) await page.keyboard.press(['ArrowLeft', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'ArrowUp'][i % 5]);
        const left = await board(g);
        assert.notEqual(left[0], '0');
        // Away by a link of the page, within the second the last save may still be waiting.
        await page.evaluate(() => document.querySelector('a[href="/play"], a[href="/games"], a[href="/"]').click());
        await page.waitForURL((u) => !u.pathname.includes('2048')); await kept(page, 'g9k-2048', Number(left[0]));
        const again = await play(page, 'g9k-2048', 'merge-2048', () => document.querySelector('.startOver-go'));
        await again.waitForFunction(() => document.getElementById('score').textContent !== '0');
        assert.deepEqual(await board(again), left);
        assert.equal(await again.locator('.cover:not([hidden])').count(), 0, 'no cover in the way');
        await page.waitForTimeout(400); await shot('2048-resumed');
        await again.locator('.startOver-go').click();
        assert.equal(await again.evaluate(() => document.activeElement.textContent), 'Giữ lại');
        await shot('2048-start-over');
        await again.getByText('Giữ lại').click();
        assert.deepEqual(await board(again), left, 'nothing is lost by asking');
        await again.locator('.startOver-go').click(); await again.locator('[data-yes]').click();
        assert.equal((await board(again))[0], '0');
        await fits(page); assert.deepEqual(errors, []);
    });

    on('river-detective opens in the middle of the same case, then at the pier with every star', async (browser) => {
        const { page, errors, shot } = await start(browser, size, { storage: { g9k_river_detective_v1: JSON.stringify({ stars: { kg: [3, 2, 3], guard: [3], lamp: [] }, plays: 9, day: {} }) } });
        let g = await play(page, 'g9k-river-detective', 'river-detective', RIVER);
        assert.match(await g.locator('.chap').first().textContent(), /8\/36/, 'the stars this browser already had');
        await page.waitForTimeout(300);
        assert.equal(await g.evaluate(() => localStorage.getItem('g9k_river_detective_v1')), null, 'moved, not copied');
        await g.locator('.cta').click();
        const trip = async () => {
            const who = await g.evaluate(() => { const s = RiverNow.state(), m = RiverCore.solve(s.p, s.far, s.side).path[0]; return s.p.who.map((_, i) => i).filter((i) => m >> i & 1); });
            for (const i of who) await g.locator(`#cast button[data-n="${i + 1}"]`).click();
            const n = await g.evaluate(() => RiverNow.state().trips); await g.locator('#hull').click(); await g.waitForFunction((k) => RiverNow.state().trips === k + 1 && !RiverNow.busy(), n);
        };
        await trip(); await trip();
        const where = () => g.evaluate(() => { const s = RiverNow.state(); return [s.far, s.side, s.trips, s.p.cap]; });
        const was = await where();
        await page.waitForTimeout(1_200);
        g = await play(page, 'g9k-river-detective', 'river-detective', RIVER);
        assert.deepEqual(await where(), was);
        await page.waitForTimeout(700); await shot('river-resumed');
        await g.locator('#bHome').click();
        await page.getByTestId('result-card').getByRole('button', { name: 'Đóng' }).first().click(); // a round left early ends without a score, as before
        assert.match(await g.locator('.chap').first().textContent(), /8\/36/);
        await g.locator('.startOver-go').scrollIntoViewIfNeeded(); await page.waitForTimeout(400); await shot('river-home');
        await g.locator('.startOver-go').click(); await page.waitForTimeout(200); await shot('river-start-over');
        await g.locator('[data-yes]').click();
        assert.match(await g.locator('.chap').first().textContent(), /0\/36/);
        await page.waitForTimeout(300);
        g = await play(page, 'g9k-river-detective', 'river-detective', RIVER);
        assert.match(await g.locator('.chap').first().textContent(), /0\/36/, 'and it stays so');
        await fits(page); assert.deepEqual(errors, []);
    });

    on('molecule-lab brings its old progress along, reopens in the same session and starts over from the pause', async (browser) => {
        const s = L.fresh(); playSession(s, 420); s.at = Date.now();
        const { page, errors, shot } = await start(browser, size, { storage: { g9k_molecule_lab_v1: JSON.stringify(s) } });
        const read = (f) => f.evaluate(() => { const q = LabGame.state(); return [q.task, q.stars, q.n.fes, q.book.H2O]; });
        let g = await play(page, 'g9k-molecule-lab', 'molecule-lab', LAB);
        const was = await read(g);
        assert.deepEqual(was.slice(0, 1), [s.task]);
        await page.waitForTimeout(500);
        g = await play(page, 'g9k-molecule-lab', 'molecule-lab', LAB);
        assert.deepEqual(await read(g), was);
        await page.waitForTimeout(500); await shot('lab-resumed');
        await g.locator('#bPause').click(); await g.locator('.startOver-go').scrollIntoViewIfNeeded(); await shot('lab-pause');
        await g.locator('.startOver-go').click(); await page.waitForTimeout(200); await shot('lab-start-over');
        await g.locator('[data-yes]').click();
        assert.deepEqual(await read(g), [0, 0, 0, 0]);
        await page.waitForTimeout(300);
        g = await play(page, 'g9k-molecule-lab', 'molecule-lab', LAB);
        assert.deepEqual(await read(g), [0, 0, 0, 0]);
        assert.deepEqual(errors, []);
    });

    on('a friend’s challenge starts a new board; the unfinished one is still there afterwards', async (browser) => {
        const { page, errors, shot } = await start(browser, size);
        let g = await play(page, 'g9k-2048', 'merge-2048', () => document.querySelector('.go'));
        await g.locator('.go').click();
        for (let i = 0; i < 30; i++) await page.keyboard.press(['ArrowLeft', 'ArrowDown', 'ArrowRight'][i % 3]);
        const left = await board(g); await page.waitForTimeout(1_200);
        g = await play(page, 'g9k-2048?c=abcd1234', 'merge-2048', () => document.querySelector('.go'));
        await page.getByTestId('fresh-round').waitFor();
        await shot('challenge-new-round');
        await g.locator('.go').click(); await page.keyboard.press('ArrowLeft'); await page.keyboard.press('ArrowDown');
        await page.waitForTimeout(1_200);
        g = await play(page, 'g9k-2048', 'merge-2048', () => document.querySelector('.startOver-go'));
        await g.waitForFunction(() => document.getElementById('score').textContent !== '0');
        assert.deepEqual(await board(g), left);
        assert.equal(await page.getByTestId('fresh-round').count(), 0);
        assert.deepEqual(errors, []);
    });

    on('two devices apart: one question before the game, and the answer is what opens', async (browser) => {
        const stars = (n) => ({ version: 1, level: n + 1, progress: n * 13, data: { stars: { kg: Array(n).fill(3), guard: [], lamp: [] }, plays: n, day: {} }, round: null });
        const cloud = {};
        const { page, errors, puts, shot } = await start(browser, size, { cloud });
        let g = await play(page, 'g9k-river-detective', 'river-detective', RIVER);
        assert.equal(await page.getByTestId('save-choice').count(), 0);
        // This device plays on without the network; the other one gets much further.
        await page.route('**/api/player/saves**', (r) => r.abort());
        await g.locator('.cta').click(); await page.waitForTimeout(1_300);
        await page.goto(BASE + '/play', { waitUntil: 'load' });
        await page.unroute('**/api/player/saves**');
        await page.route('**/api/player/saves**', (r) => r.request().method() === 'PUT' ? (puts.push(r.request().postDataJSON()), r.fulfill({ json: { rev: 8, at: new Date().toISOString() } })) : r.fulfill({ json: { save: { state: stars(7), rev: 7, at: new Date(Date.now() - 86_400_000).toISOString() }, now: new Date().toISOString() } }));
        await page.goto(BASE + '/play/g9k-river-detective', { waitUntil: 'load' });
        const ask = page.getByTestId('save-choice');
        await ask.waitFor();
        assert.match(await ask.textContent(), /Tiếp tục ở máy này hay máy kia\?/);
        assert.match(await page.getByTestId('save-there').textContent(), /Máy kiaMàn 8/);
        for (const b of await ask.locator('button').all()) assert.ok((await b.boundingBox()).height >= 44);
        await fits(page); await page.waitForTimeout(300); await shot('two-devices');
        await page.getByTestId('save-there').click();
        g = page.frames().find((f) => f.url().includes('/g/river-detective'));
        await g.waitForFunction(() => document.querySelector('.chap'));
        assert.match(await g.locator('.chap').first().textContent(), /21\/36/);
        assert.equal(await ask.count(), 0);
        assert.deepEqual(errors, []);
    });

    on('/me/notebook lists the unfinished games with a way back', async (browser) => {
        const at = new Date().toISOString();
        const cloud = { 'g9k-molecule-lab': { state: { version: 1, level: 3, score: 12, data: {} }, rev: 1, at }, 'g9k-2048': { state: { version: 1, score: 1840, round: {} }, rev: 1, at }, 'g9k-sudoku': { state: null, rev: 3, at } };
        const { page, errors, shot } = await start(browser, size, { cloud });
        await page.goto(BASE + '/me/notebook', { waitUntil: 'load' });
        const box = page.getByTestId('unfinished-games');
        await box.waitFor();
        assert.deepEqual(await box.locator('li').evaluateAll((l) => l.map((x) => x.dataset.game)), ['g9k-molecule-lab', 'g9k-2048']);
        assert.match(await box.textContent(), /Màn 3 · 12 điểm[\s\S]*1\.840 điểm/);
        assert.match(await box.getByRole('link', { name: 'Chơi tiếp Ghép số 2048' }).getAttribute('href'), /^\/play\/g9k-/);
        await fits(page); await page.waitForTimeout(500); await shot('unfinished');
        assert.deepEqual(errors, []);
    });

    on('studio: the tester checks a save, and gives back what the open game saved', async (browser) => {
        const { page, errors, shot } = await start(browser, size);
        await page.goto(BASE + '/playground/test-game#saved-progress', { waitUntil: 'load' });
        const box = page.locator('#saved-progress');
        await box.locator('textarea').fill('{"version":1,"level":3,"coins":5}'); await box.getByRole('button', { name: 'Kiểm tra bản lưu' }).click();
        assert.match(await page.getByTestId('save-report').textContent(), /✗ coins .*trường lạ/);
        await box.locator('textarea').fill('{"version":1,"level":3,"data":{"coins":5}}'); await box.getByRole('button', { name: 'Kiểm tra bản lưu' }).click();
        assert.match(await page.getByTestId('save-report').textContent(), /✓ Đúng chuẩn/);
        // A tiny game on another address, as a studio's would be.
        const html = `<script>${`parent.postMessage({type:'g9k:load'},'*');addEventListener('message',function(e){if(e.data.type==='g9k:restore'){document.title=JSON.stringify(e.data.state);document.body.textContent=document.title;parent.postMessage({type:'g9k:save',state:{version:1,level:(e.data.state?e.data.state.level:0)+1}},'*')}})`}</script><body></body>`;
        await page.route('https://studio.example.com/**', (r) => r.fulfill({ contentType: 'text/html', body: html }));
        await page.locator('input[type="url"]').fill('https://studio.example.com/game/'); await page.locator('form button[type="submit"]').first().click();
        await page.getByTestId('saves-live').getByText('Game đã lưu 1 lần').waitFor();
        await page.waitForTimeout(900); await box.evaluate((e) => e.scrollIntoView({ block: 'start', behavior: 'instant' })); await page.waitForTimeout(500); await shot('studio-checker');
        await page.getByRole('button', { name: 'Mở lại game để thử vào đúng chỗ cũ' }).click();
        await page.frameLocator('#pg-frame iframe').getByText('{"version":1,"level":1}').waitFor();
        await fits(page); assert.deepEqual(errors, []);
    });
}
