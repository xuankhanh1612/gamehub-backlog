/**
 * Game9K SDK 3: tells the Game9K play page when a round starts and ends, so a
 * game gets personal bests, challenges between friends and a place on
 * "Play with friends"; and when the game is ready to play, so the soft launch
 * measures real load time and crash-free plays without anyone typing them.
 *
 * AUTOMATIC (nothing else to write when the game already carries the Poki or
 * CrazyGames SDK). Put this line FIRST in <head>:
 *
 *   <script src="https://game9k.com/g/g9k.js" data-auto></script>
 *
 *   On Game9K, calls to PokiSDK / CrazyGames.SDK are answered here: their
 *   gameplayStart and gameplayStop become rounds, and no ad is ever shown (a
 *   rewarded ad gives its reward at once). On every other site this line does
 *   nothing, so one build works everywhere.
 *   Optional: G9K.score(1250) whenever the score changes.
 *
 * BY HAND, two calls:
 *
 *   G9K.roundStart();
 *   G9K.roundEnd(1250);   // leave the number out if the game has no score
 *
 * LOADING (optional, recommended):
 *
 *   G9K.loading(40);      // 0–100 while assets load; the page may show it
 *   G9K.ready();          // the first screen a player can use is up
 *
 *   Automatic mode maps PokiSDK.gameLoadingFinished() and CrazyGames
 *   game.loadingStop() to G9K.ready(), so those games need nothing more.
 *
 * STUDY NOTEBOOK (optional, for a game that teaches something):
 *
 *   G9K.learn('vitamin-c'); // the player met this note; saying it again is harmless
 *
 *   The notes' words are in g9k-notes.json beside your index.html, in Vietnamese and
 *   English. Game9K reads that file when it reviews the game and shows its own approved
 *   copy in the player's study notebook (/me/notebook). Only the id travels; an id that
 *   is not in the approved file is ignored. Format and checker: /playground/test-game#study-notes
 *
 * SAVED PROGRESS (optional: levels, or a long round). Fields, limits and checker: /playground/test-game#saved-progress
 *
 *   G9K.load().then(function (save) { ... });   // once, before the first screen; null when there is none
 *   G9K.save({ version: 1, level: 4, score: 1200, progress: 37, data: { stars: [3, 2] }, round: { moves: 'lurd' } });
 *   G9K.clearSave();                            // "Start over", once the player has confirmed
 *
 *   data stays from round to round; round is the unfinished one, left out by load() when the visit must start
 *   a new round (a challenge). At most 32 KB of JSON, nothing about the player, never on every frame.
 *   From your own localStorage key, once: G9K.load({ oldKey: 'my-key', convert: function (text) { return save; } }).
 *
 * ERRORS: once this file is on the page, an uncaught error or a rejected
 * promise is reported as { type: 'g9k:error', kind } where kind is only the
 * error's class name (TypeError, ScriptError...). No message, no stack, no
 * address, nothing about the player. At most 5 reports per page.
 *
 * Common mistakes are repaired or ignored, with the reason in the browser
 * console: two starts in a row, an end called on every frame, a score that is
 * text or has decimals. Nothing about the player is read or sent.
 */
