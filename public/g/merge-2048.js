(function () {
    'use strict';
    var $ = function (id) { return document.getElementById(id); };
    var COLORS = { 2: '#ede9fe', 4: '#ddd6fe', 8: '#fde68a', 16: '#fcd34d', 32: '#fbbf24', 64: '#fb923c', 128: '#f472b6', 256: '#34d399', 512: '#22d3ee', 1024: '#60a5fa', 2048: '#facc15' };
    var grid, score;
    // Saved round (docs/nghiep-vu/107): the seed and the moves, never the board or the score. Both are worked out
    // again by playing the moves, so a changed save cannot hold a score nobody played.
    var SAVE = 1, MOVES = { l: 'left', r: 'right', u: 'up', d: 'down' }, MOST = 30000, seed = 0, drawn = 0, moves = '';
    /** The same seed gives the same tiles in the same order. */
    function chance() {
        drawn++;
        var t = seed + Math.imul(drawn, 0x6D2B79F5) | 0;
        t = Math.imul(t ^ t >>> 15, 1 | t);
        t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t;
        return ((t ^ t >>> 14) >>> 0) / 4294967296;
    }
    function deal(from) { seed = from; drawn = 0; moves = ''; grid = new Array(16).fill(0); score = 0; return [add(), add()]; }
    function keep() { if (moves.length && moves.length <= MOST) G9K.save({ version: SAVE, score: score, progress: score, round: { seed: seed, moves: moves } }); }
    /** Plays a saved round again; false when it is not one this game could have saved. */
    function replay(r) {
        if (!r || typeof r.seed !== 'number' || r.seed % 1 || typeof r.moves !== 'string' || r.moves.length > MOST || !/^[lrud]+$/.test(r.moves)) return false;
        deal(r.seed | 0);
        for (var i = 0; i < r.moves.length; i++) {
            var m = slide(MOVES[r.moves[i]]);
            if (!m.next) return false;
            grid = m.next; score += m.gain; add();
        }
        moves = r.moves;
        return true;
    }
    $('l1').textContent = T('Ô lớn nhất', 'Best tile');
    $('l2').textContent = T('Điểm', 'Score');
    $('stop').textContent = T('Kết thúc lượt', 'End round');

    function add() {
        var free = [];
        grid.forEach(function (v, i) { if (!v) free.push(i); });
        var at = free[Math.floor(chance() * free.length)];
        grid[at] = chance() < 0.9 ? 2 : 4;
        return at;
    }
    function draw(fresh) {
        $('board').innerHTML = '';
        grid.forEach(function (v, i) {
            var c = document.createElement('div');
            c.className = 'cell' + (fresh.indexOf(i) >= 0 ? ' new' : '');
            if (v) { c.textContent = v; c.style.background = COLORS[v] || '#facc15'; if (v > 999) c.style.fontSize = 'clamp(15px, 5vw, 26px)'; }
            $('board').appendChild(c);
        });
        $('score').textContent = num(score);
        $('top').textContent = Math.max.apply(null, grid);
    }
    /** The four cells of line n, in the order tiles slide. */
    function line(dir, n) {
        return [0, 1, 2, 3].map(function (k) {
            return dir === 'left' ? n * 4 + k : dir === 'right' ? n * 4 + 3 - k : dir === 'up' ? k * 4 + n : (3 - k) * 4 + n;
        });
    }
    /** { next, gain } of a move; next is null when nothing moves. */
    function slide(dir) {
        var next = grid.slice(), gain = 0, moved = false;
        for (var n = 0; n < 4; n++) {
            var cells = line(dir, n), tiles = cells.map(function (i) { return grid[i]; }).filter(Boolean), out = [];
            for (var k = 0; k < tiles.length; k++) {
                if (tiles[k] === tiles[k + 1]) { out.push(tiles[k] * 2); gain += tiles[k] * 2; k++; } else out.push(tiles[k]);
            }
            cells.forEach(function (i, p) { next[i] = out[p] || 0; if (next[i] !== grid[i]) moved = true; });
        }
        return { next: moved ? next : null, gain: gain };
    }
    function stuck() { return !['left', 'right', 'up', 'down'].some(function (d) { return slide(d).next; }); }
    /** The round is over: nothing is left to come back to. */
    function finish() { G9K.save({ version: SAVE }); round.end(score); show(); }
    function move(dir) {
        if (!round || !round.playing()) return;
        var m = slide(dir);
        if (!m.next) return;
        grid = m.next; score += m.gain;
        moves += dir[0];
        draw([add()]);
        keep();
        if (stuck()) setTimeout(finish, 500);
    }
    addEventListener('keydown', function (e) {
        var dir = { ArrowLeft: 'left', ArrowRight: 'right', ArrowUp: 'up', ArrowDown: 'down' }[e.key];
        if (dir && round && round.playing()) { e.preventDefault(); move(dir); }
    });
    var from = null;
    $('board').addEventListener('pointerdown', function (e) { from = [e.clientX, e.clientY]; this.setPointerCapture(e.pointerId); });
    $('board').addEventListener('pointerup', function (e) {
        if (!from) return;
        var dx = e.clientX - from[0], dy = e.clientY - from[1];
        from = null;
        if (Math.max(Math.abs(dx), Math.abs(dy)) < 24) return;
        move(Math.abs(dx) > Math.abs(dy) ? (dx > 0 ? 'right' : 'left') : (dy > 0 ? 'down' : 'up'));
    });
    $('stop').onclick = finish;
    grid = new Array(16).fill(0); score = 0; draw([]);
    // Khoảnh khắc Game9K: the board as numbers, drawn again on the card (no picture).
    if (window.G9K && G9K.scene) G9K.scene(function () { return grid.some(Boolean) ? { g: grid.slice() } : null; });
    var round = null, again = StartOver({
        text: T('Bỏ bàn đang chơi và bắt đầu bàn mới?', 'Leave this board and start a new one?'), cls: 'link',
        go: function () { G9K.clearSave(); draw(deal(Math.floor(Math.random() * 4294967296) | 0)); show(); $('board').focus({ preventScroll: true }); },
    });
    $('stop').parentNode.appendChild(again);
    /** The row under the board belongs to a round being played. */
    function show() { $('stop').parentNode.style.visibility = round.playing() ? '' : 'hidden'; }

    G9K.load().then(function (saved) {
        round = Round({
            title: T('Ghép số 2048', '2048 Merge'),
            help: T('Vuốt hoặc dùng phím mũi tên để dồn ô. Hai ô giống nhau ghép thành một. Hết nước đi là hết lượt.', 'Swipe or use the arrow keys. Equal tiles merge. The round ends when no move is left.'),
            chip: { hint: T('Mẹo: giữ ô lớn nhất ở một góc cho dễ ghép.', 'Tip: keep your biggest tile in one corner.') },
            start: function () { draw(deal(Math.floor(Math.random() * 4294967296) | 0)); $('board').focus({ preventScroll: true }); setTimeout(show); },
        });
        if (saved && saved.version === SAVE && replay(saved.round)) {
            draw([]);
            round.resume(); // straight back to the board, no cover
            if (stuck()) finish();
        } else { grid = new Array(16).fill(0); score = 0; draw([]); }
        show();
    });
})();
