// Feature 32 - "Letzte Fahrten": Fahrtenspeicher und Beobachtung im Rollladen-Skript
// (iobroker-scripts/rollladen/Rollladen_Wochenplan.js).
//
//   node tools/tests/rollladen-fahrten.mjs     (npm run test:rollladen-fahrten)
//
// Ohne Pi und ohne Netz, Aufbau wie rollladen-skript-abbruch.mjs: Skripttext in node:vm mit nachgebauten
// ioBroker-Funktionen. Anders als dort liefert `fire` auch ack:true-Ereignisse samt oldState und from, und
// die Beobachtungs-Konstanten (Takt, Ruhe, Maximum, App-Reaktion, Anlaufsperre) werden per Regex verkleinert.
//
// Faelle: P1 Persistenz, P2 Uebergang aus Status.letzte30, P3 neuer Lauf mit id und quelle, K1 fahrtenKappen,
// A1 App-Befehl mit Bewegung, A2 App ohne Bewegung (Fehler / bereits am Ziel), A3 fremder Absender,
// W1/W1b Fahrt von aussen, W2 Rauschen, W3 Ereignis ohne oldState, S1 Live-Szenenlauf ohne Aussen-Eintrag,
// T1 Trockenlauf schreibt nie auf tahoma.1.*.
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const here = dirname(fileURLToPath(import.meta.url));
const SCRIPT = readFileSync(
    process.env.ROLLLADEN_SKRIPT ?? join(here, '../../iobroker-scripts/rollladen/Rollladen_Wochenplan.js'),
    'utf8',
);

const results = [];
const check = (name, ok, detail = '') => {
    results.push({ name, ok });
    console.log(`${ok ? '  ok  ' : '  FAIL'} ${name}${detail && !ok ? ` - ${detail}` : ''}`);
};

const ROOT = '0_userdata.0.Rollladen_Dev';
const BEFEHL = `${ROOT}.Befehl`;
const STATUS = `${ROOT}.Status`;
const FAHRTEN = `${ROOT}.Fahrten`;
const WOHNZ = 'tahoma.1.devices.Wohnz_gross.states.core:ClosureState';
const WOHNZ_MOVING = 'tahoma.1.devices.Wohnz_gross.states.core:MovingState';
const WOHNZ_UP = 'tahoma.1.devices.Wohnz_gross.commands.up';
const WOHNZ_DOWN = 'tahoma.1.devices.Wohnz_gross.commands.down';
const RAFF = 'tahoma.1.devices.Raffstore_(Garten).states.core:ClosureState';
const RAFF_MOVING = 'tahoma.1.devices.Raffstore_(Garten).states.core:MovingState';
const RAFF_SLAT = 'tahoma.1.devices.Raffstore_(Garten).states.core:SlateOrientationState';
const KLEIN = 'tahoma.1.devices.Wohnz_klein.states.core:ClosureState';
const KLEIN_MOVING = 'tahoma.1.devices.Wohnz_klein.states.core:MovingState';
const KLEIN_STOP = 'tahoma.1.devices.Wohnz_klein.commands.stop';
const ANKLEIDE = 'tahoma.1.devices.Ankleide.states.core:ClosureState';
const APP = 'system.adapter.web.0';

const SCENES = [
    {
        id: 's-test',
        name: 'Test',
        icon: 'sun',
        targets: [
            { key: 'Wohnz_gross', closed: 100 },
            { key: 'Raffstore_(Garten)', closed: 100, slat: 90 },
        ],
    },
    { id: 's-eins', name: 'Eins', icon: 'sun', targets: [{ key: 'Wohnz_gross', closed: 100 }] },
];

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function until(cond, ms = 6000, what = '') {
    const end = Date.now() + ms;
    while (Date.now() < end) {
        if (cond()) return true;
        await sleep(10);
    }
    throw new Error(`timeout waiting for ${what || cond}`);
}

