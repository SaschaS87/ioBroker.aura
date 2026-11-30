// Script: script.js.Tahoma.Rollladen_Wochenplan_Dev (Dev/Trockenlauf) bzw.
//         script.js.Tahoma.Rollladen_Wochenplan (Live, spaeterer Durchgang)
// Engine: Javascript/js
//
// Feature 23 (Rollläden – Szenen und Wochenplan). Diese Datei ist die
// gemeinsame Master-Quelle fuer BEIDE Skripte (Dev/Trockenlauf und Live):
// nur ROOT und TROCKENLAUF unten unterscheiden sich. TROCKENLAUF=true
// erzwingt per Code (nicht nur per Kommentar), dass NIE setState auf
// tahoma.1.* aufgerufen wird — es wird nur protokolliert, was JETZT SO
// passieren wuerde.
//
// Leise fahren (Durchgang 3, C1-C3; Szenen-Ziele ab Version 0.4.0): Ein Rollladen faehrt leise,
// wenn (PlanEntry quiet:true ODER Szenen-Ziel quiet:true) UND das Geraet einen slowPosDp hat
// (GERAETE.*.slowPosDp gesetzt, "leise gewinnt", Entscheidung Sascha 11.11.2026). Die Position
// faehrt dann auf den slow-Zieldatenpunkt (core:TargetClosureState:slow) statt auf den normalen
// posDp - an der Lamelle aendert sich dabei nichts. PlanEntry-quiet gilt NUR im Minutentakt
// (Wochenplan); Szenen-quiet gilt immer, auch beim Sofort-Befehl der Szene.
//
// Mehrere Ziele je Zeitpunkt (Wochenplan): Ein Eintrag hat ein Feld `target` (genau ein Ziel, alte
// Form) ODER `targets` (Liste, mindestens eins). Die App speichert 1 Ziel weiter als `target`, ab 2
// Zielen nur als `targets` - so ueberspringt ein aelterer Skriptstand solche Eintraege ganz, statt sie
// halb zu fahren. Aufloeseregel (wie planModel.ts::resolveTargets, siehe zieleAusEintrag): Ziele in
// Listenreihenfolge, jeder Rollladen genau einmal; ein Einzel-Ziel schlaegt jede Szene, bei zwei
// Einzel-Zielen gewinnt das untere, bei Szenen untereinander die untere. Leise kommt vom gewinnenden
// Ziel (Eintrag quiet ODER gewinnendes Szenen-Ziel quiet). Ein Abbruch ({"abort":"<sceneId>"}) trifft
// den ganzen Lauf eines Zeitpunkts, der diese Szene enthaelt. Freiwilliger Name: Feld `name`.
//
// Sofort-Befehl und Abbruch (Feature 30, Phase 2, Version 0.3.0): `${ROOT}.Befehl` versteht
//   - {"sceneId": "..."} bzw. ein reiner String = Szene sofort fahren (wie bisher)
//   - {"abort": "<sceneId>"} = alle laufenden Laeufe dieser Szene abbrechen
// Ein laufender Lauf prueft den Abbruch an jeder Wartestelle: vor jedem Sendeversuch, in jedem
// Takt von wartetAufReaktion und wartenAufStillstand, in der Pause zwischen den Versuchen und
// vor dem Lamellenbefehl. Ist er gesetzt, wird nichts mehr gesendet (Ergebnis je Geraet
// 'abgebrochen', letzte30-Eintrag mit abgebrochen:true). Der Abbruch wird SOFORT bestaetigt
// (ack:true); die spaetere Bestaetigung des Szenen-Befehls schreibt nur noch zurueck, wenn
// `.Befehl` noch ihren Wert hat - sonst wuerde sie den Abbruch ueberschreiben. Das Skript
// sendet selbst KEIN commands.stop: das macht die App je Antrieb (Saschas Vorgabe). Ein
// Befehl, der im selben Moment schon unterwegs ist (await setStateAsync), geht noch raus; den
// fangen die Stopps der App ab. Aeltere Skriptstaende loggen {"abort"} als "ohne gueltige
// sceneId" und bestaetigen es, ohne etwas abzubrechen.
// Im Trockenlauf fahren die Geraete nur zum Schein: TROCKENLAUF_FAHRZEIT_MS simuliert die
// Fahrzeit (Position, bei Raffstore mit Lamelle zusaetzlich fuer die Lamelle), damit sich der
// Abbruch auf dem Pi pruefen laesst. Gesendet wird dabei weiterhin nichts auf tahoma.1.*.
//
// Letzte Fahrten (Feature 32, Version 0.5.0): `${ROOT}.Fahrten` (string/json, nur lesbar) ist ein JSON-Array
// aller Fahrten der letzten 7 Kalendertage (heute + 6 Tage davor, Europe/Berlin), neueste zuerst. Es wird
// nur ereignisgesteuert geschrieben (neue Fahrt, Start, taeglich 00:06 beim Kuerzen). `Status.letzte30`
// bleibt als die ersten 30 Eintraege daraus erhalten (aeltere App-Staende). Sicherheitskappe MAX_FAHRTEN.
// Eintrag: { id, zeit (ISO, Start), auslöser, quelle, dauerS?, ziele: [{ key, position: {aktion:'position',
// ziel, ist, ergebnis}, lamelle: {...}|null }], trockenlauf, abgebrochen? }
//   quelle 'plan' = Wochenplan-Minutentakt, 'befehl' = Sofort-Befehl der App (Szene), 'abbruch' = Abbruch einer
//   Szene, 'app' = Einzelbefehl der App an einen Rollladen, 'aussen' = Fahrt ohne eigenen oder App-Befehl
//   (z. B. Wandschalter, Fernbedienung; das Skript nennt das neutral "Von außen").
// Erkennung App/aussen (nur lesend, auch im Trockenlauf): App-Einzelbefehle sind ack:false-Schreibvorgaenge auf
// die Befehls-DPs (commands.up/down/stop, posDp, slowPosDp, slatDp) mit from in APP_FROM. Fahrten von aussen sind
// ack:true-Aenderungen von Position/MovingState/Lamelle, waehrend weder das Skript noch die App einen Befehl
// offen haben. Eine Sitzung je Rollladen faehrt, bis MovingState false ist und BEOBACHTUNG_RUHE_MS nichts mehr
// passiert (oder BEOBACHTUNG_MAX_MS). 60 s nach Skriptstart und nach einer Aenderung von
// tahoma.1.info.connection wird nichts erkannt (ANLAUF_SPERRE_MS), Positionsereignisse ohne gueltigen
// vorherigen ack:true-Wert werden ignoriert. Netto-Bewegung unter 3 ohne Lamelle zaehlt nicht als Fahrt.
//
// Race Condition beim allerersten Start (C1): sicherstellenObjekte() wird
// jetzt abgewartet (await createStateAsync/setObjectAsync), bevor Abos und
// Zeitplaene angemeldet werden - vorher konnte kalenderAktualisieren() auf
// ein noch nicht existierendes .Kalender-Objekt schreiben.
//
// Wiederholen bei Verbindungsfehlern (C2): sendeMitWiederholung() probiert
// einen Fahrbefehl im Live-Betrieb bis zu 3x (Pause dazwischen), wartet je
// Versuch bis zu 15s auf eine Reaktion (ack auf dem DP, MovingState oder
// ack auf dem Istwert-DP). Schlaegt das fehl, landet der Fehler getrennt
// unter fehlerQuelle.Fahrt (Status.letzterFehler), die naechste erfolgreiche
// Fahrt loescht ihn wieder. Im Trockenlauf ungenutzt.
//
// Verpasste Fahrt verfaellt (C3): der Minutentakt prueft nur die aktuelle
// Minute (r.min !== nowMin -> continue) - ein verpasster Trigger wird NICHT
// nachgeholt, das ist bewusst so gebaut.
//
// Datenmodell (Szenen/Wochenplan/Einstellungen) ist eine bewusste, eigen-
// staendige Nachbildung von src-vis/components/widgets/shutterfloors/planner/
// planModel.ts (parseScenes/parsePlan/parseSettings) - ein JavaScript-Adapter-
// Skript kann das TypeScript-Repo nicht importieren, siehe Auftrag. Bei
// Aenderungen an planModel.ts IMMER auch hier nachziehen, sonst laufen
// Frontend-Parser und Skript-Parser auseinander.
//
// Fahrlogik (Position + Lamelle als direkter Zielwert, kein tiltUp/tiltDown):
// exakt uebernommen aus ShutterSheet.tsx (siehe Auftrag, Abschnitt
// "Fahrlogik-Fund"). setClosureAndOrientation existiert nicht und wird nicht
// benutzt.
//
// Feiertage: feiertage.0 laeuft im mode:"schedule" (Cron "0 0 * * *", einmal
// taeglich um Mitternacht) - "alive" ist zwischen den Laeufen NORMAL false,
// kein Zeichen von "abgeschaltet". Ein alive-Gate wuerde die Feiertagslogik
// deshalb fast immer auf "kein Feiertag" zwingen. Fuer die eine Entscheidung,
// die die Plan-Auswertung wirklich braucht (ist HEUTE ein Feiertag?), wird
// darum direkt feiertage.0.today.boolean/.name gelesen, ohne alive-Check.
// Fehlt der State ganz (Adapter deinstalliert), wird "kein Feiertag"
// angenommen und das in Status.feiertage vermerkt - genau wie im Auftrag
// verlangt, das Skript darf dabei nicht abstuerzen. Fuer den 8-Tage-Kalender
// (Punkt 4) braucht es zusaetzlich
// Feiertage der naechsten 7 Tage, die feiertage.0 grundsaetzlich NICHT
// liefern kann (der Adapter kennt nur heute/morgen/uebermorgen + naechsten
// Feiertag insgesamt) - dafuer rechnet dieses Skript den baden-wuerttember-
// gischen Feiertagskalender selbst nach (gleicher Oster-Algorithmus wie
// planModel.ts::holidaysOf), rein fuer die Kalender-ANZEIGE der Tage 1-7.
// Tag 0 im Kalender uebernimmt den obigen feiertage.0-Wert (bzw. dessen
// Fallback), damit Kalender und Plan-Auswertung fuer "heute" konsistent
// sind.
//
// Sonnenzeiten: anders als im Frontend (das nur die heutigen Pi-Werte kennt
// und fuer andere Wochentage selbst rechnet) hat dieses Skript direkten
// Zugriff auf getAstroDate(...) fuer JEDEN Tag - deshalb kein Nachbau der
// SunCalc-Formel aus planModel.ts noetig, getAstroDate('sunrise'|'sunset', d)
// liefert fuer jeden Tag exakt das, was auch javascript.0.variables.astro.*
// fuer heute zeigt.

