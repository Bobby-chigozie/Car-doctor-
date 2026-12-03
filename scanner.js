'use strict';
try { window.acdFlags && (window.acdFlags.scan = 1); } catch (e) { /* ignore */ }
/* Bobby Car Doctor — scanner.js
   Android app only. Talks to a Bluetooth OBD-II adapter through the native ObdBluetooth plugin
   (ObdBluetoothPlugin.java): scan codes, clear codes (always asks first), live battery voltage
   (shown at the top right), live data, VIN, emissions readiness and freeze-frame.
   Everything here only READS from the car, except "Clear codes", which asks for confirmation.
   In a normal web browser it only shows a short note. */
(function () {
  const isNative = !!(window.Capacitor && typeof Capacitor.isNativePlatform === 'function' && Capacitor.isNativePlatform());
  let demoParam = false; try { demoParam = new URLSearchParams(location.search).get('demo') === '1'; } catch (e) { /* ignore */ }
  if (!isNative && !demoParam) return;   // browser / editor: nothing to show (open with ?demo=1 to preview the demo)
  const scanMount = document.getElementById('scanMount'), liveMount = document.getElementById('liveMount');
  if (!scanMount || !liveMount) return;
  const card = document.createElement('div');
  card.id = 'scanCard';
  scanMount.appendChild(card);

  card.innerHTML =
    '<div class="row-between"><span class="conn-pill off" id="connPill">Not connected</span></div>' +
    '<p class="muted small" style="margin:0 0 10px">Works with standard <b>ELM327</b> Bluetooth adapters. Launch, GOLO and DiagZone adapters are not supported.</p>' +
    '<div class="steps-card" id="connSteps">' +
      '<div class="step-row"><span class="step-label">🔌 Adapter connected</span><span class="step-badge off" id="stepAdapter">Not connected</span></div>' +
      '<div class="step-row"><span class="step-label">📶 Adapter responding</span><span class="step-badge off" id="stepResponding">Not checked</span></div>' +
      '<div class="step-row"><span class="step-label">🚗 Vehicle ECU communication</span><span class="step-badge off" id="stepEcu">Not established</span></div>' +
      '<div class="step-row"><span class="step-label">📈 Live-data PIDs supported</span><span class="step-badge off" id="stepPids">Not checked</span></div>' +
    '</div>' +
    '<div class="field"><label for="adapterSel">Bluetooth adapter</label><select id="adapterSel"><option value="">Looking for devices…</option></select></div>' +
    '<div class="actions"><button class="primary" id="scanBtn" type="button">Scan car</button><button class="secondary" id="connectBtn" type="button">Connect</button></div>' +
    '<div class="actions" style="margin-top:9px"><button class="secondary" id="findBtn" type="button">Find adapter</button><button class="secondary" id="clearCodesBtn" type="button">Clear codes</button></div>' +
    '<div class="actions" id="continueWrap" style="margin-top:9px" hidden><button class="primary" data-nav="diagnose" type="button">✅ Connected — go to Diagnose →</button></div>' +
    '<div class="actions" style="margin-top:9px"><button class="secondary" id="demoBtn" type="button">🎬 Demo mode: off</button></div>' +
    '<p id="scanStatus" class="hint" role="status">Plug in the adapter, turn the ignition ON, then tap Connect.</p>' +
    '<details class="compact-details"><summary>More tools</summary><div class="actions"><button class="secondary" id="testBtn" type="button">Test adapter</button><button class="secondary" id="refreshBtn" type="button">Refresh list</button></div>' +
      '<div class="actions" style="margin-top:9px"><button class="secondary" id="moduleScanBtn" type="button">🧪 Module scan (experimental)</button></div>' +
      '<p class="muted small" style="margin:6px 0 0">Research tool — looks for OTHER modules on the car (ABS, airbag, steering, body), not just the engine. Works on most CAN cars (2008+), any make. Read-only, never clears or changes anything. Takes about a minute.</p>' +
      '<pre id="moduleScanLog" class="small logbox" hidden></pre>' +
      '<div class="actions" id="moduleScanShareWrap" style="margin-top:9px" hidden><button class="secondary" id="moduleScanShareBtn" type="button">Share results</button></div>' +
      '<div class="actions" style="margin-top:9px"><button class="secondary" id="deepScanBtn" type="button">🔬 Deep scan (extended)</button><button class="secondary" id="deepScanStopBtn" type="button" hidden>🛑 Stop</button></div>' +
      '<p class="muted small" style="margin:6px 0 0">If Module scan above found nothing extra, try this. It checks all 256 possible module addresses instead of just the standard 8 — many cars put ABS/airbag/body modules outside the standard range. Read-only, same safety rules. Takes several minutes; you can stop it any time.</p>' +
      '<pre id="deepScanLog" class="small logbox" hidden></pre>' +
      '<div class="actions" id="deepScanShareWrap" style="margin-top:9px" hidden><button class="secondary" id="deepScanShareBtn" type="button">Share results</button></div>' +
    '</details>' +
    '<pre id="scanLog" class="small logbox" hidden></pre>';

  // ---------- Live panel: battery, live data, vehicle info ----------
  const live = document.createElement('div');
  live.id = 'livePanel';
  live.innerHTML =
        '<div class="vbox"><div class="vbig"><b id="vBig">—</b><span> V</span></div><div class="vmeta"><strong id="vState">Not connected</strong><span id="vTrend" class="small muted"></span><span id="vMinMax" class="small muted"></span></div></div>' +
    '<svg id="vSpark" class="vspark" viewBox="0 0 300 60" preserveAspectRatio="none" aria-label="Voltage graph"><polyline id="vLine" fill="none" stroke="#35c8ff" stroke-width="2" points=""/></svg>' +
    '<div class="actions"><button class="secondary" id="vFastBtn" type="button">Fast mode: off</button><button class="secondary" id="vSaveBtn" type="button">Save test</button><button class="secondary" id="vCopyBtn" type="button">Copy readings</button><button class="secondary" id="vResetBtn" type="button">Reset</button></div>' +
    '<div id="vList" class="vlist"></div>' +
    '<details class="compact-details"><summary>How to read the voltage</summary><p class="muted small">General guide for a 12 V car battery. Exact values vary by car, battery age and temperature.<br>• Engine off, ignition on: about 12.4–12.9 V is healthy. Below about 12.0 V is weak.<br>• Engine running: about 13.2–14.8 V means the alternator is charging. Below about 13.0 V, check the alternator, belt and connections. Above about 15.0 V is overcharging.<br>• Cranking: use Fast mode and watch the lowest value. A big drop (below about 9.6 V) can mean a weak battery or poor connections.</p></details>' +
    '<div id="vSaved"></div>' +
    '<hr class="sep">' +
    '<div class="actions"><button class="secondary" id="liveBtn" type="button">Start live data</button><button class="secondary" id="infoBtn" type="button">VIN, readiness and freeze-frame</button></div>' +
    '<p id="liveNote" class="hint">Needs ignition ON. Values the car does not support are hidden.</p>' +
    '<div class="telemetry-grid" id="liveGrid"></div>' +
    '<div class="telemetry-info" id="infoBox"><p><b>VIN:</b> <span id="vinValue">Not read</span></p><p><b>Emissions readiness:</b> <span id="readinessValue">Not read</span></p><p><b>Freeze-frame:</b> <span id="freezeValue">Not read</span></p></div>';
  liveMount.appendChild(live);

  const $ = id => document.getElementById(id);
  const sel = $('adapterSel'), btn = $('scanBtn'), statusEl = $('scanStatus'), logEl = $('scanLog');
  const pill = $('voltPill');
  if (pill) pill.hidden = false;
  // ====================================================================
  //  DEMO MODE: a simulated ELM327 adapter and car. Clearly labelled everywhere. Never real data.
  // ====================================================================
  const demoPlugin = (function () {
    let t0 = 0, conn = false, cleared = false, demoHeader = '7E0';
    const H = (n, w) => ('0000' + Math.max(0, Math.round(n)).toString(16).toUpperCase()).slice(-w);
    function car() {
      const t = (Date.now() - t0) / 1000; let rpm, volt, speed = 0;
      if (t < 6) { rpm = 0; volt = 12.6 - t * 0.01; }                            // ignition ON, engine off
      else if (t < 9) { rpm = 240 + (t - 6) * 90; volt = 10.9 + (t - 6) * 0.15; } // cranking: voltage dips
      else {
        const run = t - 9, cyc = run % 80;
        speed = cyc < 20 ? 0 : cyc < 35 ? (cyc - 20) * 4 : cyc < 50 ? 60 : cyc < 65 ? 60 - (cyc - 50) * 4 : 0;
        rpm = 780 + speed * 32 + Math.sin(run * 3) * 25 + (run < 3 ? 500 - run * 160 : 0);
        volt = 14.1 + Math.sin(run) * 0.05 - (speed === 0 ? 0.1 : 0);          // alternator charging
      }
      const cool = t < 9 ? 48 : Math.min(88, 48 + (t - 9) * 0.5);
      const fuel = Math.max(40, 72 - t * 0.02); // fuel drops slowly over a long demo run, never a real tank
      return { rpm: Math.max(0, rpm), volt: volt, speed: speed, cool: cool, fuel: fuel, load: rpm ? 18 + speed * 0.5 : 0, thr: rpm ? 14 + speed * 0.3 : 0 };
    }
    function reply(cmd) {
      const c = String(cmd).toUpperCase().replace(/\s+/g, ''), v = car();
      if (c === 'ATZ') return '\r\rELM327 v1.5\r\r>';
      if (c === 'ATI') return 'ELM327 v1.5\r\r>';
      if (/^AT(E0|L0|S0|H0|SP0)$/.test(c)) return 'OK\r\r>';
      if (c === 'ATDPN') return 'A6\r\r>';
      if (c === 'ATRV') return v.volt.toFixed(1) + 'V\r\r>';
      if (c === '0100') return 'SEARCHING...\r4100BE3FA813\r\r>';
      if (c === '0101') return '41018307E500\r\r>';
      if (c === '0104') return '4104' + H(v.load * 2.55, 2) + '\r\r>';
      if (c === '0105') return '4105' + H(v.cool + 40, 2) + '\r\r>';
      if (c === '0106' || c === '0107') return '410' + c[3] + '80\r\r>';
      if (c === '010C') return '410C' + H(v.rpm * 4, 4) + '\r\r>';
      if (c === '010D') return '410D' + H(v.speed, 2) + '\r\r>';
      if (c === '010F') return '410F' + H(30 + 40, 2) + '\r\r>';
      if (c === '0111') return '4111' + H(v.thr * 2.55, 2) + '\r\r>';
      if (c === '012F') return '412F' + H(v.fuel * 2.55, 2) + '\r\r>';
      if (c === '0142') return '4142' + H(v.volt * 1000, 4) + '\r\r>';
      if (c === '0902') return '014\r0: 49 02 01 31 48 47\r1: 43 4D 38 32 36 33 33\r2: 41 30 30 34 33 35 32\r\r>';
      if (c === '03') return cleared ? '4300\r\r>' : '00A\r0: 43 03 03 01 01 71\r1: 04 20 00 00 00 00 00\r\r>';
      if (c === '07') return '4700\r\r>';
      if (c === '04') { cleared = true; return '44\r\r>'; }
      if (c === '020200') return cleared ? 'NO DATA\r\r>' : '4202000301\r\r>';
      if (c === '020C00') return '420C000BB8\r\r>';
      if (c === '020500') return '4205005A\r\r>';
      if (c === '020D00') return '420D0000\r\r>';
      if (c === '020400') return '4204003C\r\r>';
      if (/^01[0-9A-F]{2}$/.test(c) || /^02[0-9A-F]{4}$/.test(c)) return 'NO DATA\r\r>';
      // Module scan (experimental): simulate one fake extra module at 7E1 so the feature is
      // demonstrable without a real car. Every other header behaves as "nothing else there".
      if (/^ATSH[0-9A-F]{3}$/.test(c)) { demoHeader = c.slice(4); return 'OK\r\r>'; }
      if (c === '3E00') return (demoHeader === '7E1' || demoHeader === '7DF') ? '7E00\r\r>' : 'NO DATA\r\r>';
      if (c === '1902FF') return demoHeader === '7E1' ? '590203FF0001020304\r\r>' : 'NO DATA\r\r>';
      return '?\r\r>';
    }
    const dev = { name: 'Demo ELM327 (simulated)', address: 'DE:MO:00:00:00:01', type: 'ble' };
    return {
      listPaired: async () => ({ devices: [dev] }),
      scanLe: async () => ({ devices: [dev] }),
      connect: async () => { await sleep(500); t0 = Date.now(); cleared = false; conn = true; return { connected: true, method: 'demo' }; },
      send: async o => { if (!conn) throw new Error('Not connected'); await sleep(70 + Math.random() * 80); return { response: reply(o.command) }; },
      deviceInfo: async () => ({ name: dev.name, address: dev.address, type: 'ble', bonded: true, uuids: [] }),
      disconnect: async () => { conn = false; }
    };
  })();

  // Plugin lookup that works with or without the Capacitor helper library.
  function getPlugin(name) {
    const C = window.Capacitor;
    if (C && C.Plugins && C.Plugins[name]) return C.Plugins[name];
    if (C && typeof C.registerPlugin === 'function') return C.registerPlugin(name);
    throw new Error(name + ' is not available in this app build');
  }
  let realObd = null;
  if (isNative) { try { realObd = getPlugin('ObdBluetooth'); } catch (e) { /* shown below */ } }
  let demoOn = !isNative;                       // in a browser the demo is the only thing there is
  let Obd = demoOn ? demoPlugin : realObd;
  if (!Obd) { statusEl.textContent = 'The Bluetooth part did not load in this build. Please send a screenshot of this message to the developer.'; statusEl.style.color = '#ffb4a8'; return; }
  window.acdIsDemo = demoOn;
  let OBD = window.OBD, busy = false, connectedAddr = null, connectedTr = null, isCan = null;
  let pumpTimer = null, pumpRunning = false, pumpOn = false, liveOn = false, fast = false, voltFails = 0, voltSource = 'adapter';
  let reconnectTries = 0, reconnectTimer = null, wantLink = false, liveIdx = 0, liveMisses = 0, liveBlank = 0;
  const readings = [];
  const lastVals = {};
  const unsupported = {};
  const sleep = ms => new Promise(r => setTimeout(r, ms));
  const BTNS = ['demoBtn', 'scanBtn', 'connectBtn', 'findBtn', 'clearCodesBtn', 'testBtn', 'refreshBtn', 'liveBtn', 'infoBtn'];
  const setButtons = d => BTNS.forEach(id => { const e = $(id); if (e) e.disabled = d; });
  const say = (t, cls) => { statusEl.textContent = t; statusEl.style.color = cls === 'bad' ? '#ffb4a8' : cls === 'ok' ? '#92f3d7' : ''; };
  const log = t => { logEl.hidden = !(window.acdGet && window.acdGet('rawLog')); logEl.textContent += t + '\n'; logEl.scrollTop = logEl.scrollHeight; };

  // ---------- Plain-English connection steps panel (what "Scan car" is actually checking) ----------
  function setStep(id, cls, text) { const el = $(id); if (el) { el.className = 'step-badge ' + cls; el.textContent = text; } }
  function resetSteps() {
    setStep('stepAdapter', 'off', 'Not connected');
    setStep('stepResponding', 'off', 'Not checked');
    setStep('stepEcu', 'off', 'Not established');
    setStep('stepPids', 'off', 'Not checked');
  }
  const load = src => new Promise((res, rej) => { const s = document.createElement('script'); s.src = src; s.onload = res; s.onerror = () => rej(new Error(src + ' did not load')); document.head.appendChild(s); });
  const saved = () => { try { return localStorage.getItem('acd_adapter') || ''; } catch (e) { return ''; } };
  const save = a => { try { localStorage.setItem('acd_adapter', a); } catch (e) { /* ignore */ } };
  const savedTr = a => { try { return localStorage.getItem('acd_tr_' + a) || ''; } catch (e) { return ''; } };
  const saveTr = (a, t) => { try { localStorage.setItem('acd_tr_' + a, t); } catch (e) { /* ignore */ } };

  // ---------- one operation at a time on the link ----------
  async function begin(clearLog) {
    if (busy) return false;
    busy = true; setButtons(true);
    if (clearLog !== false) logEl.textContent = '';
    while (pumpRunning) await sleep(40);   // let the background reader finish its command first
    return true;
  }
  function end() { busy = false; setButtons(false); showConn(); }

  async function send(cmd, ms, idleMs, quiet) {
    if (!quiet) log('> ' + cmd);
    let r;
    try { r = await Obd.send({ command: cmd, timeoutMs: ms || 5000, idleMs: idleMs || 0 }); }
    catch (e) { connectedAddr = null; connectedTr = null; throw e; } // link dropped: force a fresh connection next time
    if (!quiet) log('< ' + JSON.stringify(r.response) + (r.hex ? '   [hex ' + r.hex + ']' : ''));
    return r.response || '';
  }

  // ---------- adapter list ----------
  const looksLikeAdapter = d => /^\d{10,14}$/.test(d.name || '') || /obd|elm|vlink|scan|v-?link|icar|veepeak|golo|launch|diag/i.test(d.name || '');

  function fillList(list, keep) {
    const cur = keep || sel.value;
    sel.innerHTML = '';
    list.forEach(d => { const o = new Option((d.name || 'Unnamed') + '  (' + d.address + ')', d.address); o.dataset.type = d.type || 'unknown'; sel.add(o); });
    const want = cur || saved();
    const pick = list.find(d => d.address === want) || list.find(looksLikeAdapter);
    if (pick) sel.value = pick.address;
    return !!pick;
  }

  async function refresh() {
    try {
      const r = await Obd.listPaired();
      const list = r.devices || [];
      if (!list.length) { sel.innerHTML = ''; sel.add(new Option('No paired devices found', '')); say('No paired Bluetooth devices. Tap "Find adapter" to search for the adapter (plug it into the car, ignition ON), or pair it in Android Bluetooth settings.', 'bad'); return false; }
      const picked = fillList(list);
      say(picked ? 'Ready. Tap "Connect" or "Scan car".' : 'Pick your adapter, or tap "Find adapter" to search for it (plug it into the car, ignition ON).', '');
      return picked;
    } catch (e) {
      sel.innerHTML = ''; sel.add(new Option('Bluetooth not available', ''));
      say(e.message || String(e), 'bad');
      return false;
    }
  }

  // Search nearby for Bluetooth LE adapters that are not paired in Android.
  async function findAdapter() {
    if (!(await begin())) return;
    try {
      say('Searching for nearby adapters… (about 6 seconds)', '');
      let paired = [];
      try { paired = (await Obd.listPaired()).devices || []; } catch (e) { /* paired list is optional here */ }
      const r = await Obd.scanLe({ durationMs: 6000 });
      const seen = {}; const all = [];
      paired.concat(r.devices || []).forEach(d => { if (!seen[d.address]) { seen[d.address] = 1; all.push(d); } });
      if (!all.length) { say('Nothing found. Check the adapter is plugged into the car with the ignition ON, turn Bluetooth on, and (Android 11 or older) turn Location on, then try again.', 'bad'); return; }
      const picked = fillList(all);
      say((r.devices || []).length + ' nearby device(s) found. ' + (picked ? 'Adapter selected. Tap "Connect" or "Scan car".' : 'Pick your adapter from the list.'), picked ? 'ok' : '');
    } catch (e) {
      say(e.message || String(e), 'bad');
    } finally { end(); }
  }

  // ---------- connection ----------
  const trName = t => t === 'demo' ? 'Demo' : t === 'ble' ? 'Bluetooth LE' : 'Bluetooth Classic';

  function showConn() {
    const cp = $('connPill'), cb = $('connectBtn'), cw = $('continueWrap');
    if (cp) { cp.textContent = connectedAddr ? 'Connected' + (connectedTr ? ' · ' + (connectedTr === 'demo' ? 'DEMO' : connectedTr === 'ble' ? 'BLE' : 'Classic') : '') : 'Not connected'; cp.className = 'conn-pill ' + (connectedAddr ? 'on' : 'off'); }
    if (cb) cb.textContent = connectedAddr ? 'Disconnect' : 'Connect';
    if (cw) cw.hidden = !connectedAddr;
    if (!connectedAddr) setVoltUi(null);
    const note = $('diagConnNote');
    if (note) note.textContent = connectedAddr ? '🔌 Adapter connected — tap Diagnose below to scan the car.' : '🔌 Not connected. Tap "Connect adapter" below, or type a code to look it up without scanning.';
  }

  async function ensureConnected(addr, tr) {
    if (connectedAddr === addr && connectedTr === tr) return;
    if (connectedAddr) { try { await Obd.disconnect(); } catch (e) { /* ignore */ } connectedAddr = null; connectedTr = null; }
    say('Connecting to adapter (' + trName(tr) + ')…', '');
    const r = await Obd.connect({ address: addr, transport: tr });
    log('Connected via ' + (r && r.method ? r.method : tr) + (r && r.serial ? ' (serial: ' + r.serial + ')' : ''));
    if (r && r.services) log('Services found:\n' + r.services.trim());
    connectedAddr = addr; connectedTr = tr; save(addr);
  }

  async function connectOrThrow(addr, tr) {
    try { await ensureConnected(addr, tr); }
    catch (e) { connectedAddr = null; connectedTr = null; throw new Error(trName(tr) + ': could not connect (' + (e.message || e) + ')'); }
  }

  // Which Bluetooth types to try, in order. Remembers the one that worked last time.
  function transportOrder(addr) {
    if (demoOn) return ['demo'];
    const type = sel.options[sel.selectedIndex] ? sel.options[sel.selectedIndex].dataset.type : 'unknown';
    const order = type === 'classic' ? ['classic', 'ble'] : ['ble', 'classic'];
    const last = savedTr(addr);
    if (last && order.includes(last)) order.sort((a, b) => (a === last ? -1 : b === last ? 1 : 0));
    return order;
  }

  // Facts Android knows about the adapter (evidence for compatibility; sends nothing to the adapter).
  async function describeAdapter(addr) {
    try {
      const i = await Obd.deviceInfo({ address: addr });
      log('Android reports: name=' + i.name + ', type=' + i.type + ', paired=' + i.bonded);
      if (i.ble) log('BLE services:\n' + i.ble.trim());
      log('Advertised service UUIDs: ' + ((i.uuids && i.uuids.length) ? i.uuids.join(', ') : '(none reported)'));
      return i;
    } catch (e) { log('Adapter info unavailable: ' + (e.message || e)); return null; }
  }

  // Connect, check the adapter, then (unless adapterOnly) check the car.
  // Throws a plain-English Error if anything fails.
  async function prepare(adapterOnly) {
    if (!OBD) { await load('obd.js'); OBD = window.OBD; }
    const addr = sel.value;
    if (!addr) throw new Error('Choose your adapter first. Tap "Find adapter" if the list is empty.');

    // 1. Does the ADAPTER answer? Try each Bluetooth type until one replies like an ELM327.
    //    (idleMs: a non-ELM adapter never sends the ">" prompt, so stop waiting once it goes quiet)
    let id = null, last = null;
    const problems = [];
    for (const tr of transportOrder(addr)) {
      try {
        await connectOrThrow(addr, tr);
        setStep('stepAdapter', 'ok', 'Connected');
        say('Checking the adapter (' + trName(tr) + ')…', '');
        let z;
        try { z = OBD.classify(await send('ATZ', 4000, 2500)); }
        catch (e) { // the link may have dropped (some adapters disconnect when idle): reconnect once
          log('Link lost (' + (e.message || e) + '). Reconnecting…');
          connectedAddr = null; connectedTr = null; await connectOrThrow(addr, tr);
          z = OBD.classify(await send('ATZ', 4000, 2500));
        }
        const r = z.kind === 'adapter-id' ? z : OBD.classify(await send('ATI', 3000, 2500));
        if (r.kind === 'adapter-id') { id = r; saveTr(addr, tr); break; }
        last = { tr, z };
        problems.push(trName(tr) + ': connected but ' + (z.kind === 'empty' ? 'no reply' : 'unexpected reply (' + z.text + ')'));
      } catch (e) {
        problems.push(e.message || String(e));
      }
    }
    if (!id) {
      setStep('stepAdapter', connectedAddr ? 'ok' : 'bad', connectedAddr ? 'Connected' : 'Not connected');
      setStep('stepResponding', 'bad', 'Failed');
      const info = await describeAdapter(addr);
      const kindText = info ? ' Android says this adapter is "' + info.type + '" type.' : '';
      throw new Error((last
        ? 'Connected, but the adapter did not answer the standard ELM327 commands. Adapters from Launch, GOLO, DiagZone and similar brands use a private language and are NOT supported. Please use a standard ELM327 Bluetooth adapter.'
        : 'Could not connect to the adapter. Check it is plugged in with the ignition ON, and that no other app (such as DiagZone) is connected to it.')
        + kindText + ' Details: ' + problems.join(' | ') + ' The full log is below.');
    }
    setStep('stepResponding', 'ok', 'Confirmed');
    for (const c of ['ATE0', 'ATL0', 'ATS0', 'ATH0', 'ATSP0']) await send(c, 2500);
    startPump();   // the adapter answers: start the battery voltage display
    showConn();
    if (adapterOnly) return;

    // 2. Does the CAR answer? Try auto protocol first; some genuine and cloned ELM327 adapters
    //    cannot auto-detect certain cars, so if auto gives no data, try the common protocols by hand
    //    before giving up — this alone fixes a large share of "adapter OK, car silent" cases.
    say('Adapter OK. Asking the car… (up to 15 seconds)', '');
    let r0100 = await send('0100', 15000);
    let c0100 = OBD.classify(r0100);
    let gotData = c0100.kind === 'data' && /41\s*00/i.test(r0100.replace(/\s+/g, ' '));
    if (!gotData) {
      const FALLBACK_PROTOCOLS = ['6', '7', '8', '9', 'A', 'B', '3', '4', '5']; // CAN variants first (most 2008+ cars), then ISO/KWP
      for (const p of FALLBACK_PROTOCOLS) {
        say('Adapter OK. The car did not answer on auto — trying protocol ' + p + '…', '');
        await send('ATSP' + p, 2000);
        r0100 = await send('0100', 6000);
        c0100 = OBD.classify(r0100);
        gotData = c0100.kind === 'data' && /41\s*00/i.test(r0100.replace(/\s+/g, ' '));
        if (gotData) { log('Car answered on protocol ' + p + ' (auto-detect missed it).'); break; }
      }
      if (!gotData) await send('ATSP0', 2000); // nothing worked: go back to auto for next time
    }
    setStep('stepEcu', gotData ? 'ok' : 'warn', gotData ? 'Established' : 'Not established');
    if (!gotData) {
      throw new Error(c0100.kind === 'vehicle-error'
        ? 'The adapter works but the car did not answer (' + c0100.text + '), even after trying several protocols. Turn the ignition ON, push the adapter in firmly, and try again.'
        : 'The adapter works but the car gave no clear answer, even after trying several protocols. Turn the ignition ON and try again.');
    }
    const pn = await send('ATDPN', 2500); isCan = OBD.protocolIsCan(pn);
  }

  // ---------- Connect / Disconnect / Test adapter ----------
  async function connectToggle() {
    if (connectedAddr) { await disconnectNow(); return; }
    if (!(await begin())) return;
    resetSteps();
    wantLink = true; reconnectTries = 0;
    try {
      await prepare(true);
      say('Connected. Battery voltage is shown at the top right. Tap "Scan car" to read codes.', 'ok');
      if (window.acdGet && window.acdGet('autoLive')) {
        try { await prepare(); startLiveNow(); say('Connected. Live data is running (speed, RPM, temperature at the top).', 'ok'); }
        catch (e) { say('Connected to the adapter. The car did not answer yet. Turn the ignition ON, then tap "Start live data" on the Battery screen.', ''); }
      }
    } catch (e) { wantLink = false; say(e.message || String(e), 'bad'); }
    finally { end(); }
  }

  async function disconnectNow() {
    wantLink = false; stopPump(); liveOn = false; setLiveBtn(); clearLiveUi();
    try { await Obd.disconnect(); } catch (e) { /* ignore */ }
    connectedAddr = null; connectedTr = null; showConn();
    say('Disconnected.', '');
    resetSteps();
  }

  // "Test adapter": connect + identify only. Reads nothing from the car and clears nothing.
  async function testAdapter() {
    if (!(await begin())) return;
    resetSteps();
    try {
      wantLink = true;
      await prepare(true);
      await describeAdapter(sel.value);
      say('The ADAPTER answered like an ELM327. This does not yet prove the car answers; tap "Scan car" for that.', 'ok');
    } catch (e) {
      say(e.message || String(e), 'bad');
    } finally { end(); }
  }

  // ---------- Scan car ----------
  async function scan(silent) {
    if (!(await begin())) return;
    resetSteps();
    try {
      wantLink = true;
      await prepare();

      // 3. Read codes (read only; nothing is cleared)
      say('Car answered. Reading trouble codes…', '');
      const rStored = await send('03', 15000);
      if (OBD.classify(rStored).kind === 'vehicle-error') throw new Error('The car stopped answering while reading codes. Try again.');
      const stored = OBD.parseStoredDtcs(rStored, isCan === true);
      let pending = [];
      try { pending = OBD.parsePendingDtcs(await send('07', 10000), isCan === true).filter(c => !stored.includes(c)); } catch (e) { /* optional */ }

      const all = [...stored, ...pending];
      if (!all.length) {
        $('codes').value = '';
        say('Car answered and reports NO stored or pending trouble codes.', 'ok');
        return;
      }
      $('codes').value = all.join(', ');
      say('Scan complete. Stored codes: ' + (stored.join(', ') || 'none') + '. Pending codes: ' + (pending.join(', ') || 'none') + '. Opening the report…', 'ok');
      // We just proved the car answers — if live data (speed/RPM/coolant/fuel) hasn't started yet
      // (e.g. it failed quietly right at connect time), start it now instead of leaving it silent.
      if (!liveOn && window.acdGet && window.acdGet('autoLive')) startLiveNow();
      window.acdDemoScan = demoOn;
      // silent=true: called from the Diagnose screen, which will run the report itself once this
      // returns. Don't also click runBtn here, or diagnose() would run twice for one scan.
      if (!silent) $('runBtn').click();
    } catch (e) {
      say(e.message || String(e), 'bad');
    } finally { end(); }
  }

  // ---------- Module scan (experimental, research tool) ----------
  // Generic for ANY car, not hardcoded to one make/model: ISO 15765-4 (CAN) reserves the 11-bit
  // addresses 7E0-7E7 for diagnostic modules on every manufacturer's cars. 7E0 is Engine (already
  // read by the normal Scan car button) — this sweeps 7E1-7E7 too, which is often where ABS,
  // airbag, steering and body modules sit, though exactly which address is which module is NOT
  // standardised and varies by brand/model. This only ever SENDS safe, read-only requests
  // (UDS "tester present" and "read DTCs") — never a clear/reset/write command — and always
  // restores the adapter back to the normal engine header (7E0) before finishing, so Scan car and
  // Diagnose keep working normally afterwards. Results are raw, for research — the app does not
  // guess which module each address belongs to.
  const MODULE_HEADERS = ['7E0', '7E1', '7E2', '7E3', '7E4', '7E5', '7E6', '7E7'];
  async function scanModules() {
    if (!(await begin())) return;
    resetSteps();
    const resultsEl = $('moduleScanLog'), shareWrap = $('moduleScanShareWrap');
    resultsEl.hidden = true; if (shareWrap) shareWrap.hidden = true;
    try {
      wantLink = true;
      say('Connecting and checking the car first…', '');
      await prepare();
      if (isCan !== true) {
        say('This research tool only works on CAN-based cars (most made from about 2008 onward). This car did not answer in CAN mode, so there is nothing more to try here.', 'bad');
        return;
      }
      const lines = ['Bobby Car Doctor — Module scan (experimental)', new Date().toString(), ''];

      // Step 0: functional/broadcast check (address 7DF). This is the standard OBD-II "ask
      // everyone at once" address — still completely read-only. It tells us whether ANY module
      // answers at all on this bus, separately from asking each one by its own direct address.
      // If a module answers here but never to its own direct address below, that's a sign it may
      // sit behind a gateway the direct-address sweep can't reach on its own.
      try {
        const shOk = await send('ATSH7DF', 2000, 0, true);
        const bc = /OK/i.test(shOk) ? await send('3E00', 3000, 0, true) : '';
        const bcCls = OBD.classify(bc);
        lines.push('7DF (functional/broadcast — asks every module at once): ' + (bcCls.kind === 'data' ? 'at least one module answered — raw reply: ' + JSON.stringify(bc.trim()) : 'no response'));
      } catch (e) {
        lines.push('7DF (functional/broadcast): error — ' + (e.message || String(e)));
      }
      lines.push('');

      // Step 1: ask each module directly, one at a time (7E0 = engine, 7E1-7E7 = everything else).
      // The ATSH7E0 restore at the end runs in a `finally` so it happens even if a probe below
      // errors or times out partway through — the car is never left pointed at the wrong module.
      let foundExtra = 0;
      try {
        for (const hdr of MODULE_HEADERS) {
          say('Checking module @' + hdr + ' (' + (MODULE_HEADERS.indexOf(hdr) + 1) + '/' + MODULE_HEADERS.length + ')…', '');
          let line = hdr + ': ';
          try {
            const shOk = await send('ATSH' + hdr, 2000, 0, true);
            if (!/OK/i.test(shOk)) { line += 'could not address this module (adapter did not accept ATSH' + hdr + ')'; lines.push(line); continue; }
            const tp = await send('3E00', 3000, 0, true); // UDS tester present — safe, read-only "is anyone there?"
            const cls = OBD.classify(tp);
            if (cls.kind === 'data' || /^7e/i.test(tp.replace(/\s+/g, ''))) {
              foundExtra += (hdr !== '7E0') ? 1 : 0;
              const dtc = await send('1902FF', 6000, 0, true); // UDS read-DTC-by-status (all DTCs) — read-only
              line += 'RESPONDED — raw tester-present reply: ' + JSON.stringify(tp.trim()) + ' | raw DTC reply: ' + JSON.stringify(dtc.trim());
            } else {
              line += 'no response (' + (cls.text || tp.trim() || 'no data') + ')';
            }
          } catch (e) {
            line += 'error — ' + (e.message || String(e));
          }
          lines.push(line);
        }
      } finally {
        // Always restore, even if the loop above threw something unexpected we didn't catch.
        try { await send('ATSH7E0', 2000, 0, true); } catch (e) { /* best effort restore */ }
      }
      lines.push('', foundExtra ? (foundExtra + ' module(s) besides the engine responded. Send this to the developer to help figure out what each one is.') : 'No other modules responded on this car with this adapter — only the engine module (7E0) answered.');
      resultsEl.textContent = lines.join('\n');
      resultsEl.hidden = false;
      if (shareWrap) shareWrap.hidden = false;
      say('Module scan finished. See the results below "More tools".', 'ok');
    } catch (e) {
      say(e.message || String(e), 'bad');
    } finally { end(); }
  }
  async function shareModuleScan() {
    const text = ($('moduleScanLog') && $('moduleScanLog').textContent) || '';
    if (!text) return;
    try {
      const Share = getPlugin('Share');
      if (Share && Share.share) { await Share.share({ title: 'Bobby Car Doctor — module scan', text }); return; }
    } catch (e) { /* fall through to clipboard */ }
    try { await navigator.clipboard.writeText(text); say('Copied the results — paste them in WhatsApp or anywhere.', 'ok'); } catch (e) { /* ignore */ }
  }

  // ---------- Deep module scan (experimental): wider sweep, 0x700-0x7FF ----------
  // Same safety rules as the normal Module scan above (read-only tester-present only, always
  // restores the header afterwards, never clears/writes/bypasses anything) — but checks every
  // possible 11-bit diagnostic address instead of just the standard 7E0-7E7 range. This matters
  // because many manufacturers put ABS/airbag/body/gateway modules OUTSIDE the standard OBD-II
  // range (7E0-7E7 is only reserved for emissions-related modules under SAE J1979) — this sweep
  // is the only honest way to find those without guessing brand-specific addresses. Can be
  // stopped early; the header is always restored to 7E0 in the `finally` either way.
  function hexRange(startHex, endHex) {
    const start = parseInt(startHex, 16), end = parseInt(endHex, 16), out = [];
    for (let i = start; i <= end; i++) out.push(i.toString(16).toUpperCase().padStart(3, '0'));
    return out;
  }
  const MODULE_HEADERS_DEEP = hexRange('700', '7FF');
  let deepScanCancel = false;
  async function scanModulesDeep() {
    if (!(await begin())) return;
    resetSteps();
    const resultsEl = $('deepScanLog'), shareWrap = $('deepScanShareWrap'), stopBtn = $('deepScanStopBtn');
    resultsEl.hidden = true; if (shareWrap) shareWrap.hidden = true;
    deepScanCancel = false;
    if (stopBtn) stopBtn.hidden = false;
    try {
      wantLink = true;
      say('Connecting and checking the car first…', '');
      await prepare();
      if (isCan !== true) {
        say('This research tool only works on CAN-based cars (most made from about 2008 onward). This car did not answer in CAN mode, so there is nothing more to try here.', 'bad');
        return;
      }
      const lines = ['Bobby Car Doctor — Deep module scan (experimental)', new Date().toString(), 'Checked up to ' + MODULE_HEADERS_DEEP.length + ' addresses (0x700-0x7FF).', ''];
      const found = [];
      try {
        for (let i = 0; i < MODULE_HEADERS_DEEP.length; i++) {
          if (deepScanCancel) { lines.push('', '(Stopped early by user at address ' + MODULE_HEADERS_DEEP[i] + ')'); break; }
          const hdr = MODULE_HEADERS_DEEP[i];
          if (i % 8 === 0) say('Deep scan: checking @' + hdr + ' (' + (i + 1) + '/' + MODULE_HEADERS_DEEP.length + ')…', '');
          try {
            const shOk = await send('ATSH' + hdr, 1200, 0, true);
            if (!/OK/i.test(shOk)) continue;
            const tp = await send('3E00', 1200, 0, true);
            const cls = OBD.classify(tp);
            if (cls.kind === 'data' || /^7[0-9a-f]/i.test(tp.replace(/\s+/g, ''))) found.push({ hdr, tp: tp.trim() });
          } catch (e) { /* treat as no response and keep going */ }
        }
      } finally {
        try { await send('ATSH7E0', 2000, 0, true); } catch (e) { /* best effort restore */ }
        if (stopBtn) stopBtn.hidden = true;
      }
      if (!found.length) {
        lines.push('No modules responded on any address checked, besides what the regular Module scan already found. On this car and adapter, nothing else appears reachable through this OBD port.');
      } else {
        lines.push(found.length + ' address(es) responded:');
        for (const f of found) lines.push('  ' + f.hdr + ': ' + JSON.stringify(f.tp));
        lines.push('', 'Send this to the developer with the car\'s make/model/year — this is real, useful data even though we don\'t yet know what each address is.');
      }
      resultsEl.textContent = lines.join('\n');
      resultsEl.hidden = false;
      if (shareWrap) shareWrap.hidden = false;
      say(deepScanCancel ? 'Deep scan stopped.' : 'Deep scan finished. See the results below "More tools".', 'ok');
    } catch (e) {
      say(e.message || String(e), 'bad');
    } finally {
      if (stopBtn) stopBtn.hidden = true;
      end();
    }
  }
  async function shareDeepScan() {
    const text = ($('deepScanLog') && $('deepScanLog').textContent) || '';
    if (!text) return;
    try {
      const Share = getPlugin('Share');
      if (Share && Share.share) { await Share.share({ title: 'Bobby Car Doctor — deep module scan', text }); return; }
    } catch (e) { /* fall through to clipboard */ }
    try { await navigator.clipboard.writeText(text); say('Copied the results — paste them in WhatsApp or anywhere.', 'ok'); } catch (e) { /* ignore */ }
  }

  // ---------- Clear codes (OBD service 04). Always asks first. ----------
  async function clearCodes() {
    if (busy) return;
    const ok = window.confirm('Clear trouble codes?\n\n• Write down or scan the codes FIRST. They will be erased.\n• Freeze-frame data is erased and the emissions readiness tests reset.\n• The check-engine light comes back if the fault is still there.\n• Ignition ON, engine OFF, car parked.\n\nClear now?');
    if (!ok) { say('Cancelled. Nothing was cleared.', ''); return; }
    if (!(await begin())) return;
    try {
      wantLink = true;
      await prepare();
      say('Clearing codes…', '');
      const r = await send('04', 10000);
      if (/(^|\s)44(\s|$)/.test(r.replace(/[\r\n>]+/g, ' ').trim() + ' ') || /^44/.test(r.replace(/[\s>]+/g, ''))) {
        say('Done. The car accepted the clear command. Run "Scan car" again to confirm. If a code returns, the fault is still there.', 'ok');
        $('codes').value = '';
      } else {
        throw new Error('The car did not accept the clear command (' + (OBD.classify(r).text || 'no answer') + '). Some cars only allow it with the ignition ON and the engine OFF.');
      }
    } catch (e) {
      say(e.message || String(e), 'bad');
    } finally { end(); }
  }

  // ====================================================================
  //  Battery voltage (top right + Live panel) — read from the adapter with ATRV
  // ====================================================================
  function voltState(v) {
    if (v < 11.0) return { cls: 'red', text: 'Very low' };
    if (v < 12.0) return { cls: 'red', text: 'Low' };
    if (v < 12.4) return { cls: 'amber', text: 'Weak' };
    if (v < 13.0) return { cls: 'green', text: 'Battery OK' };
    if (v < 13.2) return { cls: 'grey', text: 'Surface charge' };
    if (v <= 14.8) return { cls: 'blue', text: 'Charging' };
    if (v <= 15.2) return { cls: 'amber', text: 'High' };
    return { cls: 'red', text: 'Overcharging' };
  }
  const fmtTime = t => new Date(t).toLocaleTimeString([], { hour12: false });

  function setVoltUi(r) {
    const num = pill && pill.querySelector('b'), st = pill && pill.querySelector('small');
    if (window.acdOnVolt) window.acdOnVolt(r ? r.v : null);
    if (!r) {
      if (pill) { pill.className = 'volt-pill off'; num.textContent = '—'; st.textContent = 'No link'; }
      $('vBig').textContent = '—'; $('vState').textContent = 'Not connected'; $('vTrend').textContent = ''; $('vMinMax').textContent = '';
      return;
    }
    const s = voltState(r.v), txt = r.v.toFixed(r.dec);
    if (pill) { pill.className = 'volt-pill ' + s.cls; num.textContent = txt; st.textContent = s.text; }
    $('vBig').textContent = txt; $('vState').textContent = s.text; $('vState').className = 'vs-' + s.cls;
  }

  function drawVolt() {
    const n = readings.length; if (!n) return;
    const last = readings[n - 1];
    const vs = readings.map(r => r.v), mn = Math.min.apply(null, vs), mx = Math.max.apply(null, vs);
    $('vMinMax').textContent = 'Lowest ' + mn.toFixed(last.dec) + ' V · Highest ' + mx.toFixed(last.dec) + ' V · ' + n + ' readings';
    const back = readings[Math.max(0, n - 6)];
    const d = last.v - back.v;
    $('vTrend').textContent = n < 3 ? '' : (Math.abs(d) < 0.05 ? 'Steady' : (d > 0 ? '▲ Rising ' : '▼ Falling ') + Math.abs(d).toFixed(2) + ' V');
    // graph (last 150 points)
    const pts = readings.slice(-150), lo = Math.min.apply(null, pts.map(r => r.v)) - 0.2, hi = Math.max.apply(null, pts.map(r => r.v)) + 0.2;
    $('vLine').setAttribute('points', pts.map((r, i) => (pts.length < 2 ? 0 : i * 300 / (pts.length - 1)).toFixed(1) + ',' + (56 - (r.v - lo) / (hi - lo) * 52).toFixed(1)).join(' '));
    // every reading, newest first
    const rows = readings.slice(-12).reverse().map((r, i, a) => {
      const prev = readings[readings.length - 1 - i - 1];
      const dl = prev ? r.v - prev.v : 0;
      return '<div class="vrow"><span>' + fmtTime(r.t) + '</span><b>' + r.v.toFixed(r.dec) + ' V</b><i class="' + (dl > 0.004 ? 'up' : dl < -0.004 ? 'down' : '') + '">' + (prev ? (dl > 0.004 ? '▲ ' : dl < -0.004 ? '▼ ' : '• ') + Math.abs(dl).toFixed(2) : '') + '</i></div>';
    });
    $('vList').innerHTML = rows.join('');
  }

  function addReading(v, dec) {
    const r = { t: Date.now(), v: v, dec: dec };
    readings.push(r);
    if (readings.length > 1500) readings.shift();
    setVoltUi(r); drawVolt();
  }

  async function readVoltage() {
    if (voltSource === 'adapter') {
      const raw = await send('ATRV', 2500, 0, true);
      const v = OBD.parseVoltage(raw);
      if (v !== null) { voltFails = 0; const m = raw.match(/\d+\.(\d+)/); addReading(v, m ? Math.min(2, m[1].length) : 1); return; }
      if (++voltFails >= 3) { voltSource = 'ecu'; voltFails = 0; }   // this adapter has no voltage command: ask the car instead
      return;
    }
    const raw = await send('0142', 2500, 0, true);
    const v = OBD.decodePid(0x42, OBD.pidData(raw, 1, 0x42));
    if (v !== null) addReading(v, 2);
  }

  // ====================================================================
  //  Background reader (pump): battery voltage, plus live data when switched on
  // ====================================================================
  const LIVE_PIDS = [0x0C, 0x0D, 0x05, 0x2F, 0x04, 0x11, 0x06, 0x07, 0x10, 0x0B, 0x0F];

  function tileFor(pid) {
    let t = $('tile' + pid);
    if (!t) {
      const d = OBD.PIDS[pid];
      t = document.createElement('div'); t.className = 'telemetry-card'; t.id = 'tile' + pid;
      t.innerHTML = '<span>' + d.name + '</span><strong>—</strong>';
      $('liveGrid').appendChild(t);
    }
    return t;
  }

  const CORE_PIDS = [0x0C, 0x0D, 0x05];   // RPM, speed, coolant: read every round for the dashboard
  function fmtPid(pid, v) {
    const d = OBD.PIDS[pid];
    if (window.acdFmt) { try { return window.acdFmt(pid, v, d); } catch (e) { /* fall through */ } }
    return { text: v.toFixed(d.dec), unit: d.unit };
  }
  function drawTile(pid) {
    if (lastVals[pid] === undefined) return;
    const f = fmtPid(pid, lastVals[pid]);
    tileFor(pid).querySelector('strong').textContent = f.text + ' ' + f.unit;
  }
  window.acdRedrawTiles = () => { Object.keys(lastVals).forEach(k => { if ($('tile' + k)) drawTile(Number(k)); }); };
  function clearLiveUi() { Object.keys(lastVals).forEach(k => delete lastVals[k]); if (window.acdOnLive) window.acdOnLive(null); }

  async function readLive() {
    const list = LIVE_PIDS.filter(p => !unsupported[p]);
    if (!list.length) return;
    const todo = CORE_PIDS.filter(p => !unsupported[p]), rest = list.filter(p => CORE_PIDS.indexOf(p) < 0);
    if (rest.length) { todo.push(rest[liveIdx % rest.length]); liveIdx++; }
    let got = 0, tried = 0;
    for (const pid of todo) {
      if (busy) return;
      tried++;
      const hex = ('0' + pid.toString(16)).slice(-2).toUpperCase();
      const raw = await send('01' + hex, 3000, 0, true);
      const v = OBD.decodePid(pid, OBD.pidData(raw, 1, pid));
      const d = OBD.PIDS[pid];
      if (v !== null) { got++; unsupported['m' + pid] = 0; lastVals[pid] = v; drawTile(pid); if (window.acdOnLive) window.acdOnLive(pid, v); }
      else if (OBD.classify(raw).kind === 'vehicle-error' || /NO DATA/i.test(raw)) { unsupported['m' + pid] = (unsupported['m' + pid] || 0) + 1; if (unsupported['m' + pid] >= 3 && liveBlank === 0) { /* may just be unsupported */ } }
    }
    const supportedCount = Object.keys(lastVals).length;
    if (supportedCount > 0) setStep('stepPids', 'ok', supportedCount + ' supported');
    else if (tried > 0) setStep('stepPids', 'warn', 'Not established');
    if (got === 0 && tried > 0) { liveBlank++; } else { liveBlank = 0; }
    // A PID that never answers while others do is simply not supported by this car: hide it.
    for (const pid of LIVE_PIDS) if ((unsupported['m' + pid] || 0) >= 4 && liveBlank === 0) { unsupported[pid] = true; const t = $('tile' + pid); if (t) t.remove(); }
    if (liveBlank >= 6) {       // nothing answers any more (ignition off?)
      liveOn = false; setLiveBtn(); liveBlank = 0;
      $('liveNote').textContent = 'The car stopped answering, so live data paused. Turn the ignition ON and tap Start live data again.';
    }
  }

  async function pumpTick() {
    if (busy || pumpRunning || !connectedAddr || !OBD) return;
    pumpRunning = true;
    try {
      await readVoltage();
      if (liveOn && !fast && !busy) await readLive();
    } catch (e) {
      linkLost(e);
    } finally { pumpRunning = false; }
  }

  function schedulePump() {
    clearTimeout(pumpTimer);
    if (!pumpOn) return;
    pumpTimer = setTimeout(async () => { await pumpTick(); schedulePump(); }, fast ? 120 : (liveOn ? 350 : 1500));
  }
  function startPump() { if (pumpOn) return; pumpOn = true; voltFails = 0; schedulePump(); }
  function stopPump() { pumpOn = false; clearTimeout(pumpTimer); pumpTimer = null; }

  // The Bluetooth link dropped: show it, and try to come back by itself a few times.
  function linkLost(e) {
    connectedAddr = null; connectedTr = null; showConn(); clearLiveUi();
    say('Bluetooth link lost (' + (e && e.message ? e.message : e) + ').' + (wantLink ? ' Trying to reconnect…' : ''), 'bad');
    clearTimeout(reconnectTimer);
    if (wantLink && reconnectTries < 5) {
      reconnectTries++;
      reconnectTimer = setTimeout(async () => {
        if (busy || connectedAddr || !wantLink) return;
        if (!(await begin(false))) return;
        try { await prepare(true); reconnectTries = 0; say('Reconnected.', 'ok'); }
        catch (err) { linkLost(err); }
        finally { end(); }
      }, 6000);
    } else if (wantLink) {
      stopPump();
      say('Could not reconnect. Check the adapter is plugged in, then tap Connect.', 'bad');
    }
  }

  // ====================================================================
  //  Battery buttons
  // ====================================================================
  function copyText(t) {
    return (navigator.clipboard && navigator.clipboard.writeText ? navigator.clipboard.writeText(t) : Promise.reject()).catch(() => {
      const a = document.createElement('textarea'); a.value = t; document.body.appendChild(a); a.select();
      const ok = document.execCommand('copy'); a.remove(); if (!ok) throw new Error('copy failed');
    });
  }
  const readingsText = list => 'Bobby Car Doctor — battery voltage log\n' + list.map(r => fmtTime(r.t) + '  ' + r.v.toFixed(r.dec) + ' V').join('\n');

  const VT_KEY = 'bcd_vtests_v1';
  const readTests = () => { try { return JSON.parse(localStorage.getItem(VT_KEY) || '[]'); } catch (e) { return []; } };
  function renderTests() {
    const list = readTests();
    $('vSaved').innerHTML = list.length ? '<h3 class="vh">Saved tests</h3>' + list.map((x, i) =>
      '<div class="history-entry"><strong>' + new Date(x.t0).toLocaleString() + '</strong><p>' + x.first.toFixed(2) + ' → ' + x.last.toFixed(2) + ' V · lowest ' + x.min.toFixed(2) + ' · highest ' + x.max.toFixed(2) + ' · ' + x.n + ' readings</p><button class="secondary vt-copy" data-i="' + i + '" type="button">Copy</button> <button class="secondary vt-del" data-i="' + i + '" type="button">Delete</button></div>').join('') : '';
  }
  function saveTest() {
    if (readings.length < 2) { say('Not enough readings yet. Connect and wait a few seconds.', 'bad'); return; }
    const vs = readings.map(r => r.v), step = Math.max(1, Math.ceil(readings.length / 150));
    const rec = { t0: readings[0].t, t1: readings[readings.length - 1].t, n: readings.length, first: vs[0], last: vs[vs.length - 1], min: Math.min.apply(null, vs), max: Math.max.apply(null, vs), pts: readings.filter((r, i) => i % step === 0).map(r => [r.t, r.v, r.dec]) };
    try { const l = readTests(); l.unshift(rec); localStorage.setItem(VT_KEY, JSON.stringify(l.slice(0, 10))); say('Battery test saved on this device.', 'ok'); } catch (e) { say('Could not save (storage full or blocked).', 'bad'); }
    renderTests();
  }
  $('vSaveBtn').addEventListener('click', saveTest);
  $('vCopyBtn').addEventListener('click', () => { if (!readings.length) { say('No readings yet.', 'bad'); return; } copyText(readingsText(readings)).then(() => say('Voltage readings copied. Paste them into WhatsApp or notes.', 'ok'), () => say('Copy not available.', 'bad')); });
  $('vResetBtn').addEventListener('click', () => { readings.length = 0; $('vList').innerHTML = ''; $('vLine').setAttribute('points', ''); $('vMinMax').textContent = ''; $('vTrend').textContent = ''; say('Voltage readings cleared.', ''); });
  $('vFastBtn').addEventListener('click', () => { fast = !fast; $('vFastBtn').textContent = 'Fast mode: ' + (fast ? 'on' : 'off'); $('vFastBtn').className = fast ? 'primary' : 'secondary'; schedulePump(); });
  $('vSaved').addEventListener('click', e => {
    const c = e.target.closest('.vt-copy'), d = e.target.closest('.vt-del');
    if (c) { const x = readTests()[+c.dataset.i]; if (x) copyText(readingsText(x.pts.map(p => ({ t: p[0], v: p[1], dec: p[2] })))).then(() => say('Saved test copied.', 'ok'), () => say('Copy not available.', 'bad')); }
    if (d) { const l = readTests(); l.splice(+d.dataset.i, 1); try { localStorage.setItem(VT_KEY, JSON.stringify(l)); } catch (er) { /* ignore */ } renderTests(); }
  });

  // ====================================================================
  //  Live data on/off, VIN / readiness / freeze-frame
  // ====================================================================
  function setLiveBtn() { const b = $('liveBtn'); if (b) { b.textContent = liveOn ? 'Stop live data' : 'Start live data'; b.className = liveOn ? 'primary' : 'secondary'; } }

  function startLiveNow() {
    liveOn = true; liveBlank = 0; liveIdx = 0;
    for (const k of Object.keys(unsupported)) delete unsupported[k];
    $('liveGrid').innerHTML = '';
    setLiveBtn();
    $('liveNote').textContent = 'Live data running. Values the car does not support are hidden.';
  }

  async function toggleLive() {
    if (liveOn) { liveOn = false; setLiveBtn(); $('liveNote').textContent = 'Live data stopped. Last values stay on screen.'; return; }
    if (!(await begin())) return;
    try {
      wantLink = true;
      await prepare();                       // checks the car really answers before we start asking it things
      startLiveNow();
      say('Live data started.', 'ok');
    } catch (e) { say(e.message || String(e), 'bad'); }
    finally { end(); }
  }

  const el = (id, text) => { $(id).textContent = text; };

  async function readVehicleInfo() {
    if (!(await begin())) return;
    try {
      wantLink = true;
      await prepare();
      say('Reading VIN, readiness and freeze-frame… (read only)', '');
      // VIN
      try {
        const vin = OBD.vinFromResponse(await send('0902', 9000, 1000));
        el('vinValue', vin || 'Not supported by this car, or no valid answer');
        if (vin && window.acdVehicleFromVin && !demoOn) window.acdVehicleFromVin(vin);
      } catch (e) { el('vinValue', 'Unavailable'); if (!connectedAddr) throw e; }
      // Readiness
      try {
        const b = OBD.pidData(await send('0101', 6000), 1, 0x01), r = OBD.decodeReadiness(b);
        if (r) el('readinessValue', (r.mil ? 'Warning light ON' : 'Warning light off') + ' · ' + r.count + ' stored code(s) · ' + r.items.map(i => (i.ready ? '✓ ' : '✗ ') + i.name + (i.ready ? '' : ' (not ready)')).join(', '));
        else el('readinessValue', 'Not supported by this car, or no valid answer');
      } catch (e) { el('readinessValue', 'Unavailable'); if (!connectedAddr) throw e; }
      // Freeze-frame (Mode 02, frame 0)
      try {
        const dtc = OBD.freezeDtc(await send('020200', 6000));
        if (!dtc) el('freezeValue', 'No freeze-frame stored (or not supported)');
        else {
          const parts = [];
          for (const pid of [0x0C, 0x05, 0x0D, 0x04, 0x06, 0x07, 0x0B, 0x0F]) {
            const v = OBD.freezeValue(await send('02' + ('0' + pid.toString(16)).slice(-2).toUpperCase() + '00', 4000, 0, true), pid);
            if (v !== null) { const f = fmtPid(pid, v); parts.push(OBD.PIDS[pid].name + ' ' + f.text + ' ' + f.unit); }
          }
          el('freezeValue', 'Caused by ' + dtc + (parts.length ? ' · ' + parts.join(' · ') : ''));
        }
      } catch (e) { el('freezeValue', 'Unavailable'); }
      say('Vehicle information request finished. What the car does not support is shown as not supported. Nothing was changed on the car.', 'ok');
    } catch (e) { say(e.message || String(e), 'bad'); }
    finally { end(); }
  }

  // ---------- wire up ----------
  btn.addEventListener('click', scan);
  $('connectBtn').addEventListener('click', connectToggle);
  async function setDemo(on) {
    if (!isNative || busy || on === demoOn) return;
    if (connectedAddr) await disconnectNow();
    demoOn = on; Obd = on ? demoPlugin : realObd; window.acdIsDemo = on;
    if (!Obd) { demoOn = false; Obd = demoPlugin; say('The Bluetooth part is not available.', 'bad'); return; }
    syncDemoUi();
    sel.innerHTML = '';
    await refresh();
    if (on) say('DEMO MODE: a simulated car. Tap Connect, then Scan car. Nothing here is real data.', 'ok');
  }
  function syncDemoUi() {
    const b = $('demoBtn'); if (b) { b.textContent = '🎬 Demo mode: ' + (demoOn ? 'ON' : 'off'); b.className = demoOn ? 'primary' : 'secondary'; if (!isNative) b.style.display = 'none'; }
    if (window.acdSetDemo) window.acdSetDemo(demoOn);
  }
  window.acdDemoOff = () => setDemo(false);
  $('demoBtn').addEventListener('click', () => setDemo(!demoOn));
  $('clearCodesBtn').addEventListener('click', clearCodes);
  $('testBtn').addEventListener('click', testAdapter);
  $('refreshBtn').addEventListener('click', refresh);
  $('findBtn').addEventListener('click', findAdapter);
  $('liveBtn').addEventListener('click', toggleLive);
  $('infoBtn').addEventListener('click', readVehicleInfo);
  if ($('diagClearCodesBtn')) $('diagClearCodesBtn').addEventListener('click', clearCodes);
  if ($('moduleScanBtn')) $('moduleScanBtn').addEventListener('click', scanModules);
  if ($('moduleScanShareBtn')) $('moduleScanShareBtn').addEventListener('click', shareModuleScan);
  if ($('deepScanBtn')) $('deepScanBtn').addEventListener('click', scanModulesDeep);
  if ($('deepScanStopBtn')) $('deepScanStopBtn').addEventListener('click', () => { deepScanCancel = true; });
  if ($('deepScanShareBtn')) $('deepScanShareBtn').addEventListener('click', shareDeepScan);
  setVoltUi(null); renderTests(); showConn(); syncDemoUi(); resetSteps();

  // Let the Diagnose screen trigger a real scan (no typing) and check connection state.
  window.acdIsConnected = () => !!connectedAddr;
  window.acdIsBusy = () => busy;
  window.acdScanFromDiagnose = () => scan(true);

  // Bug fix: the Android Bluetooth picker is a separate system screen. After pairing the
  // adapter there and coming back, the app's own paired-device list was stale until the user
  // force-closed and reopened the app (sometimes twice). Re-read the paired list ourselves
  // whenever the app becomes visible again, so it refreshes on its own.
  let lastRefreshAt = 0;
  function refreshOnReturn() {
    if (document.hidden || busy) return;
    const now = Date.now();
    if (now - lastRefreshAt < 1500) return; // avoid double-firing from both events at once
    lastRefreshAt = now;
    refresh();
  }
  document.addEventListener('visibilitychange', refreshOnReturn);
  window.addEventListener('focus', refreshOnReturn);
  window.addEventListener('pageshow', refreshOnReturn);

  (async () => {
    if (!OBD) { try { await load('obd.js'); OBD = window.OBD; } catch (e) { /* loaded on demand later */ } }
    const picked = await refresh();
    // Connect by itself when the adapter used last time is in the list.
    if (!demoOn && picked && saved() && sel.value === saved()) {
      wantLink = true;
      if (await begin(false)) {
        try { say('Connecting to your adapter…', ''); await prepare(true); say('Connected. Battery voltage is shown at the top right. Tap "Scan car" to read codes.', 'ok'); }
        catch (e) { say('Adapter not connected yet. Plug it into the car (ignition ON) and tap Connect. ' + (e.message ? '' : ''), ''); wantLink = false; }
        finally { end(); }
      }
    }
  })();
})();