function patched({ trockenlauf, reaktionMs = 400, pauseMs = 150, fahrzeitMs = 300, stillstandMs = 400 }) {
    let s = SCRIPT;
    const sub = (re, to, min = 1) => {
        const n = (s.match(re) || []).length;
        if (n < min) throw new Error(`script drift: ${re} not found`);
        s = s.replace(re, to);
    };
    sub(/const TROCKENLAUF = (true|false);/, `const TROCKENLAUF = ${trockenlauf};`);
    sub(/const REAKTION_MS = \d+;/, `const REAKTION_MS = ${reaktionMs};`);
    sub(/const PAUSE_MS = \d+;/, `const PAUSE_MS = ${pauseMs};`);
    sub(/const TROCKENLAUF_FAHRZEIT_MS = \d+;/, `const TROCKENLAUF_FAHRZEIT_MS = ${fahrzeitMs};`);
    sub(/const STILLSTAND_MS = \d+;/, `const STILLSTAND_MS = ${stillstandMs};`);
    sub(/setTimeout\(r, 1000\)/g, 'setTimeout(r, 40)', 2);
    sub(/const BEOBACHTUNG_TAKT_MS = \d+;/, 'const BEOBACHTUNG_TAKT_MS = 20;');
    sub(/const BEOBACHTUNG_RUHE_MS = \d+;/, 'const BEOBACHTUNG_RUHE_MS = 300;');
    sub(/const BEOBACHTUNG_MAX_MS = \d+;/, 'const BEOBACHTUNG_MAX_MS = 3000;');
    sub(/const APP_REAKTION_MS = \d+;/, 'const APP_REAKTION_MS = 500;');
    sub(/const ANLAUF_SPERRE_MS = \d+;/, 'const ANLAUF_SPERRE_MS = 0;');
    sub(/const SKRIPT_MAX_MS = \d+;/, 'const SKRIPT_MAX_MS = 20000;');
    sub(/const BEOBACHTUNG_RUHE_OHNE_MOVING_MS = \d+;/, 'const BEOBACHTUNG_RUHE_OHNE_MOVING_MS = 800;');
    return s;
}

