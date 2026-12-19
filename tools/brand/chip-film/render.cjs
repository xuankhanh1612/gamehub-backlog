/**
 * Quay phim Chip từng khung (30 khung/giây) bằng Playwright, ghép bằng ffmpeg, kèm âm thanh tự
 * tổng hợp (audio.py) và phụ đề .srt. Không cần mạng.
 *
 *   node tools/brand/chip-film/render.cjs <phim> [tuỳ chọn]
 *     phim:        intro | 30s | 90s | intro3s | 60s (bản rút)
 *     --aspect     169,916,11      khung hình (mặc định 169,916)
 *     --lang       vi | en | none  phụ đề in lên hình (mặc định vi)
 *     --stills     T1,T2,...       chỉ chụp ảnh tĩnh ở các giây đó (PNG) vào .cache/stills
 *     --workers    4               số trang trình duyệt chạy song song
 *     --crf        26              chất lượng H.264 (cao hơn = nhẹ hơn)
 *     --no-audio                   bỏ tiếng
 *   Ra: docs/video/chip-phim-intro/<phim>-<khung>-<lang>.mp4, phu-de/<phim>.vi.srt, .en.srt
 */
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');
const { chromium } = require('playwright');
const core = require('./core.cjs');

const ROOT = path.join(__dirname, '..', '..', '..');
const OUT = path.join(ROOT, 'docs/video/chip-phim-intro');
const CACHE = path.join(__dirname, '.cache');
const FFMPEG = process.env.FFMPEG || '/usr/bin/ffmpeg';
const FPS = 30;
const FILMS = { intro: './film-intro.cjs', '30s': './film-30s.cjs', '90s': './film-90s.cjs', intro3s: ['./film-cuts.cjs', 'intro3'], '60s': ['./film-cuts.cjs', 'film60'] };

const args = process.argv.slice(2);
const opt = (k, d) => { const i = args.indexOf('--' + k); return i >= 0 ? args[i + 1] : d; };
const flag = (k) => args.includes('--' + k);

async function renderFrames(browser, film, aspect, lang, dir, workers) {
    const [W, H] = core.SIZES[aspect];
    const total = Math.round(core.duration(film) * FPS);
    fs.mkdirSync(dir, { recursive: true });
    const t0 = Date.now();
    let done = 0;
    await Promise.all(Array.from({ length: workers }, async (_, k) => {
        const page = await browser.newPage({ viewport: { width: W, height: H }, deviceScaleFactor: 1 });
        await page.setContent('<html><body style="margin:0;overflow:hidden;background:#fff"><div id="f"></div></body></html>');
        for (let i = k; i < total; i += workers) {
            const file = path.join(dir, `f${String(i).padStart(5, '0')}.jpg`);
            const svg = core.frame(film, i / FPS, { aspect, lang, subs: lang !== 'none' });
            await page.evaluate((s) => { document.getElementById('f').innerHTML = s; }, svg);
            await page.screenshot({ path: file, type: 'jpeg', quality: 92, clip: { x: 0, y: 0, width: W, height: H } });
            if (++done % 150 === 0) process.stdout.write(`  ${done}/${total} khung, ${((Date.now() - t0) / done).toFixed(0)} ms/khung\n`);
        }
        await page.close();
    }));
    return total;
}

function audio(film, name) {
    const cueFile = path.join(CACHE, `${name}.cues.json`);
    const wav = path.join(CACHE, `${name}.wav`);
    fs.writeFileSync(cueFile, JSON.stringify(core.cues(film), null, 1));
    execFileSync('python3', [path.join(__dirname, 'audio.py'), cueFile, wav], { stdio: 'inherit' });
    return wav;
}

(async () => {
    const id = args[0];
    if (!FILMS[id]) { console.error('Phim: ' + Object.keys(FILMS).join(' | ')); process.exit(1); }
    const film = Array.isArray(FILMS[id]) ? require(FILMS[id][0])[FILMS[id][1]] : require(FILMS[id]);
    fs.mkdirSync(CACHE, { recursive: true });
    fs.mkdirSync(path.join(OUT, 'phu-de'), { recursive: true });
    const browser = await chromium.launch();
    const stills = opt('stills');
    if (stills) {
        const dir = path.join(CACHE, 'stills');
        fs.mkdirSync(dir, { recursive: true });
        for (const aspect of opt('aspect', '169').split(',')) {
            const [W, H] = core.SIZES[aspect];
            const page = await browser.newPage({ viewport: { width: W, height: H } });
            for (const T of stills.split(',').map(Number)) {
                await page.setContent(`<html><body style="margin:0">${core.frame(film, T, { aspect, lang: opt('lang', 'vi'), subs: opt('lang', 'vi') !== 'none' })}</body></html>`);
                const f = path.join(dir, `${id}-${aspect}-${String(T).replace('.', '_')}.png`);
                await page.screenshot({ path: f });
                console.log(f);
            }
            await page.close();
        }
        await browser.close();
        return;
    }
    for (const lang of ['vi', 'en']) fs.writeFileSync(path.join(OUT, 'phu-de', `${id}.${lang}.srt`), core.srt(film, lang));
    const lang = opt('lang', 'vi');
    const wav = flag('no-audio') ? null : audio(film, id);
    for (const aspect of opt('aspect', '169,916').split(',')) {
        const name = `${id}-${aspect}-${lang}`;
        const dir = path.join(CACHE, name);
        fs.rmSync(dir, { recursive: true, force: true });
        console.log(`Dựng ${name}…`);
        await renderFrames(browser, film, aspect, lang, dir, +opt('workers', 4));
        const out = path.join(OUT, `chip-${id}-${{ '169': '16x9', '916': '9x16', '11': '1x1' }[aspect]}${lang === 'vi' ? '' : lang === 'none' ? '-sach' : '-' + lang}.mp4`);
        const a = wav ? ['-i', wav, '-c:a', 'aac', '-b:a', '128k', '-shortest'] : ['-an'];
        execFileSync(FFMPEG, ['-y', '-loglevel', 'error', '-framerate', String(FPS), '-i', path.join(dir, 'f%05d.jpg'), ...a, '-c:v', 'libx264', '-preset', 'slow', '-crf', opt('crf', '26'), '-pix_fmt', 'yuv420p', '-r', String(FPS), '-movflags', '+faststart', out]);
        console.log(`  → ${path.relative(ROOT, out)} ${(fs.statSync(out).size / 1e6).toFixed(2)} MB`);
        if (!flag('keep')) fs.rmSync(dir, { recursive: true, force: true });
    }
    await browser.close();
})().catch((e) => { console.error(e); process.exit(1); });