// ── Konstanten (Dev/Live-Unterschied nur hier) ─────────────────────────────

const ROOT = '0_userdata.0.Rollladen_Dev';
const TROCKENLAUF = true;
const VERSION = '0.5.0-dev';
// Nur bei TROCKENLAUF === true wirksam: so lange "faehrt" ein Geraet zum Schein (Abbruch-Pruefung alle
// 250 ms). Raffstore mit Lamelle: dieselbe Zeit noch einmal fuer die Lamelle. Im Dev-Betrieb dauert die
// Bestaetigung eines Szenen-Befehls bei Raffstore-Szenen dadurch ueber 5 s - "Skript antwortet nicht"
// in der App ist dort also zu erwarten.
const TROCKENLAUF_FAHRZEIT_MS = 4000;
const TZ = 'Europe/Berlin';
const SKRIPTNAME = TROCKENLAUF ? 'Rollladen_Wochenplan_Dev' : 'Rollladen_Wochenplan';

// ── Geraete-Konfiguration (Live-Bestandsaufnahme aus aura.*.config.dashboard,
//    identisch auf aura.0 und aura.1; alle Geraete invertPosition:true - die
//    Umrechnung offen/zu-Anzeige <-> Rohwert passiert NUR im Frontend, dieses
//    Skript arbeitet ausschliesslich mit dem Rohwert 0=offen/100=zu, genauso
//    wie SceneTarget.closed/PlanTarget.closed in planModel.ts) ────────────

const GERAETE = {
    'Wohnz_gross': {
        posDp: 'tahoma.1.devices.Wohnz_gross.states.core:ClosureState',
        slowPosDp: 'tahoma.1.devices.Wohnz_gross.states.core:TargetClosureState:slow',
    },
    'Wohnz_klein': {
        posDp: 'tahoma.1.devices.Wohnz_klein.states.core:ClosureState',
        slowPosDp: 'tahoma.1.devices.Wohnz_klein.states.core:TargetClosureState:slow',
    },
    'Raffstore_(Nachbar)': {
        posDp: 'tahoma.1.devices.Raffstore_(Nachbar).states.core:ClosureState',
        slatDp: 'tahoma.1.devices.Raffstore_(Nachbar).states.core:SlateOrientationState',
    },
    'Raffstore_(Garten)': {
        posDp: 'tahoma.1.devices.Raffstore_(Garten).states.core:ClosureState',
        slatDp: 'tahoma.1.devices.Raffstore_(Garten).states.core:SlateOrientationState',
    },
    'Küchenfenster': {
        posDp: 'tahoma.1.devices.Küchenfenster.states.core:ClosureState',
        slowPosDp: 'tahoma.1.devices.Küchenfenster.states.core:TargetClosureState:slow',
    },
    'Gäste_WC': {
        posDp: 'tahoma.1.devices.Gäste_WC.states.core:ClosureState',
        slowPosDp: 'tahoma.1.devices.Gäste_WC.states.core:TargetClosureState:slow',
    },
    'SPK': {
        posDp: 'tahoma.1.devices.SPK.states.core:ClosureState',
        slowPosDp: 'tahoma.1.devices.SPK.states.core:TargetClosureState:slow',
    },
    'Eltern_links': {
        posDp: 'tahoma.1.devices.Eltern_links.states.core:ClosureState',
        slowPosDp: 'tahoma.1.devices.Eltern_links.states.core:TargetClosureState:slow',
    },
    'Eltern_rechts': {
        posDp: 'tahoma.1.devices.Eltern_rechts.states.core:ClosureState',
        slowPosDp: 'tahoma.1.devices.Eltern_rechts.states.core:TargetClosureState:slow',
    },
    'Ankleide': { posDp: 'tahoma.1.devices.Ankleide.states.core:ClosureState' },
    'Bad': {
        posDp: 'tahoma.1.devices.Bad.states.core:ClosureState',
        slowPosDp: 'tahoma.1.devices.Bad.states.core:TargetClosureState:slow',
    },
    'Bad_Dachfenster': { posDp: 'tahoma.1.devices.Bad_Dachfenster.states.core:ClosureState' },
    'Kinderzimmer': {
        posDp: 'tahoma.1.devices.Kinderzimmer.states.core:ClosureState',
        slowPosDp: 'tahoma.1.devices.Kinderzimmer.states.core:TargetClosureState:slow',
    },
    'Kinderzimmer_2': {
        posDp: 'tahoma.1.devices.Kinderzimmer_2.states.core:ClosureState',
        slowPosDp: 'tahoma.1.devices.Kinderzimmer_2.states.core:TargetClosureState:slow',
    },
    'Flur_DG': { posDp: 'tahoma.1.devices.Flur_DG.states.core:ClosureState' },
};

const WD_SHORT = ['Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa', 'So'];

const DEFAULT_SETTINGS = {
    master: false,
    pausedTodayDate: null,
    holidayMode: 'sunday',
};

// ── Skript-Speicher (in-memory, siehe Auftrag Punkt 6/Winterzeit-Hinweis) ──

let scenes = [];
let entries = [];
let settings = Object.assign({}, DEFAULT_SETTINGS);
// Merker "hat entry.id an diesem Kalendertag zu dieser Planminute schon
// ausgefuehrt" - bewusst NICHT persistent (Auftrag: bei Skript-Neustart darf
// ein Eintrag im Zweifel einmal doppelt oder einmal gar nicht laufen).
// Schluessel: EintragsID + Kalendertag + Planminute (r.min aus triggerMinuten).
// WINTERZEIT-HINWEIS: In der Nacht 24./25.10.2026 (Sommer- auf Winterzeit)
// kommt die Stunde 02:00-03:00 doppelt vor. Die Planminute ist dabei beide
// Male dieselbe (z. B. 02:30 = 150), also derselbe Schluessel - die doppelte
// Ausfuehrung bleibt verhindert. Ein Merker mit echtem Zeitstempel wuerde das
// NICHT leisten, deshalb die Planminute und nicht die Uhrzeit des Laufs.
// Warum die Planminute im Schluessel steht (Fix 19.11.2026, Version 0.4.1):
// vorher war der Schluessel nur EintragsID + Kalendertag. Sascha hat einen
// Eintrag, der um 08:45 schon gefahren war, auf 08:59 verschoben - die App
// zeigte 08:59 unter "heute", das Skript uebersprang ihn aber stumm. Jetzt
// faehrt ein verschobener Eintrag am selben Tag noch einmal zur neuen Zeit.
const heuteAusgefuehrt = {};

// Fehler getrennt pro Quelle, damit eine reparierte Quelle ihren eigenen
// Fehler wieder loeschen kann, ohne den Fehler einer anderen Quelle mit
// wegzuwischen. Status.letzterFehler zeigt den zuletzt aufgetretenen.
const fehlerQuelle = { Szenen: null, Wochenplan: null, Einstellungen: null, Fahrt: null };

let status = {
    läuftSeit: null,
    version: VERSION,
    naechsteFahrten: [], // Startwert wie im Auftrag; wird durch naechsteFahrtenAktualisieren() sofort auf {heute,naechste3} umgestellt
    letzte30: [],
    letzterFehler: null,
    trockenlauf: TROCKENLAUF,
    feiertage: null, // wird von istHeuteFeiertag() befuellt
};

// ── Fahrtenspeicher (Feature 32): alle Fahrten der letzten 7 Kalendertage, neueste zuerst ──
// Reine Funktion fahrtenKappen: behaelt Eintraege ab (heute - 6 Tage) 00:00 Ortszeit, sortiert, kappt auf MAX_FAHRTEN.

const MAX_FAHRTEN = 1500;
let fahrten = [];
let fahrtNr = 0;

function fahrtenKappen(liste, jetzt) {
    const grenze = datumStr(addTage(jetzt, -6));
    return liste
        .filter((e) => e && typeof e.zeit === 'string' && !isNaN(new Date(e.zeit).getTime()) && datumStr(new Date(e.zeit)) >= grenze)
        .sort((a, b) => new Date(b.zeit).getTime() - new Date(a.zeit).getTime())
        .slice(0, MAX_FAHRTEN);
}

function fahrtenSpeichern() {
    setState(`${ROOT}.Fahrten`, JSON.stringify(fahrten), true);
}

// quelle: 'plan' | 'befehl' | 'abbruch' | 'app' | 'aussen'
function fahrtHinzufuegen(eintrag, quelle) {
    eintrag.id = `${Date.now().toString(36)}-${++fahrtNr}`;
    if (quelle) eintrag.quelle = quelle;
    fahrten = fahrtenKappen([eintrag].concat(fahrten), new Date());
    status.letzte30 = fahrten.slice(0, 30);
    fahrtenSpeichern();
}

// Beim Start: .Fahrten tolerant lesen; ist es leer, aus dem gespeicherten Status.letzte30 uebernehmen (Uebergang).
function fahrtenLesen(text) {
    if (typeof text !== 'string' || !text.trim()) return [];
    try {
        const p = JSON.parse(text);
        return Array.isArray(p) ? p.filter((e) => e && typeof e === 'object' && typeof e.zeit === 'string' && !isNaN(new Date(e.zeit).getTime())) : [];
    } catch (e) {
        return [];
    }
}