async function start(opts = {}) {
    const o = { trockenlauf: false, fahrMs: 300, fahrten: null, statusLetzte30: null, raffPos: 0, zustandFehlt: false, ...opts };
    const states = new Map();
    const writes = [];
    const logs = [];
    const misses = [];
    const handlers = [];
    const t0 = Date.now();

    /** schreibt einen State und liefert {st, prev}; Ereignisse werden wie in ioBroker an passende Abos verteilt */
    const put = (id, val, ack = true, from = 'system.adapter.tahoma.1') => {
        const now = Date.now();
        const prev = states.get(id);
        const st = { val, ack, ts: now, lc: prev && prev.val === val ? prev.lc : now, from };
        states.set(id, st);
        return { st, prev };
    };
    const emit = (id, st, prev, mitOld = true) => {
        for (const h of handlers) {
            const ids = Array.isArray(h.pattern.id) ? h.pattern.id : [h.pattern.id];
            if (!ids.includes(id)) continue;
            if (h.pattern.ack !== undefined && h.pattern.ack !== st.ack) continue;
            if (h.pattern.change === 'ne' && prev && prev.val === st.val) continue;
            h.fn({ id, state: st, oldState: mitOld ? prev : undefined });
        }
    };
    const setzen = (id, val, ack, from, mitOld = true) => {
        const { st, prev } = put(id, val, ack, from);
        emit(id, st, prev, mitOld);
    };
    const rec = (kind, id, val, ack) => writes.push({ kind, id, val, ack, t: Date.now() - t0 });

    const sim = (dp, val) => {
        if (!dp.startsWith('tahoma.1.')) return;
        const real = dp.replace(/TargetClosureState:slow$/, 'ClosureState');
        setTimeout(() => setzen(real, val, true, 'system.adapter.tahoma.1'), 30);
        if (/ClosureState$/.test(real)) {
            const moving = real.replace(/ClosureState$/, 'MovingState');
            setTimeout(() => setzen(moving, true, true, 'system.adapter.tahoma.1'), 30);
            setTimeout(() => setzen(moving, false, true, 'system.adapter.tahoma.1'), 30 + o.fahrMs);
        }
    };

    put('tahoma.1.info.connection', true, true);
    for (const [pos, moving] of [
        [WOHNZ, WOHNZ_MOVING],
        [RAFF, RAFF_MOVING],
    ]) {
        put(pos, 0, true);
        put(moving, false, true);
    }
    put(RAFF_SLAT, 0, true);
    put(RAFF, o.raffPos, true);
    put(KLEIN, 0, true);
    put(KLEIN_MOVING, false, true);
    put(ANKLEIDE, 100, true);
    put(`${ROOT}.Szenen`, JSON.stringify(SCENES), true);
    put(`${ROOT}.Wochenplan`, '[]', true);
    put(`${ROOT}.Einstellungen`, JSON.stringify({ master: false, pausedTodayDate: null, holidayMode: 'sunday' }), true);
    put(BEFEHL, '', true);
    if (o.fahrten !== null) put(FAHRTEN, JSON.stringify(o.fahrten), true);
    if (o.statusLetzte30 !== null) put(STATUS, JSON.stringify({ version: 'alt', letzte30: o.statusLetzte30 }), true);

    const sandbox = {
        getState: (id) => {
            if (!states.has(id)) misses.push(id);
            return states.get(id) ?? null;
        },
        setState: (id, val, ack = false) => {
            rec('sync', id, val, ack);
            setzen(id, val, ack, 'system.adapter.javascript.0');
        },
        setStateAsync: async (id, val, ack = false) => {
            rec('async', id, val, ack);
            setzen(id, val, ack, 'system.adapter.javascript.0');
            sim(id, val);
        },
        existsState: (id) => states.has(id),
        existsObject: () => true,
        setObjectAsync: async () => {},
        extendObjectAsync: async () => {},
        createStateAsync: async (id, val) => {
            if (o.zustandFehlt && id === FAHRTEN) return; // Objekt da, State noch nicht gesetzt
            put(id, val, true);
        },
        on: (pattern, fn) => handlers.push({ pattern, fn }),
        schedule: () => {},
        log: (msg, level = 'info') => logs.push({ msg, level }),
        getAstroDate: (name, d) => new Date(d.getFullYear(), d.getMonth(), d.getDate(), name === 'sunrise' ? 7 : 18, 0),
        getDateObject: (x) => (x instanceof Date ? x : new Date(x)),
        setTimeout,
        clearTimeout,
    };
    const ctx = vm.createContext(sandbox);
    vm.runInContext(patched(o), ctx, { filename: 'Rollladen_Wochenplan.js' });
    await until(() => logs.some((l) => /gestartet/.test(l.msg)), 4000, 'script start');
    return {
        states,
        writes,
        logs,
        misses,
        /** State ohne Ereignis setzen (z. B. unquittierter Befehl) */
        setRaw: (id, val, ack) => put(id, val, ack, 'system.adapter.javascript.0'),
        /** Wert von aussen schreiben (ack:false), wie die App es tut */
        extern: (id, val, { from = APP } = {}) => setzen(id, val, false, from),
        /** Meldung des Antriebs (ack:true) mit oldState */
        geraet: (id, val) => setzen(id, val, true, 'system.adapter.tahoma.1'),
        /** Meldung des Antriebs ohne oldState */
        geraetOhneAlt: (id, val) => setzen(id, val, true, 'system.adapter.tahoma.1', false),
        fahrten: () => JSON.parse(states.get(FAHRTEN).val),
        status: () => JSON.parse(states.get(STATUS).val),
        sitzungen: () => vm.runInContext('sitzungen.size', ctx),
        laeufe: () => vm.runInContext('laeufe.size', ctx),
        idle: () => until(() => vm.runInContext('laeufe.size', ctx) === 0, 8000, 'runs finished'),
        tahomaWrites: () => writes.filter((w) => w.id.startsWith('tahoma.1.')),
        evalIn: (code) => vm.runInContext(code, ctx),
    };
}

const jetztMinus = (ms) => new Date(Date.now() - ms).toISOString();
const SZENE_EINS = JSON.stringify({ sceneId: 's-eins' });

// ── P1 Persistenz: vorbelegte Eintraege bleiben ──
{
    const vor = [
        { id: 'a1', zeit: jetztMinus(3600e3), auslöser: 'Plan x', quelle: 'plan', ziele: [], trockenlauf: true },
        { id: 'a2', zeit: jetztMinus(7200e3), auslöser: 'Plan y', quelle: 'plan', ziele: [], trockenlauf: true },
        { id: 'a3', zeit: jetztMinus(10800e3), auslöser: 'Plan z', quelle: 'plan', ziele: [], trockenlauf: true },
    ];
    const sc = await start({ trockenlauf: true, fahrten: vor });
    const f = sc.fahrten();
    check('P1) 3 vorbelegte Fahrten bleiben erhalten, neueste zuerst', f.length === 3 && f.map((e) => e.id).join() === 'a1,a2,a3', JSON.stringify(f.map((e) => e.id)));
    check('P1) Status.letzte30 spiegelt die Fahrten', sc.status().letzte30.length === 3);
}