(function () {
    'use strict';
    var script = document.currentScript;
    if (window.G9K && window.G9K.version) return; // loaded twice

    var MERGE_MS = 10000; // automatic mode: a stretch shorter than this belongs to the next one
    var MAX_ERRORS = 5;
    var framed = window.parent !== window;
    var playing = false;
    var lastScore; // set by G9K.score(), used when a round ends by itself
    var sceneOf = null; // set by G9K.scene(): the last round as data for a moment
    var isReady = false;
    var lastPct = -1;
    var errorsSent = 0;
    var kindsSent = {};

    // Saved progress: '' until load() has answered, then 'page' (Game9K keeps it) or 'own' (this browser does).
    var SAVE_MAX = 32768, SAVE_GAP = 1000, SAVE_WAIT = 2500;
    var SAVE_FIELDS = ['version', 'level', 'score', 'progress', 'done', 'data', 'round'];
    var keeper = '', loading = null, waitingText = null, sentAt = 0, saveTimer = null, movingKey = null;

    function warn(text) {
        if (window.console) console.warn('[G9K] ' + text);
    }
    function post(message) {
        // Opened on its own (no Game9K page around it): nothing to tell.
        if (framed) window.parent.postMessage(message, '*');
    }
    /** A whole number, or undefined. */
    function whole(score) {
        if (score === undefined || score === null) return undefined;
        var n = typeof score === 'string' && score.trim() !== '' ? Number(score) : score;
        if (typeof n !== 'number' || !isFinite(n) || Math.abs(n) > 1e12) {
            warn('The score ' + String(score) + ' is not a number, so the round is sent without one.');
            return undefined;
        }
        if (n !== score || Math.round(n) !== n) warn('The score should be a whole number; ' + String(score) + ' is sent as ' + Math.round(n) + '.');
        return Math.round(n);
    }

    /** The class name of an error, and nothing else: "TypeError", never its message. */
    function kindOf(value, fallback) {
        var name = value && typeof value === 'object' ? value.name : undefined;
        if (typeof name !== 'string' && value && typeof value === 'object' && value.constructor) name = value.constructor.name;
        return typeof name === 'string' && /^[A-Za-z][A-Za-z0-9_]{0,39}$/.test(name) && name !== 'Object' ? name : fallback;
    }
    function reportError(kind) {
        if (errorsSent >= MAX_ERRORS || kindsSent[kind]) return;
        errorsSent++;
        kindsSent[kind] = true;
        post({ type: 'g9k:error', kind: kind });
    }

    // ─── Saved progress ──────────────────────────────────────────────────────
    function refuse(text) {
        if (window.console) (console.error || console.warn).call(console, '[G9K] save() refused: ' + text);
        return null;
    }
    /** The save as text, or null with the reason in the console. The same rules as src/lib/save/standard.ts. */
    function saveText(state) {
        if (!state || typeof state !== 'object' || Array.isArray(state)) return refuse('it needs an object such as { version: 1, level: 3, data: {} }.');
        for (var k in state) if (SAVE_FIELDS.indexOf(k) === -1) return refuse('"' + k + '" is not a field of a save. Put your own values inside data or round.');
        if (typeof state.version !== 'number' || state.version % 1 || state.version < 1 || state.version > 9999) return refuse('version must be a whole number from 1 to 9999.');
        for (var i = 1; i < 4; i++) {
            var n = state[SAVE_FIELDS[i]];
            if (n !== undefined && n !== null && (typeof n !== 'number' || n % 1 || n < 0 || n > 1e12)) return refuse(SAVE_FIELDS[i] + ' must be a whole number, 0 or more.');
        }
        var text, bytes;
        try { text = JSON.stringify(state); bytes = unescape(encodeURIComponent(text)).length; } catch (e) { return refuse('it is not plain JSON.'); }
        if (bytes > SAVE_MAX) return refuse(bytes + ' bytes, and the limit is ' + SAVE_MAX + '. Keep only what is needed to play on.');
        if (/[^\s"@]+@[^\s"@]+\.[a-z]{2,}/i.test(text)) return refuse('it seems to hold an e-mail address. Nothing about the player may be saved.');
        return text;
    }
    function ownKey() { return 'g9k_save:' + location.pathname; }
    function stored(key) { try { return window.localStorage.getItem(key); } catch (e) { return null; } }
    function store(key, text) { try { if (text === null) window.localStorage.removeItem(key); else window.localStorage.setItem(key, text); return true; } catch (e) { return false; } }
    /** What this browser kept while the game was opened without Game9K around it: { state, at } or null. */
    function ownSave() { try { var o = JSON.parse(stored(ownKey())); return o && o.state ? o : null; } catch (e) { return null; } }
    function sendSave(moved) {
        clearTimeout(saveTimer);
        saveTimer = null;
        if (waitingText === null || !keeper) return;
        var text = waitingText;
        waitingText = null;
        sentAt = Date.now();
        if (keeper === 'page') post({ type: 'g9k:save', state: JSON.parse(text), moved: moved === true });
        else if (store(ownKey(), '{"at":' + sentAt + ',"state":' + text + '}') && moved === true) store(movingKey, null);
    }

    var G9K = {
        version: 3,
        /** 0–100 while the game loads. Ignored after ready() or when it does not move forward. */
        loading: function (pct) {
            var n = typeof pct === 'number' && isFinite(pct) ? Math.max(0, Math.min(100, Math.round(pct))) : NaN;
            if (isReady || n !== n || n <= lastPct) return;
            lastPct = n;
            post({ type: 'g9k:loading', pct: n });
        },
        /** The game can be played now. Only the first call counts. */
        ready: function () {
            if (isReady) return;
            isReady = true;
            post({ type: 'g9k:ready' });
        },
        roundStart: function () {
            if (playing) return warn('roundStart() was called again before roundEnd(); the first start counts.');
            playing = true;
            lastScore = undefined;
            post({ type: 'g9k:round_start' });
        },
        roundEnd: function (score) {
            if (!playing) return warn('roundEnd() without roundStart(), or called twice; ignored.');
            playing = false;
            var n = whole(score === undefined ? lastScore : score);
            post(n === undefined ? { type: 'g9k:round_end' } : { type: 'g9k:round_end', score: n });
        },
        /** The player met a note of g9k-notes.json. Only its id travels, never text. */
        learn: function (id) {
            if (typeof id !== 'string' || !/^[a-z0-9][a-z0-9-]{0,39}$/.test(id)) return warn('learn() needs the id of a note, such as "vitamin-c".');
            post({ type: 'g9k:learn', id: id });
        },
        /** The player's last save, or null. Asks once; later calls get the same answer. */
        load: function (options) {
            if (loading) return loading;
            loading = new Promise(function (done) {
                var own = ownSave(), timer = null;
                function finish(state, known, fresh) {
                    if (window.removeEventListener) window.removeEventListener('message', onAnswer);
                    clearTimeout(timer);
                    // Never kept anywhere yet: bring the game's own old localStorage along, once.
                    var old = !state && !known && options && options.oldKey ? stored(options.oldKey) : null;
                    if (old !== null) {
                        var next = null;
                        try { next = options.convert(old); } catch (e) { /* unreadable: start new */ }
                        waitingText = next ? saveText(next) : null;
                        if (waitingText !== null) {
                            state = JSON.parse(waitingText);
                            movingKey = options.oldKey; // removed only when the save is known to be kept
                            sendSave(true);
                        }
                    }
                    if (state && fresh) delete state.round;
                    done(state || null);
                }
                function onAnswer(e) {
                    var m = e && e.data;
                    if (!m || e.source !== window.parent || m.type !== 'g9k:restore') return;
                    if (m.wait) return clearTimeout(timer); // the page is reading, or asking the player
                    keeper = m.off ? 'own' : 'page';
                    if (m.off) return finish(own && own.state, !!own, m.fresh);
                    if (own) store(ownKey(), null); // the page has it now
                    finish(m.state, m.known, m.fresh);
                }
                function alone() { keeper = 'own'; finish(own && own.state, !!own); }
                if (!framed) return alone();
                window.addEventListener('message', onAnswer);
                timer = setTimeout(alone, SAVE_WAIT); // a page that keeps no saves
                post({ type: 'g9k:load', own: own });
            });
            return loading;
        },
        /** Keeps where the player is. True when the save is well formed; what is wrong is in the console. */
        save: function (state) {
            if (!keeper) { warn('save() before load() has answered; ignored.'); return false; }
            var text = saveText(state);
            if (text === null) return false;
            waitingText = text;
            var left = sentAt + SAVE_GAP - Date.now();
            if (left <= 0) sendSave();
            else if (saveTimer === null) saveTimer = setTimeout(sendSave, left);
            return true;
        },
        /** Start over: forgets the save, the unfinished round included. */
        clearSave: function () {
            if (!keeper) return warn('clearSave() before load() has answered; ignored.');
            clearTimeout(saveTimer);
            saveTimer = waitingText = null;
            if (keeper === 'page') post({ type: 'g9k:clear' }); else store(ownKey(), null);
        },
        /** For Game9K's page on the same origin: a save still waiting for its second, when the page is being left. */
        unsaved: function () {
            var text = keeper === 'page' ? waitingText : null;
            if (text === null) return null;
            waitingText = null;
            return JSON.parse(text);
        },
        /** The score so far; used by a round that ends without its own number. */
        score: function (score) {
            lastScore = score;
        },
        /**
         * Khoảnh khắc Game9K (doc 48): a game that can describe its last round as plain data
         * (never a picture) registers how here, e.g. G9K.scene(function () { return { g: grid }; }).
         * Game9K's play page reads it with G9K.moment() on the same origin, only when the player
         * opens "Gửi khoảnh khắc", and checks its shape on the server.
         */
        scene: function (fn) {
            sceneOf = typeof fn === 'function' ? fn : null;
        },
        moment: function () {
            try { return sceneOf ? sceneOf() : null; } catch (e) { return null; }
        },
    };
    window.G9K = G9K;

    if (typeof window.addEventListener === 'function') {
        window.addEventListener('message', function (e) {
            var m = e && e.data;
            if (!m || e.source !== window.parent || m.type !== 'g9k:saved') return;
            if (!m.ok) return refuse('Game9K answered "' + m.error + '".');
            if (movingKey) store(movingKey, null);
            movingKey = null;
        });
        window.addEventListener('pagehide', function () { sendSave(); });
        if (window.document && document.addEventListener) document.addEventListener('visibilitychange', function () { if (document.hidden) sendSave(); });
    }

    // ─── Errors ──────────────────────────────────────────────────────────────
    // Capture phase: a <script> that fails to load fires on the element, not on window.
    if (typeof window.addEventListener === 'function') window.addEventListener('error', function (e) {
        var target = e && e.target;
        if (target && target !== window && target.tagName) {
            if (String(target.tagName).toUpperCase() === 'SCRIPT') reportError('ScriptLoadError');
            return; // a missing picture or sound does not stop the game
        }
        // Another origin's script hides its error behind "Script error.": only the kind is kept anyway.
        reportError(kindOf(e && e.error, 'ScriptError'));
    }, true);
    if (typeof window.addEventListener === 'function') window.addEventListener('unhandledrejection', function (e) {
        reportError(kindOf(e && e.reason, 'UnhandledRejection'));
    });

    // ─── Automatic mode ──────────────────────────────────────────────────────
    function origin(url) {
        try { return new URL(url).origin; } catch (e) { return ''; }
    }
    /** Game9K's own addresses: a game may load this file from any of them and be played on another. */
    var GAME9K = ['https://game9k.com', 'https://www.game9k.com', 'https://game9khub.vercel.app'];
    /** Inside a Game9K page, and not merely inside some page. */
    function onGame9K() {
        if (!framed || !script) return false;
        var host = location.ancestorOrigins && location.ancestorOrigins.length ? location.ancestorOrigins[0] : origin(document.referrer);
        return host !== '' && (host === origin(script.src) || GAME9K.indexOf(host) !== -1);
    }
    if (!script || !script.hasAttribute('data-auto') || !onGame9K()) return;

    var startedAt = 0;
    var active = false;
    // Portal SDKs also stop and start around a pause. A stop within the first
    // seconds is taken for one, so a quick pause does not make a round.
    function start() {
        if (active) return;
        active = true;
        if (!playing) {
            startedAt = Date.now();
            G9K.roundStart();
        }
    }
    function stop() {
        if (!active) return;
        active = false;
        if (playing && Date.now() - startedAt >= MERGE_MS) G9K.roundEnd();
    }
    /** Anything the game may ask for that Game9K does not have: do nothing, break nothing. */
    function quiet(known) {
        return typeof Proxy === 'undefined' ? known : new Proxy(known, {
            get: function (target, key) {
                if (key in target) return target[key];
                // Never look like a promise by accident.
                if (typeof key !== 'string' || key === 'then' || key === 'toJSON') return undefined;
                return function () { return Promise.resolve(); };
            },
        });
    }
    /** Keeps our answer when the portal's own script loads after this one. */
    function claim(name, value) {
        try {
            Object.defineProperty(window, name, { get: function () { return value; }, set: function () {}, configurable: false });
        } catch (e) { warn('Put g9k.js before the ' + name + ' script.'); }
    }
    function call(fn) {
        if (typeof fn === 'function') { try { fn(); } catch (e) { /* the game's own callback */ } }
    }

    claim('PokiSDK', quiet({
        init: function () { return Promise.resolve(); },
        gameLoadingStart: function () { G9K.loading(0); },
        gameLoadingProgress: function (p) { if (p && typeof p.percentageDone === 'number') G9K.loading(p.percentageDone); },
        gameLoadingFinished: function () { G9K.ready(); },
        gameplayStart: start,
        gameplayStop: stop,
        commercialBreak: function () { return Promise.resolve(); },
        rewardedBreak: function () { return Promise.resolve(true); },
        getURLParam: function () { return ''; },
        getLanguage: function () { return (navigator.language || 'en').slice(0, 2); },
    }));
    claim('CrazyGames', { SDK: quiet({
        environment: 'disabled',
        init: function () { return Promise.resolve(); },
        game: quiet({
            gameplayStart: start,
            gameplayStop: stop,
            loadingStart: function () { G9K.loading(0); },
            loadingStop: function () { G9K.ready(); },
            sdkGameLoadingStart: function () { G9K.loading(0); },
            sdkGameLoadingStop: function () { G9K.ready(); },
            happytime: function () {},
        }),
        ad: quiet({
            hasAdblock: function () { return Promise.resolve(false); },
            requestAd: function (type, callbacks) {
                var c = callbacks || {};
                call(c.adStarted);
                call(c.adFinished);
                return Promise.resolve();
            },
        }),
        get data() { try { return window.localStorage; } catch (e) { return undefined; } },
    }) });
})();