function fahrtenLaden() {
    let liste = fahrtenLesen(rohwertVon(`${ROOT}.Fahrten`));
    if (!liste.length) {
        try {
            const st = JSON.parse(rohwertVon(`${ROOT}.Status`));
            if (st && Array.isArray(st.letzte30)) liste = st.letzte30.filter((e) => e && typeof e === 'object' && typeof e.zeit === 'string');
        } catch (e) {
            // kein gueltiger Status: Liste bleibt leer
        }
    }
    fahrten = fahrtenKappen(liste, new Date());
    status.letzte30 = fahrten.slice(0, 30);
    fahrtenSpeichern();
}

// ── Laeufe (Abbruch, Feature 30 Phase 2) ──────────────────────────────────
// Jeder Fahrauftrag (fuehreZieleAus) legt einen Lauf an. sceneIds = alle Szenen des Laufs (leer bei einem
// Plan-Eintrag nur mit Einzelgeraeten), sceneId = die erste davon (oder null), quelle = 'plan' oder
// 'befehl'. Reine Funktionen, ohne ioBroker-Globals.

let laufNr = 0;
const laeufe = new Map();

function neuerLauf(szenen, quelle) {
    const ids = Array.isArray(szenen) ? szenen : szenen ? [szenen] : [];
    const lauf = { nr: ++laufNr, sceneId: ids[0] || null, sceneIds: ids, abgebrochen: false, quelle: quelle || 'plan' };
    laeufe.set(lauf.nr, lauf);
    return lauf;
}

function laufBeenden(lauf) {
    if (lauf) laeufe.delete(lauf.nr);
}

function abgebrochen(lauf) {
    return !!lauf && lauf.abgebrochen === true;
}

// Markiert alle laufenden Laeufe, die diese Szene enthalten (den ganzen Lauf), als abgebrochen; liefert die getroffenen Laeufe.
function laeufeAbbrechen(sceneId) {
    const getroffen = [];
    for (const lauf of laeufe.values()) {
        if (lauf.sceneIds.includes(sceneId) && !lauf.abgebrochen) {
            lauf.abgebrochen = true;
            getroffen.push(lauf);
        }
    }
    return getroffen;
}

// Liest den Wert von `${ROOT}.Befehl`: { sceneId } | { abort } | null (ungueltig, z. B. leer oder beide Felder).
// Ein reiner String ist wie bisher eine sceneId.
function befehlLesen(wert) {
    if (typeof wert !== 'string') return null;
    const t = wert.trim();
    if (!t) return null;
    if (!t.startsWith('{')) return { sceneId: t };
    let p;
    try {
        p = JSON.parse(t);
    } catch (e) {
        return null;
    }
    if (!p || typeof p !== 'object') return null;
    const hatId = typeof p.sceneId === 'string' && p.sceneId !== '';
    const hatAbbruch = typeof p.abort === 'string' && p.abort !== '';
    if (hatId && !('abort' in p)) return { sceneId: p.sceneId };
    if (hatAbbruch && !('sceneId' in p)) return { abort: p.abort };
    return null;
}

// Wartet ms Millisekunden in Schritten von 250 ms und prueft in jedem Schritt den Abbruch.
// true = abgebrochen (das Warten wurde vorzeitig beendet).
async function wartenAbbrechbar(ms, lauf) {
    const ende = Date.now() + ms;
    while (Date.now() < ende) {
        if (abgebrochen(lauf)) return true;
        await new Promise((r) => setTimeout(r, Math.min(250, Math.max(1, ende - Date.now()))));
    }
    return abgebrochen(lauf);
}

// ── Zeit-/Datums-Helfer (Ortszeit Europe/Berlin, Mittag als Ankerstunde wie
//    in planModel.ts, damit DST-Sprünge das Datum nicht verschieben) ──────

function heuteMitternachtsanker() {
    const n = new Date();
    return new Date(n.getFullYear(), n.getMonth(), n.getDate(), 12);
}

function addTage(d, n) {
    return new Date(d.getFullYear(), d.getMonth(), d.getDate() + n, 12);
}

function gleicherTag(a, b) {
    return a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate();
}

function wochentagVon(d) {
    // Montag = 0 ... Sonntag = 6 (d.getDay(): Sonntag = 0 ... Samstag = 6)
    return (d.getDay() + 6) % 7;
}