// ── P2 Uebergang: leeres .Fahrten, Status.letzte30 vorhanden ──
{
    const alt = [
        { zeit: jetztMinus(3600e3), auslöser: 'Sofort-Befehl → Szene "s-eins"', ziele: [], trockenlauf: true },
        { zeit: jetztMinus(7200e3), auslöser: 'Plan e1 → Szene "s-test"', ziele: [], trockenlauf: true },
    ];
    const sc = await start({ trockenlauf: true, statusLetzte30: alt });
    const f = sc.fahrten();
    check('P2) 2 Eintraege aus Status.letzte30 nach .Fahrten uebernommen', f.length === 2 && f[0].auslöser === alt[0].auslöser, JSON.stringify(f));
    check('P2) Status.letzte30 bleibt gefuellt', sc.status().letzte30.length === 2);
}

// ── P3 Neuer Lauf: id und quelle ──
{
    const sc = await start({ trockenlauf: true });
    sc.extern(BEFEHL, SZENE_EINS, { from: 'system.adapter.web.0' });
    await until(() => sc.fahrten().length === 1, 4000, 'Eintrag');
    const e = sc.fahrten()[0];
    check('P3) neuer Lauf hat id und quelle "befehl"', typeof e.id === 'string' && e.id.length > 3 && e.quelle === 'befehl', JSON.stringify(e));
    check('P3) Status.letzte30[0] ist derselbe Eintrag', sc.status().letzte30[0].id === e.id);
    await sc.idle();
}

// ── K1 fahrtenKappen ──
{
    const sc = await start({ trockenlauf: true });
    const jetzt = 'new Date(2026, 10, 20, 12)';
    const mk = (tag, h) => `{ zeit: new Date(2026, 10, ${tag}, ${h}).toISOString() }`;
    const r = JSON.parse(
        sc.evalIn(`JSON.stringify(fahrtenKappen([${mk(13, 12)}, ${mk(14, 0)}, ${mk(14, 12)}, ${mk(20, 9)}, ${mk(18, 9)}, { zeit: 'kaputt' }, null], ${jetzt}).map((e) => new Date(e.zeit).getDate() + ':' + new Date(e.zeit).getHours()))`),
    );
    check('K1) heute-6 bleibt (auch 00:00), heute-7 faellt, Kaputtes faellt', r.join() === '20:9,18:9,14:12,14:0', r.join());
    const n = sc.evalIn(`fahrtenKappen(Array.from({ length: MAX_FAHRTEN + 5 }, (_, i) => ({ zeit: new Date(2026, 10, 20, 11, 0, 0, i).toISOString() })), ${jetzt}).length`);
    const max = sc.evalIn('MAX_FAHRTEN');
    check('K1) MAX_FAHRTEN kappt', n === max && max === 1500, `${n} / ${max}`);
}

// ── A1 App "Zu" mit Bewegung ──
{
    const sc = await start({ trockenlauf: false });
    sc.extern(WOHNZ_DOWN, true);
    await sleep(30);
    sc.geraet(WOHNZ_MOVING, true);
    for (const p of [20, 60, 100]) {
        await sleep(25);
        sc.geraet(WOHNZ, p);
    }
    sc.geraet(WOHNZ_MOVING, false);
    await until(() => sc.fahrten().length >= 1, 4000, 'App-Eintrag');
    await sleep(200);
    const f = sc.fahrten();
    const z = f[0] && f[0].ziele[0];
    check('A1) App "Zu" + Positionsfolge: genau 1 Eintrag', f.length === 1, JSON.stringify(f.map((e) => e.auslöser)));
    check('A1) Auslöser Einzeln App → Gerät "Wohnz_gross", quelle app', f[0].auslöser === 'Einzeln App → Gerät "Wohnz_gross"' && f[0].quelle === 'app', f[0].auslöser);
    check('A1) ist 0, ziel 100, "gefahren (App)"', z.position.ist === 0 && z.position.ziel === 100 && z.position.ergebnis === 'gefahren (App)', JSON.stringify(z));
    check('A1) Lamelle null, dauerS vorhanden', z.lamelle === null && typeof f[0].dauerS === 'number');
    check('A1) Sitzung ist geschlossen', sc.sitzungen() === 0);
}

// ── A2 App ohne Bewegung ──
{
    const sc = await start({ trockenlauf: false });
    sc.extern(WOHNZ_DOWN, true);
    await until(() => sc.fahrten().length === 1, 4000, 'Fehler-Eintrag');
    const z = sc.fahrten()[0].ziele[0];
    check('A2) App ohne Bewegung, Ziel weicht ab: "fehlgeschlagen: keine Bewegung erkannt"', z.position.ergebnis === 'fehlgeschlagen: keine Bewegung erkannt' && z.position.ziel === 100 && z.position.ist === 0, JSON.stringify(z));
    const sc2 = await start({ trockenlauf: false });
    sc2.extern(WOHNZ_UP, true);
    await until(() => sc2.fahrten().length === 1, 4000, 'am-Ziel-Eintrag');
    check('A2) App "Auf" auf offenem: "bereits am Ziel"', sc2.fahrten()[0].ziele[0].position.ergebnis === 'bereits am Ziel');
    const sc3 = await start({ trockenlauf: false });
    sc3.extern('tahoma.1.devices.Wohnz_gross.commands.stop', true);
    await sleep(900);
    check('A2) Stopp ohne offene Sitzung erzeugt nichts', sc3.fahrten().length === 0 && sc3.sitzungen() === 0);
}

// ── A3 anderer Absender ──
{
    const sc = await start({ trockenlauf: false });
    sc.extern(WOHNZ_DOWN, true, { from: 'system.adapter.javascript.0' });
    sc.extern(WOHNZ_DOWN, true, { from: null });
    await sleep(900);
    check('A3) from javascript.0 oder ohne from: keine App-Sitzung, kein Eintrag', sc.sitzungen() === 0 && sc.fahrten().length === 0);
}

// ── W1 Fahrt von aussen: 5 Positionsmeldungen ohne Befehl ──
{
    const sc = await start({ trockenlauf: false });
    for (const p of [10, 30, 50, 80, 100]) {
        sc.geraet(WOHNZ, p);
        await sleep(25);
    }
    await until(() => sc.fahrten().length >= 1, 4000, 'Aussen-Eintrag');
    await sleep(200);
    const f = sc.fahrten();
    const z = f[0].ziele[0];
    check('W1) 5 Positionsmeldungen: genau 1 Eintrag "Von außen → Gerät"', f.length === 1 && f[0].auslöser === 'Von außen → Gerät "Wohnz_gross"' && f[0].quelle === 'aussen', JSON.stringify(f.map((e) => e.auslöser)));
    check('W1) ist = erster oldState (0), ziel = letzter Wert (100)', z.position.ist === 0 && z.position.ziel === 100 && z.position.ergebnis === 'gefahren (von außen erkannt)', JSON.stringify(z));
}

// ── W1b Fahrt von aussen: erst MovingState, dann Positionen (zurueck auf 0) ──
{
    const sc = await start({ trockenlauf: false });
    sc.geraet(WOHNZ, 100);
    await sleep(1000);
    const vorher = sc.fahrten().length;
    sc.geraet(WOHNZ_MOVING, true);
    for (const p of [70, 30, 0]) {
        await sleep(25);
        sc.geraet(WOHNZ, p);
    }
    sc.geraet(WOHNZ_MOVING, false);
    await until(() => sc.fahrten().length > vorher, 4000, 'zweiter Aussen-Eintrag');
    await sleep(200);
    const f = sc.fahrten();
    check('W1b) MovingState zuerst: ein weiterer Eintrag, ist 100, ziel 0', f.length === vorher + 1 && f[0].ziele[0].position.ist === 100 && f[0].ziele[0].position.ziel === 0, JSON.stringify(f.map((e) => e.ziele[0] && e.ziele[0].position)));
}

// ── W2 Rauschen ──
{
    const sc = await start({ trockenlauf: false });
    sc.geraet(WOHNZ, 1);
    await sleep(25);
    sc.geraet(WOHNZ, 0);
    await sleep(900);
    check('W2) Rauschen unter 3: kein Eintrag, Sitzung geschlossen', sc.fahrten().length === 0 && sc.sitzungen() === 0);
}