function datumStr(d) {
    const teile = new Intl.DateTimeFormat('en-CA', { timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(d);
    const o = {};
    for (const t of teile) o[t.type] = t.value;
    return `${o.year}-${o.month}-${o.day}`;
}

function isoJetzt() {
    return new Date().toISOString();
}

function hhmm(min) {
    const m = ((Math.round(min) % 1440) + 1440) % 1440;
    return `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
}

function parseHhmm(s) {
    if (!s) return null;
    const m = /^(\d{1,2}):(\d{2})/.exec(s);
    if (!m) return null;
    return Number(m[1]) * 60 + Number(m[2]);
}

// ── Sonnenzeiten ueber getAstroDate (fuer jeden beliebigen Tag, siehe oben) ─

function sonnenzeitenMinuten(d) {
    const auf = getDateObject(getAstroDate('sunrise', d));
    const unter = getDateObject(getAstroDate('sunset', d));
    return { sunrise: auf.getHours() * 60 + auf.getMinutes(), sunset: unter.getHours() * 60 + unter.getMinutes() };
}

function triggerMinuten(trigger, sun) {
    let min;
    if (trigger.kind === 'time') min = parseHhmm(trigger.time) ?? 0;
    else min = (trigger.kind === 'sunrise' ? sun.sunrise : sun.sunset) + trigger.offset;
    let geklemmt = false;
    const lo = parseHhmm(trigger.earliest);
    const hi = parseHhmm(trigger.latest);
    if (trigger.kind !== 'time' && lo !== null && min < lo) { min = lo; geklemmt = true; }
    if (trigger.kind !== 'time' && hi !== null && min > hi) { min = hi; geklemmt = true; }
    return { min: Math.round(min), geklemmt };
}

// ── Feiertage: lokale BW-Berechnung NUR fuer die Kalender-Anzeige Tag 1-7
//    (gleicher Algorithmus wie planModel.ts::easter/holidaysOf) ───────────

function ostern(y) {
    const a = y % 19, b = Math.floor(y / 100), c = y % 100;
    const d = Math.floor(b / 4), e = b % 4, f = Math.floor((b + 8) / 25);
    const g = Math.floor((b - f + 1) / 3), h = (19 * a + b - d - g + 15) % 30;
    const i = Math.floor(c / 4), k = c % 4, l = (32 + 2 * e + 2 * i - h - k) % 7;
    const m = Math.floor((a + 11 * h + 22 * l) / 451);
    const monat = Math.floor((h + l - 7 * m + 114) / 31);
    const tag = ((h + l - 7 * m + 114) % 31) + 1;
    return new Date(y, monat - 1, tag, 12);
}

function feiertageVon(y) {
    const e = ostern(y);
    const fix = (m, d, name) => ({ date: new Date(y, m - 1, d, 12), name });
    const rel = (n, name) => ({ date: addTage(e, n), name });
    return [
        fix(1, 1, 'Neujahr'), fix(1, 6, 'Heilige Drei Könige'), rel(-2, 'Karfreitag'), rel(1, 'Ostermontag'),
        fix(5, 1, 'Tag der Arbeit'), rel(39, 'Christi Himmelfahrt'), rel(50, 'Pfingstmontag'), rel(60, 'Fronleichnam'),
        fix(10, 3, 'Tag der Deutschen Einheit'), fix(11, 1, 'Allerheiligen'), fix(12, 24, 'Heiligabend'),
        fix(12, 25, '1. Weihnachtstag'), fix(12, 26, '2. Weihnachtstag'), fix(12, 31, 'Silvester'),
    ];
}

function feiertagsNameLokal(d) {
    const liste = feiertageVon(d.getFullYear());
    const treffer = liste.find((h) => gleicherTag(h.date, d));
    return treffer ? treffer.name : null;
}

// Einzige Stelle, die entscheidet, ob HEUTE ein Feiertag ist - fuer die
// Plan-Auswertung (Punkt 5). Liest feiertage.0 direkt (KEIN alive-Gate, siehe
// Skriptkopf), faellt sonst auf "kein Feiertag" zurueck und vermerkt das in
// status.feiertage.
function istHeuteFeiertag() {
    try {
        if (existsState('feiertage.0.today.boolean')) {
            const b = getState('feiertage.0.today.boolean');
            const n = existsState('feiertage.0.today.name') ? getState('feiertage.0.today.name') : null;
            return { istFeiertag: !!(b && b.val), name: n && typeof n.val === 'string' && n.val ? n.val : null, quelle: 'feiertage.0' };
        }
    } catch (e) {
        log(`${SKRIPTNAME}: feiertage.0 nicht lesbar (${e.message}) - Annahme "kein Feiertag"`, 'warn');
    }
    return { istFeiertag: false, name: null, quelle: 'feiertage.0 nicht verfuegbar - Annahme "kein Feiertag"' };
}

// wd = Montag..Sonntag (0..6) oder null (Feiertagsmodus 'skip': heute faehrt nichts).
// i = 0 -> heute (nutzt feiertage.0/Fallback), i > 0 -> lokale BW-Berechnung
// (feiertage.0 kennt keine Tage so weit voraus).
function effektiverWochentag(d, i, mode) {
    const feiertag = i === 0 ? istHeuteFeiertag().istFeiertag : !!feiertagsNameLokal(d);
    if (feiertag && mode === 'skip') return null;
    if (feiertag && mode === 'sunday') return 6;
    return wochentagVon(d);
}

// ── Tolerante Parser (Nachbau von planModel.ts::parseScenes/parsePlan/
//    parseSettings). schwer=true heisst: Datenpunkt komplett kaputt, alte
//    Fassung im Skript-Speicher bleibt aktiv. schwer=false + fehler!=null
//    heisst: einzelne Eintraege uebersprungen, der Rest gilt trotzdem. ────

function istObjekt(v) {
    return typeof v === 'object' && v !== null && !Array.isArray(v);
}

function parseJsonListe(roh) {
    const trimmed = (roh ?? '').trim();
    if (!trimmed) return { liste: [], schwer: false };
    let parsed;
    try {
        parsed = JSON.parse(trimmed);
    } catch (e) {
        return { fehler: `Ungueltiges JSON: ${e.message}`, schwer: true };
    }
    if (!Array.isArray(parsed)) return { fehler: 'Erwartete eine JSON-Liste (Array)', schwer: true };
    return { liste: parsed, schwer: false };
}

function zuSzenenZiel(v) {
    if (!istObjekt(v) || typeof v.key !== 'string' || typeof v.closed !== 'number') return null;
    const out = { key: v.key, closed: v.closed };
    if (typeof v.slat === 'number') out.slat = v.slat;
    if (v.quiet === true) out.quiet = true;
    return out;
}

const SCENE_ICONS = ['sunrise', 'sun', 'sunset', 'moon', 'home', 'heat', 'tv'];

function zuSzene(v) {
    if (!istObjekt(v) || typeof v.id !== 'string' || typeof v.name !== 'string' || !Array.isArray(v.targets)) return null;
    const targets = v.targets.map(zuSzenenZiel).filter((t) => t !== null);
    const icon = SCENE_ICONS.includes(v.icon) ? v.icon : 'home';
    const s = { id: v.id, name: v.name, icon, targets };
    if (typeof v.favorite === 'boolean') s.favorite = v.favorite;
    return s;
}

function parseSzenenJson(roh) {
    const r = parseJsonListe(roh);
    if (r.schwer) return { fehler: r.fehler, schwer: true };
    const werte = r.liste.map(zuSzene).filter((s) => s !== null);
    const uebersprungen = r.liste.length - werte.length;
    return { werte, fehler: uebersprungen > 0 ? `${uebersprungen} Szene(n) uebersprungen (falsches Format)` : null, schwer: false };
}

function zuTrigger(v) {
    if (!istObjekt(v)) return null;
    if (v.kind !== 'time' && v.kind !== 'sunrise' && v.kind !== 'sunset') return null;
    if (typeof v.time !== 'string' || typeof v.offset !== 'number') return null;
    return {
        kind: v.kind,
        time: v.time,
        offset: v.offset,
        earliest: typeof v.earliest === 'string' ? v.earliest : null,
        latest: typeof v.latest === 'string' ? v.latest : null,
    };
}

function zuPlanZiel(v) {
    if (!istObjekt(v)) return null;
    if (v.kind === 'scene' && typeof v.sceneId === 'string') return { kind: 'scene', sceneId: v.sceneId };
    if (v.kind === 'device' && typeof v.key === 'string' && typeof v.closed === 'number') return { kind: 'device', key: v.key, closed: v.closed };
    return null;
}

function zuPlanZiele(v) {
    if (Array.isArray(v.targets)) {
        const liste = v.targets.map(zuPlanZiel).filter((t) => t !== null);
        return liste.length ? liste : null;
    }
    const t = zuPlanZiel(v.target);
    return t ? [t] : null;
}

function zuPlanEintrag(v) {
    if (!istObjekt(v) || typeof v.id !== 'string' || typeof v.enabled !== 'boolean') return null;
    if (!Array.isArray(v.days) || v.days.length !== 7 || !v.days.every((d) => typeof d === 'boolean')) return null;
    const trigger = zuTrigger(v.trigger);
    const targets = zuPlanZiele(v);
    if (!trigger || !targets) return null;
    const out = { id: v.id, days: v.days, trigger, targets, enabled: v.enabled };
    if (v.quiet === true) out.quiet = true;
    if (typeof v.name === 'string' && v.name.trim()) out.name = v.name.trim();
    return out;
}

function parseWochenplanJson(roh) {
    const r = parseJsonListe(roh);
    if (r.schwer) return { fehler: r.fehler, schwer: true };
    const werte = r.liste.map(zuPlanEintrag).filter((e) => e !== null);
    const uebersprungen = r.liste.length - werte.length;
    return { werte, fehler: uebersprungen > 0 ? `${uebersprungen} Eintrag/Eintraege uebersprungen (falsches Format)` : null, schwer: false };
}

const HOLIDAY_MODES = ['sunday', 'normal', 'skip'];

function parseEinstellungenJson(roh) {
    const trimmed = (roh ?? '').trim();
    if (!trimmed) return { werte: Object.assign({}, DEFAULT_SETTINGS), fehler: null, schwer: false };
    let parsed;
    try {
        parsed = JSON.parse(trimmed);
    } catch (e) {
        return { fehler: `Ungueltiges JSON: ${e.message}`, schwer: true };
    }
    if (!istObjekt(parsed)) return { fehler: 'Erwartete ein JSON-Objekt', schwer: true };
    const werte = {
        master: typeof parsed.master === 'boolean' ? parsed.master : DEFAULT_SETTINGS.master,
        pausedTodayDate: typeof parsed.pausedTodayDate === 'string' ? parsed.pausedTodayDate : null,
        holidayMode: HOLIDAY_MODES.includes(parsed.holidayMode) ? parsed.holidayMode : DEFAULT_SETTINGS.holidayMode,
    };
    return { werte, fehler: null, schwer: false };
}

// ── Fehler-Buchhaltung (pro Quelle, siehe oben) ───────────────────────────

function aktualisiereLetzterFehler() {
    const alle = Object.keys(fehlerQuelle).map((k) => fehlerQuelle[k]).filter(Boolean);
    if (!alle.length) { status.letzterFehler = null; return; }
    alle.sort((a, b) => (a.zeit < b.zeit ? 1 : -1));
    status.letzterFehler = alle[0];
}

function setzeQuellenFehler(quelle, meldung) {
    fehlerQuelle[quelle] = { zeit: isoJetzt(), quelle, meldung };
    aktualisiereLetzterFehler();
    const zusatz = quelle === 'Fahrt' ? 'Fahrbefehl fehlgeschlagen' : 'alte gueltige Fassung bleibt aktiv';
    log(`${SKRIPTNAME}: ${quelle}: ${meldung} - ${zusatz}`, 'warn');
}

function loescheQuellenFehler(quelle) {
    if (fehlerQuelle[quelle]) {
        fehlerQuelle[quelle] = null;
        aktualisiereLetzterFehler();
    }
}

// ── Laden der drei Datenpunkte (behaelt bei hartem Fehler die alte Fassung) ─

function rohwertVon(id) {
    if (!existsState(id)) return '';
    const s = getState(id);
    return s && typeof s.val === 'string' ? s.val : '';
}

function ladeSzenen() {
    const r = parseSzenenJson(rohwertVon(`${ROOT}.Szenen`));
    if (r.schwer) { setzeQuellenFehler('Szenen', r.fehler); return; }
    scenes = r.werte;
    if (r.fehler) setzeQuellenFehler('Szenen', r.fehler);
    else loescheQuellenFehler('Szenen');
}

function ladeWochenplan() {
    const r = parseWochenplanJson(rohwertVon(`${ROOT}.Wochenplan`));
    if (r.schwer) { setzeQuellenFehler('Wochenplan', r.fehler); return; }
    entries = r.werte;
    if (r.fehler) setzeQuellenFehler('Wochenplan', r.fehler);
    else loescheQuellenFehler('Wochenplan');
}

function ladeEinstellungen() {
    const r = parseEinstellungenJson(rohwertVon(`${ROOT}.Einstellungen`));
    if (r.schwer) { setzeQuellenFehler('Einstellungen', r.fehler); return; }
    settings = r.werte;
    loescheQuellenFehler('Einstellungen');
}

// ── Kalender (heute + 7 Tage, Punkt 4) ────────────────────────────────────

function kalenderAktualisieren() {
    const heute = heuteMitternachtsanker();
    const heuteFeiertag = istHeuteFeiertag();
    status.feiertage = heuteFeiertag;
    const eintraege = [];
    for (let i = 0; i < 8; i++) {
        const d = addTage(heute, i);
        const sun = sonnenzeitenMinuten(d);
        const name = i === 0 ? (heuteFeiertag.name || (heuteFeiertag.istFeiertag ? feiertagsNameLokal(d) : null)) : feiertagsNameLokal(d);
        const istFeiertag = i === 0 ? heuteFeiertag.istFeiertag : !!name;
        eintraege.push({
            datum: datumStr(d),
            wochentag: WD_SHORT[wochentagVon(d)],
            sonnenaufgang: hhmm(sun.sunrise),
            sonnenuntergang: hhmm(sun.sunset),
            istFeiertag,
            feiertagName: name || null,
            feiertagsQuelle: i === 0 ? heuteFeiertag.quelle : 'lokal berechnet (Baden-Württemberg, wie planModel.ts) - feiertage.0 kennt keine Tage so weit voraus',
        });
    }
    setState(`${ROOT}.Kalender`, JSON.stringify(eintraege), true);
}

// ── Vorschau "als Naechstes" fuer die Kachel (Punkt 8) ────────────────────

function vorkommenAmTag(d, i) {
    const wd = effektiverWochentag(d, i, settings.holidayMode);
    if (wd === null) return [];
    const sun = sonnenzeitenMinuten(d);
    const out = [];
    for (const e of entries) {
        if (!e.enabled || !e.days[wd]) continue;
        const r = triggerMinuten(e.trigger, sun);
        out.push({ min: r.min, geklemmt: r.geklemmt, eintrag: e });
    }
    out.sort((a, b) => a.min - b.min);
    return out;
}

function zielBeschreibung(target) {
    return target.kind === 'scene' ? `Szene "${target.sceneId}"` : `Gerät "${target.key}"`;
}

function naechsteFahrtenAktualisieren() {
    const heute = heuteMitternachtsanker();
    const jetzt = new Date();
    const nowMin = jetzt.getHours() * 60 + jetzt.getMinutes();
    const heuteStr = datumStr(heute);

    let heuteListe = [];
    if (settings.master && settings.pausedTodayDate !== heuteStr) {
        heuteListe = vorkommenAmTag(heute, 0)
            .filter((o) => o.min > nowMin)
            .map((o) => ({ datum: heuteStr, uhrzeit: hhmm(o.min), geklemmt: o.geklemmt, eintragId: o.eintrag.id, ziel: zielBeschreibungEintrag(o.eintrag) }));
    }

    const naechste3 = [];
    if (settings.master) {
        for (let i = 1; i < 8 && naechste3.length < 3; i++) {
            const d = addTage(heute, i);
            for (const o of vorkommenAmTag(d, i)) {
                if (naechste3.length >= 3) break;
                naechste3.push({ datum: datumStr(d), uhrzeit: hhmm(o.min), geklemmt: o.geklemmt, eintragId: o.eintrag.id, ziel: zielBeschreibungEintrag(o.eintrag) });
            }
        }
    }

    status.naechsteFahrten = { heute: heuteListe, naechste3 };
    statusSchreiben();
}

// ── Fahren (Punkt 6/7) - im Trockenlauf NUR protokollieren, NIE setState auf
//    tahoma.1.* (siehe TROCKENLAUF-Check unten, das ist die echte Sperre,
//    nicht nur ein Kommentar) ──────────────────────────────────────────────

function zieleAusTarget(target, quiet) {
    const q = !!quiet;
    if (target.kind === 'device') return [{ key: target.key, closed: target.closed, quiet: q }];
    const scene = scenes.find((s) => s.id === target.sceneId);
    if (!scene) return [];
    // "leise gewinnt": Plan-Eintrag ODER Szenen-Ziel leise (Wirkung erst mit slowPosDp, siehe fahreEinzelgeraet)
    return scene.targets.map((t) => ({ key: t.key, closed: t.closed, slat: t.slat, quiet: q || t.quiet === true }));
}

// Ganzer Plan-Eintrag, gleiche Regel wie planModel.ts::resolveTargets ("Einzeln schlaegt Szene"):
// Szenen in Listenreihenfolge, untere ueberschreibt obere; Einzel-Ziel gewinnt immer, bei zwei Einzel-Zielen
// das untere; fehlende Szene wird uebergangen. Leise = Eintrag quiet ODER gewinnendes Szenen-Ziel quiet
// (wirksam erst mit slowPosDp, siehe fahreEinzelgeraet). Jeder Rollladen genau einmal.
function zieleAusEintrag(eintrag) {
    const q = eintrag.quiet === true;
    const reihe = [];
    const ausSzene = new Map();
    const einzeln = new Map();
    const merke = (k) => { if (!reihe.includes(k)) reihe.push(k); };
    eintrag.targets.forEach((t, i) => {
        if (t.kind === 'device') { merke(t.key); einzeln.set(t.key, { key: t.key, closed: t.closed, quiet: q, von: i }); return; }
        const s = scenes.find((x) => x.id === t.sceneId);
        if (!s) return;
        for (const st of s.targets) { merke(st.key); ausSzene.set(st.key, { key: st.key, closed: st.closed, slat: st.slat, quiet: q || st.quiet === true, von: i }); }
    });
    return reihe.map((k) => einzeln.get(k) || ausSzene.get(k));
}

function szenenVonEintrag(eintrag) {
    return eintrag.targets.filter((t) => t.kind === 'scene').map((t) => t.sceneId);
}

function zielBeschreibungEintrag(eintrag) {
    if (eintrag.name) return `"${eintrag.name}"`;
    const erstes = zielBeschreibung(eintrag.targets[0]);
    const n = eintrag.targets.length - 1;
    return n === 0 ? erstes : `${erstes} + ${n} ${n === 1 ? 'weiteres' : 'weitere'}`;
}

// Warten vor der Lamelle (Fix 20.11.2026, Version 0.4.2): Ein Lamellenbefehl unterbricht beim Raffstore
// die laufende Fahrt. Frueher genuegte ein einziges MovingState=false, um die Lamelle zu schicken. Die
// TaHoma-Box meldet waehrend der Fahrt aber manchmal fuer Sekundenbruchteile "steht" (gemessen
// 20.11.2026 18:57:56 MEZ: true, 93 ms spaeter false, 5 s spaeter wieder true) - beide Raffstores
// blieben so bei 9 % und 18 % stehen. Jetzt gilt die Fahrt erst als beendet, wenn
//   (a) MovingState false ist UND die Box (ack:true, nach dem Senden) die Zielposition +-3 meldet, oder
//   (b) MovingState false ist UND sich weder MovingState noch die Position seit STILLSTAND_MS geaendert
//       haben (Raffstore unterwegs angehalten, z. B. von Hand oder Hindernis), oder
//   (c) timeoutMs abgelaufen ist.
// Es wird dabei nichts bei der Box abgefragt: das Skript liest jede Sekunde nur die Werte, die tahoma.1
// ohnehin etwa alle 5 s schreibt. Rueckgabe: 'am Ziel' | 'steht still' | 'Zeitlimit' | 'ohne MovingState'
// | 'abgebrochen' (landet als wartenBis im Lamellen-Ergebnis von letzte30).
const STILLSTAND_MS = 15000;

function posAmZielGemeldet(geraet, zielPos, tSeit) {
    const s = getState(geraet.posDp);
    return !!s && s.ack === true && s.ts > tSeit && typeof s.val === 'number' && Math.abs(Math.round(s.val) - Math.round(zielPos)) <= 3;
}

async function wartenAufStillstand(geraet, zielPos, tSeit, timeoutMs, lauf) {
    // Nur im Live-Betrieb (TROCKENLAUF=false) tatsaechlich genutzt. Abbruch: kehrt in jedem Takt sofort zurueck.
    const movingDp = geraet.posDp.replace(/states\.core:ClosureState$/, 'states.core:MovingState');
    const start = Date.now();
    while (true) {
        if (abgebrochen(lauf)) return 'abgebrochen';
        if (!existsState(movingDp)) return 'ohne MovingState';
        if (Date.now() - start > timeoutMs) return 'Zeitlimit';
        const moving = getState(movingDp);
        if (!moving || moving.val === false) {
            if (posAmZielGemeldet(geraet, zielPos, tSeit)) return 'am Ziel';
            const pos = getState(geraet.posDp);
            const letzteAenderung = Math.max(tSeit, moving ? moving.lc || 0 : 0, pos ? pos.lc || 0 : 0);
            if (Date.now() - letzteAenderung >= STILLSTAND_MS) return 'steht still';
        }
        await new Promise((r) => setTimeout(r, 1000));
    }
}

// ── Wiederholen bei Verbindungsfehlern (C2) - NUR im Live-Betrieb genutzt.
//    Bis zu VERSUCHE Sendeversuche, je Versuch bis zu REAKTION_MS auf eine
//    Reaktion warten (ack auf dem beschriebenen DP, MovingState oder ack auf
//    dem Istwert-DP), dazwischen PAUSE_MS Pause. ───────────────────────────

const VERSUCHE = 3;
const PAUSE_MS = 2000;
const REAKTION_MS = 15000;

function reaktionVorhanden(dp, movingDp, istDp, t0) {
    const gesendet = getState(dp);
    if (gesendet && gesendet.ack === true && gesendet.ts > t0) return true;
    if (movingDp && existsState(movingDp)) {
        const moving = getState(movingDp);
        if (moving && moving.lc > t0) return true;
    }
    const ist = getState(istDp);
    if (ist && ist.ack === true && ist.ts > t0) return true;
    return false;
}

async function wartetAufReaktion(dp, movingDp, istDp, t0, lauf) {
    const start = Date.now();
    while (Date.now() - start < REAKTION_MS) {
        if (reaktionVorhanden(dp, movingDp, istDp, t0)) return true;
        if (abgebrochen(lauf)) return false;
        await new Promise((r) => setTimeout(r, 1000));
    }
    return reaktionVorhanden(dp, movingDp, istDp, t0);
}

async function sendeMitWiederholung(geraet, dp, wert, istDp, lauf) {
    const movingDp = istDp.replace(/states\.core:(ClosureState|SlateOrientationState)$/, 'states.core:MovingState');
    let letzteMeldung = '';
    for (let n = 1; n <= VERSUCHE; n++) {
        // Abbruch: vor jedem Sendeversuch pruefen, danach wird nichts mehr gesendet
        if (abgebrochen(lauf)) return { ok: false, abgebrochen: true, versuche: n - 1 };
        const verbindung = existsState('tahoma.1.info.connection') ? getState('tahoma.1.info.connection') : null;
        const verbunden = !!(verbindung && verbindung.val === true);
        if (!verbunden) {
            letzteMeldung = 'tahoma.1 getrennt';
        } else {
            try {
                const t0 = Date.now();
                await setStateAsync(dp, wert);
                const reagiert = await wartetAufReaktion(dp, movingDp, istDp, t0, lauf);
                if (reagiert) return { ok: true, versuche: n };
                if (abgebrochen(lauf)) return { ok: false, abgebrochen: true, versuche: n };
                letzteMeldung = 'keine Reaktion';
            } catch (e) {
                letzteMeldung = `Fehler beim Senden: ${e.message}`;
            }
        }
        // Pause zwischen den Versuchen in kurzen Schritten, damit ein Abbruch sofort greift
        if (n < VERSUCHE && (await wartenAbbrechbar(PAUSE_MS, lauf))) return { ok: false, abgebrochen: true, versuche: n };
    }
    return { ok: false, versuche: VERSUCHE, meldung: letzteMeldung };
}

// Direkter Zielwert-Vergleich wie im Rollladen-Popup (ShutterSheet.tsx):
// nicht (protokollieren als) schreiben, wenn der Ist-Wert schon (±3) am Ziel
// liegt - sonst haenge der Datenpunkt dauerhaft auf ack:false, siehe Auftrag.
// "Leise fahren" (ziel.quiet + Geraet hat slowPosDp): Position geht auf den
// slow-Zieldatenpunkt statt auf posDp - die Pruefung "bereits am Ziel" liest
// trotzdem weiter geraet.posDp, weil das der einzige Istwert ist.
// Ergebnis eines Geraets, bei dem der Abbruch vor oder waehrend der Fahrt griff.
function abgebrochenErgebnis(geraet, ziel, ist) {
    const hatLamelle = !!geraet.slatDp && typeof ziel.slat === 'number';
    return {
        position: { aktion: 'position', ziel: ziel.closed, ist, ergebnis: 'abgebrochen' },
        lamelle: hatLamelle ? { aktion: 'lamelle', ziel: ziel.slat, ist: null, ergebnis: 'abgebrochen' } : null,
    };
}

async function fahreEinzelgeraet(ziel, lauf) {
    const geraet = GERAETE[ziel.key];
    if (!geraet) return { key: ziel.key, fehler: 'unbekanntes Geraet (nicht in GERAETE-Tabelle)' };
    if (abgebrochen(lauf)) {
        const a = abgebrochenErgebnis(geraet, ziel, null);
        return { key: ziel.key, position: a.position, lamelle: a.lamelle };
    }

    const leise = ziel.quiet && !!geraet.slowPosDp;
    const posZielDp = leise ? geraet.slowPosDp : geraet.posDp;

    // Fahrentscheidung STRENG nur mit dem aktuellen ack:true-Wert (wie vor Feature 32). Der Merker letzterAck dient
    // ausschliesslich dem Protokoll (ist) und fliesst nie in posAmZiel/slatAmZiel ein.
    const posState = getState(geraet.posDp);
    const istPosStreng = posState && posState.ack ? posState.val : null;
    const posAmZiel = istPosStreng !== null && Math.abs(Math.round(istPosStreng) - Math.round(ziel.closed)) <= 3;
    const istPos = istPosStreng !== null ? istPosStreng : ackWert(geraet.posDp);

    let posErgebnis;
    let posGesendet = false;
    let posGesendetSeit = 0;
    if (posAmZiel) {
        posErgebnis = { aktion: 'position', ziel: ziel.closed, ist: istPos, ergebnis: 'bereits am Ziel', leise, dp: posZielDp };
    } else if (TROCKENLAUF) {
        // simulierte Fahrzeit, in der ein Abbruch greifen kann (gesendet wird nie etwas)
        const abbruch = await wartenAbbrechbar(TROCKENLAUF_FAHRZEIT_MS, lauf);
        const text = abbruch ? 'abgebrochen' : leise ? 'würde leise fahren (Trockenlauf)' : 'würde fahren (Trockenlauf)';
        posErgebnis = { aktion: 'position', ziel: ziel.closed, ist: istPos, ergebnis: text, leise, dp: posZielDp };
    } else {
        posGesendetSeit = Date.now();
        sitzungBelegen(lauf, ziel.key);
        const r = await sendeMitWiederholung(geraet, posZielDp, ziel.closed, geraet.posDp, lauf);
        if (r.abgebrochen) {
            // Abbruch ist kein Fehler: kein setzeQuellenFehler
            posErgebnis = { aktion: 'position', ziel: ziel.closed, ist: istPos, ergebnis: 'abgebrochen', leise, dp: posZielDp };
        } else if (r.ok) {
            posGesendet = true;
            posErgebnis = { aktion: 'position', ziel: ziel.closed, ist: istPos, ergebnis: `gesendet (Versuch ${r.versuche})`, leise, dp: posZielDp };
            loescheQuellenFehler('Fahrt');
        } else {
            posErgebnis = { aktion: 'position', ziel: ziel.closed, ist: istPos, ergebnis: `fehlgeschlagen nach 3 Versuchen: ${r.meldung}`, leise, dp: posZielDp };
            setzeQuellenFehler('Fahrt', `${ziel.key}: ${r.meldung}`);
        }
    }

    let wartenBis = null;
    if (posGesendet && geraet.slatDp && typeof ziel.slat === 'number') {
        wartenBis = await wartenAufStillstand(geraet, ziel.closed, posGesendetSeit, 90000, lauf);
    }

    let lamelleErgebnis = null;
    if (geraet.slatDp && typeof ziel.slat === 'number') {
        const slatState = getState(geraet.slatDp);
        const istSlatStreng = slatState && slatState.ack ? slatState.val : null;
        const slatAmZiel = istSlatStreng !== null && Math.abs(Math.round(istSlatStreng) - Math.round(ziel.slat)) <= 3;
        const istSlat = istSlatStreng !== null ? istSlatStreng : ackWert(geraet.slatDp);
        if (abgebrochen(lauf)) {
            // Abbruch vor dem Lamellenbefehl: nichts mehr senden
            lamelleErgebnis = { aktion: 'lamelle', ziel: ziel.slat, ist: istSlat, ergebnis: 'abgebrochen' };
        } else if (slatAmZiel) {
            lamelleErgebnis = { aktion: 'lamelle', ziel: ziel.slat, ist: istSlat, ergebnis: 'bereits am Ziel' };
        } else if (TROCKENLAUF) {
            const abbruch = await wartenAbbrechbar(TROCKENLAUF_FAHRZEIT_MS, lauf);
            lamelleErgebnis = { aktion: 'lamelle', ziel: ziel.slat, ist: istSlat, ergebnis: abbruch ? 'abgebrochen' : 'würde fahren (Trockenlauf)' };
        } else {
            sitzungBelegen(lauf, ziel.key);
            const r = await sendeMitWiederholung(geraet, geraet.slatDp, ziel.slat, geraet.slatDp, lauf);
            if (r.abgebrochen) {
                lamelleErgebnis = { aktion: 'lamelle', ziel: ziel.slat, ist: istSlat, ergebnis: 'abgebrochen' };
            } else if (r.ok) {
                lamelleErgebnis = { aktion: 'lamelle', ziel: ziel.slat, ist: istSlat, ergebnis: `gesendet (Versuch ${r.versuche})` };
                if (wartenBis) lamelleErgebnis.wartenBis = wartenBis;
                loescheQuellenFehler('Fahrt');
            } else {
                lamelleErgebnis = { aktion: 'lamelle', ziel: ziel.slat, ist: istSlat, ergebnis: `fehlgeschlagen nach 3 Versuchen: ${r.meldung}` };
                setzeQuellenFehler('Fahrt', `${ziel.key}: ${r.meldung}`);
            }
        }
    }

    return { key: ziel.key, position: posErgebnis, lamelle: lamelleErgebnis };
}

// Alle Ziele einer Szene gleichzeitig senden, ohne Versatz. Verlorene Befehle
// fängt sendeMitWiederholung je Gerät ab (Bestätigung prüfen, bis zu 3 Versuche,
// danach Fehlermeldung über setzeQuellenFehler).
async function fahreZiele(ziele, lauf) {
    return Promise.all(ziele.map((ziel) => fahreEinzelgeraet(ziel, lauf)));
}

// quelle: 'plan' (Minutentakt) oder 'befehl' (Sofort-Befehl); nur fuer den Lauf-Eintrag und das Log.
async function fuehreZieleAus(auslöser, szenen, zieleFn, callback, quelle) {
    const lauf = neuerLauf(szenen, quelle);
    try {
        const ziele = zieleFn();
        if (!ziele.length) {
            const eintrag = { zeit: isoJetzt(), auslöser, ziele: [], hinweis: 'Keine Ziel-Geräte (Szenen leer oder unbekannt)', trockenlauf: TROCKENLAUF };
            if (abgebrochen(lauf)) eintrag.abgebrochen = true;
            fahrtHinzufuegen(eintrag, quelle);
            statusSchreiben();
            if (callback) callback(eintrag);
            return eintrag;
        }
        const ergebnisse = await fahreZiele(ziele, lauf);
        const eintrag = { zeit: isoJetzt(), auslöser, ziele: ergebnisse, trockenlauf: TROCKENLAUF };
        if (abgebrochen(lauf)) eintrag.abgebrochen = true;
        fahrtHinzufuegen(eintrag, quelle);
        statusSchreiben();
        if (callback) callback(eintrag);
        return eintrag;
    } finally {
        sitzungFreigeben(lauf);
        laufBeenden(lauf);
    }
}

function fuehreAus(auslöser, target, callback, quiet = false, quelle = 'plan') {
    return fuehreZieleAus(auslöser, target.kind === 'scene' ? [target.sceneId] : [], () => zieleAusTarget(target, quiet), callback, quelle);
}

// Ein ganzer Plan-Eintrag (ein oder mehrere Ziele), siehe zieleAusEintrag.
function fuehreEintragAus(eintrag, callback) {
    return fuehreZieleAus(`Plan ${eintrag.id} → ${zielBeschreibungEintrag(eintrag)}`, szenenVonEintrag(eintrag), () => zieleAusEintrag(eintrag), callback, 'plan');
}

// ── Beobachtung je Rollladen (Feature 32): Einzelbefehle der App und Fahrten von aussen ──
// Nur lesend (auch im Trockenlauf). Je Rollladen gibt es hoechstens eine offene Sitzung:
//   'skript' = das Skript faehrt selbst (erzeugt beim Abschluss keinen Eintrag, der Lauf steht schon in fahrten),
//   'app'    = Einzelbefehl der App (ack:false-Schreibvorgang mit from in APP_FROM),
//   'aussen' = Bewegung ohne eigenen oder App-Befehl (Wandschalter, Fernbedienung ...).

const APP_FROM = ['system.adapter.web.0'];
const BEOBACHTUNG_TAKT_MS = 1000;
const BEOBACHTUNG_RUHE_MS = 15000;
const BEOBACHTUNG_MAX_MS = 180000;
const APP_REAKTION_MS = 20000;
const ANLAUF_SPERRE_MS = 60000;
// Harte Obergrenze fuer eine Skript-Sitzung (gegen haengende Sitzungen); ein Raffstore-Lauf dauert ~200 s
const SKRIPT_MAX_MS = 600000;
// Geraete ohne MovingState melden die Position nur etwa alle 20 s: laengere Ruhezeit, sonst wird eine Fahrt zerteilt
const BEOBACHTUNG_RUHE_OHNE_MOVING_MS = 45000;
let anlaufZeit = 0;

// DP-ID -> { key, art }. Befehle der App: up/down/stop/pos/slow/slat; Beobachtung: pos/moving/slat.
const befehlsDps = {};
const beobachtDps = {};
const geraeteInfo = {};
for (const key of Object.keys(GERAETE)) {
    const g = GERAETE[key];
    const basis = g.posDp.replace(/states\.core:ClosureState$/, '');
    const info = { key, posDp: g.posDp, slatDp: g.slatDp || null, movingDp: `${basis}states.core:MovingState` };
    geraeteInfo[key] = info;
    befehlsDps[`${basis}commands.up`] = { key, art: 'up' };
    befehlsDps[`${basis}commands.down`] = { key, art: 'down' };
    befehlsDps[`${basis}commands.stop`] = { key, art: 'stop' };
    befehlsDps[g.posDp] = { key, art: 'pos' };
    if (g.slowPosDp) befehlsDps[g.slowPosDp] = { key, art: 'slow' };
    if (g.slatDp) befehlsDps[g.slatDp] = { key, art: 'slat' };
    beobachtDps[g.posDp] = { key, art: 'pos' };
    beobachtDps[info.movingDp] = { key, art: 'moving' };
    if (g.slatDp) beobachtDps[g.slatDp] = { key, art: 'slat' };
}

const sitzungen = new Map();
let beobachtungLaeuft = false;

// Letzter bestaetigter (ack:true) Zahlenwert. Liegt auf dem DP gerade ein unbestaetigter Befehl (obj.id === dp),
// gilt der vorherige bestaetigte Wert aus obj.oldState.
// Liegt kein bestaetigter Wert an (z. B. ein unquittierter Befehl, weil der Rollladen schon am Ziel war und die Box
// nichts zurueckmeldet), gilt der zuletzt bestaetigte Wert aus dem Merker letzterAck.
const letzterAck = new Map();

function ackMerken(dp, wert) {
    if (typeof wert === 'number') letzterAck.set(dp, wert);
}

function ackWert(dp, obj) {
    if (obj && obj.id === dp) {
        const o = obj.oldState;
        if (o && o.ack === true && typeof o.val === 'number') return o.val;
        return letzterAck.has(dp) ? letzterAck.get(dp) : null;
    }
    const s = getState(dp);
    if (s && s.ack === true && typeof s.val === 'number') {
        letzterAck.set(dp, s.val);
        return s.val;
    }
    return letzterAck.has(dp) ? letzterAck.get(dp) : null;
}

function sitzungNeu(key, art, obj) {
    const g = geraeteInfo[key];
    const jetzt = Date.now();
    const s = {
        art,
        key,
        startZeit: jetzt,
        startPos: ackWert(g.posDp, obj),
        startSlat: g.slatDp ? ackWert(g.slatDp, obj) : null,
        befohlen: null,
        befohlenSlat: null,
        stopp: false,
        bewegt: false,
        ende: false,
        zaehler: 0,
        letzteAenderung: jetzt,
    };
    sitzungen.set(key, s);
    beobachtungStarten();
    return s;
}

// Skriptlauf belegt den Rollladen (vor dem ersten Sendeversuch); lauf.belegt merkt sich, was dieser Lauf freigeben muss.
function sitzungBelegen(lauf, key) {
    if (!lauf || !geraeteInfo[key]) return;
    if (!lauf.belegt) lauf.belegt = [];
    if (lauf.belegt.includes(key)) return;
    lauf.belegt.push(key);
    const alt = sitzungen.get(key);
    if (alt && alt.art === 'skript') {
        alt.zaehler++;
        alt.ende = false;
        return;
    }
    if (alt) {
        sitzungen.delete(key);
        sitzungAbschliessen(alt);
    }
    sitzungNeu(key, 'skript', null).zaehler = 1;
}

function sitzungFreigeben(lauf) {
    if (!lauf || !lauf.belegt) return;
    for (const key of lauf.belegt) {
        const s = sitzungen.get(key);
        if (s && s.art === 'skript' && --s.zaehler <= 0) {
            s.ende = true;
            s.endeZeit = Date.now();
            s.letzteAenderung = s.endeZeit;
        }
    }
    lauf.belegt = [];
}

function beobachtungStarten() {
    if (beobachtungLaeuft) return;
    beobachtungLaeuft = true;
    setTimeout(beobachtungsTakt, BEOBACHTUNG_TAKT_MS);
}

// setTimeout-Kette statt setInterval, laeuft nur solange Sitzungen offen sind
function beobachtungsTakt() {
    beobachtungLaeuft = false;
    try {
        const jetzt = Date.now();
        for (const s of Array.from(sitzungen.values())) {
            if (!sitzungFertig(s, jetzt)) continue;
            sitzungen.delete(s.key);
            if (s.art !== 'skript') sitzungAbschliessen(s);
        }
    } catch (e) {
        log(`${SKRIPTNAME}: Beobachtung: ${e.message}`, 'warn');
    }
    if (sitzungen.size) beobachtungStarten();
}

function sitzungFertig(s, jetzt) {
    if (s.art === 'skript') {
        // Die Hoechstdauer zaehlt erst ab dem Ende des Skriptlaufs, nicht ab dem Start
        if (jetzt - s.startZeit >= SKRIPT_MAX_MS) return true;
        if (!s.ende) return false;
        if (jetzt - (s.endeZeit || s.startZeit) >= BEOBACHTUNG_MAX_MS) return true;
    } else if (jetzt - s.startZeit >= BEOBACHTUNG_MAX_MS) return true;
    if (s.art === 'app' && !s.bewegt && jetzt - s.startZeit < APP_REAKTION_MS) return false;
    const g = geraeteInfo[s.key];
    const moving = existsState(g.movingDp) ? getState(g.movingDp) : null;
    if (moving && moving.val === true) return false;
    const pos = getState(g.posDp);
    const letzte = Math.max(s.letzteAenderung, moving ? moving.lc || 0 : 0, pos ? pos.lc || 0 : 0);
    const ruhe = moving ? BEOBACHTUNG_RUHE_MS : BEOBACHTUNG_RUHE_OHNE_MOVING_MS;
    return jetzt - letzte >= ruhe;
}

// Ergebnis fuer Position oder Lamelle; null = nichts zu melden.
function beobachtungErgebnis(s, start, ende, befohlen) {
    const app = s.art === 'app';
    const netto = start !== null && ende !== null ? Math.abs(ende - start) : 0;
    if (netto >= 3) {
        if (s.stopp) return 'angehalten (App)';
        return app ? 'gefahren (App)' : 'gefahren (von außen erkannt)';
    }
    if (!app || befohlen === null) return null;
    if (start !== null && Math.abs(befohlen - start) <= 3) return 'bereits am Ziel';
    if (!s.bewegt && !s.stopp) return 'fehlgeschlagen: keine Bewegung erkannt';
    return null;
}

function sitzungAbschliessen(s) {
    const g = geraeteInfo[s.key];
    const endPos = ackWert(g.posDp);
    const endSlat = g.slatDp ? ackWert(g.slatDp) : null;
    const pErg = beobachtungErgebnis(s, s.startPos, endPos, s.befohlen);
    const lErg = g.slatDp ? beobachtungErgebnis(s, s.startSlat, endSlat, s.befohlenSlat) : null;
    if (!pErg && !lErg) return;
    const fehl = (e) => typeof e === 'string' && /^fehlgeschlagen/.test(e);
    // Hat sich nur die Lamelle bewegt, steht die Position still: ist = ziel = bekannter Wert
    const bekannt = endPos !== null ? endPos : s.startPos;
    const position = {
        aktion: 'position',
        ziel: fehl(pErg) ? s.befohlen : pErg ? endPos : bekannt,
        ist: pErg ? s.startPos : bekannt,
        ergebnis: pErg || 'bereits am Ziel',
    };
    if (s.befohlen !== null) position.befohlen = s.befohlen;
    const lamelle = lErg
        ? { aktion: 'lamelle', ziel: fehl(lErg) ? s.befohlenSlat : endSlat, ist: s.startSlat, ergebnis: lErg }
        : null;
    const app = s.art === 'app';
    const eintrag = {
        zeit: new Date(s.startZeit).toISOString(),
        auslöser: `${app ? 'Einzeln App' : 'Von außen'} → Gerät "${s.key}"`,
        dauerS: Math.max(0, Math.round((s.letzteAenderung - s.startZeit) / 1000)),
        ziele: [{ key: s.key, position, lamelle }],
        trockenlauf: TROCKENLAUF,
    };
    fahrtHinzufuegen(eintrag, app ? 'app' : 'aussen');
    statusSchreiben();
}

// Einzelbefehl der App (ack:false) auf einen Befehls-DP
function appBefehl(obj) {
    if (!obj || !obj.state || !APP_FROM.includes(obj.state.from)) return;
    const info = befehlsDps[obj.id];
    if (!info) return;
    let s = sitzungen.get(info.key);
    if (s && s.art === 'skript') return;
    if (s && s.art === 'aussen' && info.art === 'stop') {
        // Stopp in der App mitten in einer Fahrt von aussen: die Fahrt bleibt eine Fahrt, nur "angehalten"
        s.stopp = true;
        s.letzteAenderung = Date.now();
        return;
    }
    if (s && s.art === 'aussen') {
        sitzungen.delete(info.key);
        sitzungAbschliessen(s);
        s = null;
    }
    if (!s && info.art === 'stop') return;
    const val = Number(obj.state.val);
    if ((info.art === 'pos' || info.art === 'slow' || info.art === 'slat') && !isFinite(val)) return;
    if (!s) s = sitzungNeu(info.key, 'app', obj);
    s.letzteAenderung = Date.now();
    if (info.art === 'up') s.befohlen = 0;
    else if (info.art === 'down') s.befohlen = 100;
    else if (info.art === 'pos' || info.art === 'slow') s.befohlen = val;
    else if (info.art === 'slat') s.befohlenSlat = val;
    else if (info.art === 'stop') s.stopp = true;
}

// Aenderung von Position, MovingState oder Lamelle (ack:true)
function bewegungEreignis(obj) {
    const info = obj && obj.state ? beobachtDps[obj.id] : null;
    if (!info) return;
    const jetzt = Date.now();
    if (info.art !== 'moving') ackMerken(obj.id, obj.state.val);
    const s = sitzungen.get(info.key);
    if (s) {
        s.letzteAenderung = jetzt;
        if (info.art !== 'moving' || obj.state.val === true) s.bewegt = true;
        return;
    }
    if (jetzt - anlaufZeit < ANLAUF_SPERRE_MS) return;
    const verbindung = getState('tahoma.1.info.connection');
    if (verbindung && verbindung.lc && jetzt - verbindung.lc < ANLAUF_SPERRE_MS) return;
    const alt = obj.oldState;
    if (info.art === 'pos') {
        if (!alt || alt.ack !== true || typeof alt.val !== 'number' || typeof obj.state.val !== 'number') return;
        if (Math.abs(obj.state.val - alt.val) < 1) return;
        const neu = sitzungNeu(info.key, 'aussen', null);
        neu.startPos = alt.val;
        neu.bewegt = true;
    } else if (info.art === 'slat') {
        // Lamelle am Wandschalter ohne Fahrt: keine Position- oder MovingState-Meldung
        if (!alt || alt.ack !== true || typeof alt.val !== 'number' || typeof obj.state.val !== 'number') return;
        if (Math.abs(obj.state.val - alt.val) < 1) return;
        const neu = sitzungNeu(info.key, 'aussen', null);
        neu.startSlat = alt.val;
        neu.bewegt = true;
    } else if (info.art === 'moving') {
        if (obj.state.val !== true) return;
        sitzungNeu(info.key, 'aussen', null).bewegt = true;
    }
}

function beobachtungAnmelden() {
    for (const id of Object.keys(beobachtDps)) {
        if (beobachtDps[id].art !== 'moving') ackWert(id);
    }
    on({ id: Object.keys(befehlsDps), ack: false }, appBefehl);
    const ids = (art) => Object.keys(beobachtDps).filter((id) => beobachtDps[id].art === art);
    for (const art of ['pos', 'moving', 'slat']) {
        const liste = ids(art);
        if (liste.length) on({ id: liste, ack: true, change: 'ne' }, bewegungEreignis);
    }
}

// ── Minuetlicher Takt (Punkt 5) ────────────────────────────────────────────

function minuetlicherTakt() {
    naechsteFahrtenAktualisieren();

    const heute = heuteMitternachtsanker();
    const heuteStr = datumStr(heute);
    const wd = effektiverWochentag(heute, 0, settings.holidayMode);
    if (wd === null) return; // Feiertagsmodus 'skip': heute faehrt gar nichts
    if (!settings.master) return;
    if (settings.pausedTodayDate === heuteStr) return;

    const jetzt = new Date();
    const nowMin = jetzt.getHours() * 60 + jetzt.getMinutes();
    const sun = sonnenzeitenMinuten(heute);

    for (const entry of entries) {
        if (!entry.enabled || !entry.days[wd]) continue;
        const r = triggerMinuten(entry.trigger, sun);
        if (r.min !== nowMin) continue;

        const merkerId = `${entry.id}@${heuteStr}@${r.min}`;
        if (heuteAusgefuehrt[merkerId]) continue;
        heuteAusgefuehrt[merkerId] = true;

        fuehreEintragAus(entry, () => naechsteFahrtenAktualisieren());
    }
}

// ── Sofort-Befehl (Punkt 7) - UNABHAENGIG vom Hauptschalter (S4-Entscheidung
//    Sascha) ─────────────────────────────────────────────────────────────

function sofortBefehl(obj) {
    const wert = obj.state.val;
    const befehl = befehlLesen(wert);

    if (!befehl) {
        log(`${SKRIPTNAME}: Befehl ohne gueltige sceneId ignoriert: ${JSON.stringify(wert)}`, 'warn');
        setState(`${ROOT}.Befehl`, wert, true);
        return;
    }

    if (befehl.abort) {
        // Abbruch: SOFORT bestaetigen und protokollieren, die laufenden Laeufe der Szene merken sich den Abbruch
        const getroffen = laeufeAbbrechen(befehl.abort);
        const n = getroffen.length;
        setState(`${ROOT}.Befehl`, wert, true);
        const eintrag = {
            zeit: isoJetzt(),
            auslöser: `Abbruch → Szene "${befehl.abort}"`,
            ziele: [],
            laeufe: n,
            hinweis: `${n} ${n === 1 ? 'Lauf' : 'Läufe'} getroffen`,
            trockenlauf: TROCKENLAUF,
        };
        fahrtHinzufuegen(eintrag, 'abbruch');
        statusSchreiben();
        log(
            `${SKRIPTNAME}: Abbruch der Szene "${befehl.abort}": ${eintrag.hinweis}${n ? ` (Quelle: ${getroffen.map((l) => l.quelle).join(', ')})` : ''}`,
            'info',
        );
        return;
    }

    // quiet=false gilt nur fuer den Plan-Eintrag; leise Szenen-Ziele kommen ueber zieleAusTarget (Szenen-quiet gilt auch hier)
    fuehreAus(`Sofort-Befehl → Szene "${befehl.sceneId}"`, { kind: 'scene', sceneId: befehl.sceneId }, () => {
        // Nur bestaetigen, wenn .Befehl noch diesen Wert traegt: ein Abbruch dazwischen steht dort mit
        // ack:true und darf nicht von der spaeten Bestaetigung der Szene ueberschrieben werden.
        const aktuell = getState(`${ROOT}.Befehl`);
        if (aktuell && aktuell.val === wert) setState(`${ROOT}.Befehl`, wert, true);
    }, false, 'befehl');
}

// ── Datenpunkte anlegen (idempotent) ──────────────────────────────────────

async function sicherstellenObjekte() {
    const ordnerName = TROCKENLAUF ? 'Rolllaeden-Planer (Dev/Trockenlauf)' : 'Rolllaeden-Planer';
    if (!existsObject(ROOT)) {
        await setObjectAsync(ROOT, { type: 'folder', common: { name: ordnerName }, native: {} });
    } else {
        await extendObjectAsync(ROOT, { common: { name: ordnerName } });
    }
    const anlegen = [
        { id: `${ROOT}.Szenen`, wert: '[]', common: { name: 'Szenen', type: 'string', role: 'json', read: true, write: true, desc: 'Scene[] als JSON, siehe planModel.ts' } },
        { id: `${ROOT}.Wochenplan`, wert: '[]', common: { name: 'Wochenplan', type: 'string', role: 'json', read: true, write: true, desc: 'PlanEntry[] als JSON, siehe planModel.ts' } },
        { id: `${ROOT}.Einstellungen`, wert: JSON.stringify(DEFAULT_SETTINGS), common: { name: 'Einstellungen', type: 'string', role: 'json', read: true, write: true, desc: 'Settings als JSON (master/pausedTodayDate/holidayMode)' } },
        { id: `${ROOT}.Befehl`, wert: '', common: { name: 'Befehl', type: 'string', role: 'json', read: true, write: true, desc: 'Sofort-Befehl: sceneId als String oder {"sceneId":"..."} = fahren, {"abort":"<sceneId>"} = abbrechen' } },
        { id: `${ROOT}.Status`, wert: JSON.stringify(status), common: { name: 'Status', type: 'string', role: 'json', read: true, write: false, desc: 'Protokoll/Vorschau als JSON, siehe Skriptkopf' } },
        { id: `${ROOT}.Fahrten`, wert: '[]', common: { name: 'Fahrten', type: 'string', role: 'json', read: true, write: false, desc: 'Fahrten der letzten 7 Tage (JSON-Array), siehe Skriptkopf' } },
        { id: `${ROOT}.Kalender`, wert: '[]', common: { name: 'Kalender', type: 'string', role: 'json', read: true, write: false, desc: 'Heute + 7 Tage: Sonnenzeiten, Feiertag' } },
    ];
    for (const a of anlegen) {
        if (!existsState(a.id)) await createStateAsync(a.id, a.wert, a.common);
    }
}

function statusSchreiben() {
    setState(`${ROOT}.Status`, JSON.stringify(status), true);
}

// ── Start ──────────────────────────────────────────────────────────────────
// sicherstellenObjekte() muss ABGEWARTET werden, bevor irgendetwas auf ROOT.*
// liest/schreibt (Race Condition C1): sonst kann kalenderAktualisieren() per
// setState auf .Kalender schreiben, bevor das Objekt beim allerersten Start
// ueberhaupt existiert. Deshalb Abos/Zeitplaene erst NACH dem await anmelden.

(async () => {
    try {
        await sicherstellenObjekte();
        status.läuftSeit = isoJetzt();
        status.version = VERSION;
        status.trockenlauf = TROCKENLAUF;
        anlaufZeit = Date.now();

        fahrtenLaden();
        ladeSzenen();
        ladeWochenplan();
        ladeEinstellungen();
        kalenderAktualisieren();
        naechsteFahrtenAktualisieren();
        statusSchreiben();

        on({ id: `${ROOT}.Szenen`, change: 'ne' }, () => { ladeSzenen(); naechsteFahrtenAktualisieren(); statusSchreiben(); });
        on({ id: `${ROOT}.Wochenplan`, change: 'ne' }, () => { ladeWochenplan(); naechsteFahrtenAktualisieren(); statusSchreiben(); });
        on({ id: `${ROOT}.Einstellungen`, change: 'ne' }, () => { ladeEinstellungen(); naechsteFahrtenAktualisieren(); statusSchreiben(); });
        on({ id: `${ROOT}.Befehl`, ack: false }, sofortBefehl);

        schedule('* * * * *', minuetlicherTakt);
        schedule('5 0 * * *', kalenderAktualisieren);
        schedule('6 0 * * *', () => {
            fahrten = fahrtenKappen(fahrten, new Date());
            status.letzte30 = fahrten.slice(0, 30);
            fahrtenSpeichern();
            statusSchreiben();
        });
        beobachtungAnmelden();

        log(`${SKRIPTNAME}: gestartet (Version ${VERSION}, Trockenlauf=${TROCKENLAUF})`, 'info');
    } catch (e) {
        log(`${SKRIPTNAME}: Start fehlgeschlagen (${e.message})`, 'error');
    }
})();