// ── W3 oldState fehlt ──
{
    const sc = await start({ trockenlauf: false });
    sc.geraetOhneAlt(WOHNZ, 50);
    await sleep(100);
    check('W3) Positionsmeldung ohne oldState: keine Sitzung', sc.sitzungen() === 0);
    await sleep(700);
    check('W3) und kein Eintrag', sc.fahrten().length === 0);
}

// ── S1 Live-Szenenlauf erzeugt keinen Aussen-Eintrag ──
{
    const sc = await start({ trockenlauf: false });
    sc.extern(BEFEHL, JSON.stringify({ sceneId: 's-test' }), { from: APP });
    await until(() => sc.laeufe() === 1 || sc.fahrten().length > 0, 3000, 'Lauf');
    await sc.idle();
    await sleep(1000);
    const f = sc.fahrten();
    check('S1) Live-Szenenlauf: genau 1 Eintrag, quelle "befehl", kein Aussen-/App-Eintrag', f.length === 1 && f[0].quelle === 'befehl', JSON.stringify(f.map((e) => [e.quelle, e.auslöser])));
    check('S1) alle Sitzungen geschlossen', sc.sitzungen() === 0);
    check('S1) Fahrverhalten wie vor Feature 32: genau je ein Befehl auf Wohnz-Position, Raffstore-Position und Raffstore-Lamelle', sc.tahomaWrites().map((w) => w.id).sort().join('|') === [WOHNZ, RAFF, RAFF_SLAT].sort().join('|'), JSON.stringify(sc.tahomaWrites().map((w) => w.id)));
}

// ── S2 Skriptlauf laenger als BEOBACHTUNG_MAX_MS: Sitzung bleibt bis zum Ende des Laufs ──
{
    const sc = await start({ trockenlauf: false, fahrMs: 4000 });
    sc.extern(BEFEHL, JSON.stringify({ sceneId: 's-test' }), { from: APP });
    await sleep(3400); // > BEOBACHTUNG_MAX_MS (3000), der Lauf wartet noch auf den Raffstore
    check('S2) Lauf laeuft noch', sc.laeufe() === 1);
    sc.geraet(RAFF, 60); // die Box meldet weiter Positionen
    await sc.idle();
    await sleep(1000);
    const f = sc.fahrten();
    check('S2) kein Aussen-Eintrag mitten im langen Lauf', f.length === 1 && f[0].quelle === 'befehl', JSON.stringify(f.map((e) => [e.quelle, e.auslöser])));
    check('S2) Sitzungen am Ende geschlossen', sc.sitzungen() === 0);
}

// ── F1 App-Stopp mitten in einer Wandschalterfahrt (echte Folge Wohnz_klein 25.11., UTC 07:07:26 bis 07:07:36) ──
{
    const sc = await start({ trockenlauf: false });
    sc.geraet(KLEIN, 6);
    sc.geraet(KLEIN_MOVING, true);
    await sleep(60);
    sc.extern(KLEIN_STOP, true); // App-Stopp (web.0)
    sc.geraet(KLEIN, 82);
    sc.geraet(KLEIN, 83);
    sc.geraet(KLEIN_MOVING, false);
    await until(() => sc.fahrten().length >= 1, 4000, 'F1-Eintrag');
    await sleep(900);
    const f = sc.fahrten();
    const z = f[0] && f[0].ziele[0];
    check('F1) Wandschalterfahrt mit App-Stopp: genau 1 Eintrag, quelle aussen', f.length === 1 && f[0].quelle === 'aussen', JSON.stringify(f.map((e) => [e.quelle, e.ziele[0].position.ist, e.ziele[0].position.ziel])));
    check('F1) 0 -> 83, "angehalten (App)"', z.position.ist === 0 && z.position.ziel === 83 && z.position.ergebnis === 'angehalten (App)', JSON.stringify(z));
}

// ── F2 Lamelle am Wandschalter ohne Fahrt (echte Folge Raffstore_(Garten) 25.11.: 7, 21, 34, 69) ──
{
    const sc = await start({ trockenlauf: false });
    for (const v of [7, 21, 34, 69]) {
        sc.geraet(RAFF_SLAT, v);
        await sleep(25);
    }
    await until(() => sc.fahrten().length >= 1, 4000, 'F2-Eintrag');
    await sleep(500);
    const f = sc.fahrten();
    const z = f[0] && f[0].ziele[0];
    check('F2) nur Lamelle bewegt: genau 1 Eintrag "Von außen"', f.length === 1 && f[0].quelle === 'aussen' && f[0].auslöser === 'Von außen → Gerät "Raffstore_(Garten)"', JSON.stringify(f.map((e) => e.auslöser)));
    check('F2) Lamelle 0 -> 69, Position unveraendert (nie null)', z.lamelle && z.lamelle.ist === 0 && z.lamelle.ziel === 69 && z.position.ist === 0 && z.position.ziel === 0 && z.position.ergebnis === 'bereits am Ziel', JSON.stringify(z));
}

// ── F3 Geraet ohne MovingState (Ankleide): Fahrt wird nicht zerteilt (echte Folge 100, 97, 0 im Abstand > Ruhezeit) ──
{
    const sc = await start({ trockenlauf: false });
    sc.geraet(ANKLEIDE, 97);
    await sleep(500); // laenger als BEOBACHTUNG_RUHE_MS (300), kuerzer als BEOBACHTUNG_RUHE_OHNE_MOVING_MS (800)
    sc.geraet(ANKLEIDE, 0);
    await until(() => sc.fahrten().length >= 1, 4000, 'F3-Eintrag');
    await sleep(1200);
    const f = sc.fahrten();
    check('F3) Ankleide: eine Fahrt 100 -> 0 statt zwei Teilfahrten', f.length === 1 && f[0].ziele[0].position.ist === 100 && f[0].ziele[0].position.ziel === 0, JSON.stringify(f.map((e) => [e.ziele[0].position.ist, e.ziele[0].position.ziel])));
}

// ── F4 unquittierter Befehl auf der Position: gesendet wird trotzdem, protokolliert wird der letzte bestaetigte Wert ──
{
    const sc = await start({ trockenlauf: false, raffPos: 100 });
    sc.setRaw(RAFF, 100, false); // Befehl liegt unquittiert an, die Box meldet nichts (schon am Ziel)
    sc.extern(BEFEHL, JSON.stringify({ sceneId: 's-test' }), { from: APP });
    await until(() => sc.fahrten().length >= 1, 8000, 'F4-Eintrag');
    await sc.idle();
    const r = sc.fahrten().find((e) => e.quelle === 'befehl').ziele.find((z) => z.key === 'Raffstore_(Garten)');
    check('F4) unquittierter Wert 100, Ziel 100: es wird trotzdem gesendet (Schreibvorgang auf RAFF)', sc.writes.some((w) => w.id === RAFF), JSON.stringify(sc.tahomaWrites().map((w) => w.id)));
    check('F4) Ergebnis nicht "bereits am Ziel", ist = 100 aus dem Merker (nicht null)', r.position.ist === 100 && r.position.ergebnis !== 'bereits am Ziel', JSON.stringify(r.position));
    check('F4) Lamelle: ist ist bekannt (0)', r.lamelle && r.lamelle.ist === 0, JSON.stringify(r.lamelle));
}

// ── F5 Start ohne Warnung "getState ... not found", wenn der State noch nicht gesetzt ist ──
{
    const sc = await start({ trockenlauf: true, zustandFehlt: true });
    check('F5) beim ersten Start kein getState auf .Fahrten ohne State', !sc.misses.includes(FAHRTEN), JSON.stringify(sc.misses));
    check('F5) rohwertVon unbekannt = leer', sc.evalIn("rohwertVon('x.gibt.es.nicht')") === '');
}

// ── T1 Trockenlauf: nie auf tahoma.1.* schreiben ──
{
    const sc = await start({ trockenlauf: true });
    sc.extern(BEFEHL, JSON.stringify({ sceneId: 's-test' }), { from: APP });
    sc.extern(WOHNZ_DOWN, true);
    sc.geraet(RAFF, 40);
    await sc.idle();
    await sleep(1200);
    check('T1) Trockenlauf: kein Schreibvorgang auf tahoma.1.*', sc.tahomaWrites().length === 0, JSON.stringify(sc.tahomaWrites().map((w) => w.id)));
    check('T1) Erkennung laeuft trotzdem (Eintraege vorhanden)', sc.fahrten().length >= 2, String(sc.fahrten().length));
}

const failed = results.filter((r) => !r.ok).length;
console.log(`\n${results.length - failed}/${results.length} checks passed`);
process.exit(failed ? 1 : 0);
