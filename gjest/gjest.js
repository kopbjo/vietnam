// Gjestesiden: postkort fra reisen – ett bilde og én linje fra hver av de reisende, hver dag.
// Ingen navn, datoer eller nøkler ligger i denne fila: tilkoblingen kommer fra invitasjonslenken (#i=…, lagres på enheten),
// og alt innhold hentes fra databasen etter innlogging. Bare gjester på familiens gjesteliste får lese (se firestore.rules).
(() => {
  "use strict";
  const $ = (s, r = document) => r.querySelector(s);
  const $$ = (s, r = document) => Array.from(r.querySelectorAll(s));
  const esc = (s) => String(s == null ? "" : s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const lagre = {
    get(k) { try { return localStorage.getItem(k); } catch { return null; } },
    set(k, v) { try { localStorage.setItem(k, v); } catch {} },
    del(k) { try { localStorage.removeItem(k); } catch {} },
  };
  const LS = { opp: "kg.oppsett", inn: "kg.inn", data: "kg.data", sett: "kg.sett", tips: "kg.tips", svar: "kg.svar", sveip: "kg.sveip" };
  const lesJson = (k, std) => { try { return JSON.parse(lagre.get(k) || "null") || std; } catch { return std; } };

  // ---------- enheten: iPhone/iPad, Android, åpnet fra hjemskjermen? ----------
  const UA = navigator.userAgent || "";
  const ER_IOS = /iPad|iPhone|iPod/.test(UA) || (/Macintosh/.test(UA) && navigator.maxTouchPoints > 1);
  const ER_ANDROID = /Android/.test(UA);
  const I_ANNEN_APP = /FBAN|FBAV|FB_IAB|Instagram|Messenger|Line\/|Snapchat/.test(UA); // lenken åpnet inne i en annen app: kan ikke legges på hjemskjermen derfra
  const HJEMSKJERM = (() => { try { return matchMedia("(display-mode: standalone)").matches || navigator.standalone === true; } catch { return false; } })();
  // Android og PC får manifestet (installerbar). iPhone/iPad får det ikke: da lagrer «Legg til på Hjem-skjerm» adressen slik den står –
  // med tilkoblingen i (se merkUrl) – og ikonet åpner riktig side selv om hjemskjerm-appen starter med tomt lager.
  if (!ER_IOS) { const l = document.createElement("link"); l.rel = "manifest"; l.href = "manifest.webmanifest"; document.head.appendChild(l); }

  // ---------- tilkobling fra invitasjonslenken ----------
  // #i=<base64url(JSON {k: apiKey, p: prosjekt, t: tittel, e: e-post})> – alene (invitasjonen) eller hengt på en side (#/album&i=…)
  function lesInvitasjon() {
    const m = location.hash.match(/[#&]i=([\w-]+)/);
    if (!m) return;
    try {
      const j = JSON.parse(new TextDecoder().decode(Uint8Array.from(atob(m[1].replace(/-/g, "+").replace(/_/g, "/")), (c) => c.charCodeAt(0))));
      if (j && j.k && j.p) lagre.set(LS.opp, JSON.stringify({ k: j.k, p: j.p, t: j.t || "", e: j.e || "" }));
    } catch {}
    const rest = location.hash.replace(/[#&]i=[\w-]+/, "");
    history.replaceState(null, "", location.pathname + (!HJEMSKJERM && rest.startsWith("#/") ? rest : "#/"));
  }
  lesInvitasjon();
  let OPP = lesJson(LS.opp, null); // {k, p, t, e}
  let INN = lesJson(LS.inn, null); // {rt, e, uid, g, n}
  const tom = () => ({ opp: null, kort: {}, lik: {}, hilsen: {}, s: {} });
  let DATA = lesJson(LS.data, tom());
  let FORRIGE = Number(lagre.get(LS.sett) || 0); // forrige besøk: kort etter dette er «nye»
  const renHash = () => (location.hash || "#/").replace(/&i=[\w-]+$/, "");
  const kobling = () => { // samme innhold som i invitasjonslenken (ingen passord, ingen innlogging)
    try { const b = new TextEncoder().encode(JSON.stringify({ k: OPP.k, p: OPP.p, t: OPP.t || "", e: (INN && INN.e) || OPP.e || "" })); let s = ""; for (const x of b) s += String.fromCharCode(x); return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, ""); } catch { return ""; }
  };
  // iPhone/iPad i nettleseren: la tilkoblingen følge med i adressen, så ikonet på Hjem-skjermen vet hvor det skal
  function merkUrl() {
    if (!ER_IOS || HJEMSKJERM || !OPP || !INN || !INN.g) return;
    const k = kobling(); if (!k) return;
    try { history.replaceState(history.state, "", location.pathname + renHash() + "&i=" + k); } catch {}
  }
  const API = () => `https://firestore.googleapis.com/v1/projects/${OPP.p}/databases/(default)/documents`;
  const ROT = () => `projects/${OPP.p}/databases/(default)/documents`;

  // ---------- innlogging ----------
  let TOK = null, TOKUT = 0;
  const lagreInn = () => lagre.set(LS.inn, JSON.stringify(INN));
  async function idPost(sti, body) {
    const r = await fetch(`https://identitytoolkit.googleapis.com/v1/${sti}?key=${OPP.k}`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) { const e = new Error((j.error && j.error.message) || "feil " + r.status); e.kode = (j.error && j.error.message) || ""; throw e; }
    return j;
  }
  async function token() {
    if (TOK && Date.now() < TOKUT) return TOK;
    if (!INN || !INN.rt) throw new Error("ikke innlogget");
    const r = await fetch("https://securetoken.googleapis.com/v1/token?key=" + OPP.k, { method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" }, body: "grant_type=refresh_token&refresh_token=" + encodeURIComponent(INN.rt) });
    if (r.status === 400) { loggUt(true); throw new Error("utlogget"); }
    if (!r.ok) throw new Error("token " + r.status);
    const j = await r.json(); TOK = j.id_token; TOKUT = Date.now() + (Number(j.expires_in || 3600) - 120) * 1000;
    INN.rt = j.refresh_token; lagreInn(); return TOK;
  }
  async function fs(metode, sti, body) {
    const r = await fetch(API() + sti, { method: metode, headers: { Authorization: "Bearer " + await token(), "Content-Type": "application/json" }, body: body ? JSON.stringify(body) : undefined });
    if (r.status === 404) return null;
    if (r.status === 401) TOK = null;
    if (!r.ok) { const e = new Error("firestore " + r.status); e.status = r.status; throw e; }
    return r.json();
  }
  // Firestore-verdier ⇄ JS
  function fra(v) {
    if (!v) return null;
    if ("stringValue" in v) return v.stringValue;
    if ("integerValue" in v) return Number(v.integerValue);
    if ("doubleValue" in v) return v.doubleValue;
    if ("booleanValue" in v) return v.booleanValue;
    if ("timestampValue" in v) return Date.parse(String(v.timestampValue).replace(/\.(\d{3})\d*Z$/, ".$1Z")) || 0;
    return null;
  }
  const felt = (doc) => { const o = {}; for (const [k, v] of Object.entries((doc && doc.fields) || {})) o[k] = fra(v); return o; };
  function til(x) {
    if (typeof x === "boolean") return { booleanValue: x };
    if (Number.isInteger(x)) return { integerValue: String(x) };
    if (typeof x === "number") return { doubleValue: x };
    if (x == null) return { nullValue: null };
    return { stringValue: String(x) };
  }
  const skriv = (sti, data, maske) => {
    const w = { update: { name: `${ROT()}/${sti}`, fields: Object.fromEntries(Object.entries(data).map(([k, v]) => [k, til(v)])) }, updateTransforms: [{ fieldPath: "s", setToServerValue: "REQUEST_TIME" }] };
    if (maske) w.updateMask = { fieldPaths: maske };
    return fs("POST", ":commit", { writes: [w] });
  };

  async function loggInn(e, p) {
    const j = await idPost("accounts:signInWithPassword", { email: e, password: p, returnSecureToken: true });
    INN = { rt: j.refreshToken, e: String(j.email || e).toLowerCase(), uid: j.localId };
    TOK = j.idToken; TOKUT = Date.now() + (Number(j.expiresIn || 3600) - 120) * 1000;
    lagreInn();
    await finnInngang();
  }
  async function finnInngang() {
    let d = null;
    try { d = await fs("GET", "/inngang/" + encodeURIComponent(INN.e)); } catch (e) { if (e.status !== 403) throw e; }
    if (!d) { const e = new Error("ikke-paa-lista"); e.kode = "IKKE_PAA_LISTA"; throw e; }
    const f = felt(d); INN.g = f.g; INN.n = f.n; lagreInn();
  }
  function loggUt(stille) {
    INN = null; TOK = null; DATA = tom(); lagre.del(LS.inn); lagre.del(LS.data);
    try { caches.delete("kg-bilder"); } catch {}
    BILDER.clear(); if (!stille) toast("Du er logget ut");
    tegn();
  }

  // ---------- henting (inkrementelt: bare det som er endret siden sist, med litt overlapp) ----------
  let henter = null, sistOppsett = 0;
  async function sporring(samling) {
    const q = { from: [{ collectionId: samling }] }, s = DATA.s[samling] || 0;
    if (s) q.where = { fieldFilter: { field: { fieldPath: "s" }, op: "GREATER_THAN", value: { timestampValue: new Date(s - 120000).toISOString() } } };
    const svar = await fs("POST", `/gjest/${INN.g}:runQuery`, { structuredQuery: q });
    let endret = false, maks = s;
    for (const x of svar || []) {
      if (!x.document) continue;
      const id = decodeURIComponent(x.document.name.split("/").pop()), f = felt(x.document);
      maks = Math.max(maks, f.s || 0);
      const her = DATA[samling][id];
      if (!her || her.s !== f.s) { DATA[samling][id] = f; endret = true; }
    }
    DATA.s[samling] = maks; return endret;
  }
  async function hent() {
    if (!INN || !INN.g || !navigator.onLine) return;
    if (henter) return henter;
    henter = (async () => {
      try {
        let endret = false;
        if (!DATA.opp || Date.now() - sistOppsett > 10 * 60e3) {
          const d = await fs("GET", `/gjest/${INN.g}/oppsett/reise`);
          if (d) { const j = felt(d).j; if (JSON.stringify(DATA.opp) !== j) { DATA.opp = JSON.parse(j); endret = true; } }
          sistOppsett = Date.now();
          let u = null;
          try { const x = await fs("GET", `/gjest/${INN.g}/utvidet/info`); if (x) u = JSON.parse(felt(x).j); } catch (e) { if (e.status !== 403) throw e; }
          if (JSON.stringify(DATA.utv || null) !== JSON.stringify(u)) { DATA.utv = u; endret = true; }
        }
        const r = await Promise.all(["kort", "lik", "hilsen"].map(sporring));
        endret = endret || r.some(Boolean);
        lagre.set(LS.data, JSON.stringify(DATA));
        if (endret) tegnTrygt();
      } catch (e) {
        if (e.status === 403) { // fjernet fra gjestelista
          try { await finnInngang(); } catch (e2) { if (e2.kode === "IKKE_PAA_LISTA") { loggUt(true); visFeilInn("Du har ikke lenger tilgang. Spør familien om en ny invitasjon."); } }
        }
      } finally { henter = null; }
    })();
    return henter;
  }

  // ---------- bilder: hentes når de vises, lagres på enheten ----------
  const BILDER = new Map(); // b → objekt-URL
  const BLAST = new Map();
  async function bilde(b) {
    if (BILDER.has(b)) return BILDER.get(b);
    if (BLAST.has(b)) return BLAST.get(b);
    const p = (async () => {
      const nok = new URL("kg-bilde/" + b, location.href).href; let c = null, blob = null;
      try { c = await caches.open("kg-bilder"); const r = await c.match(nok); if (r) blob = await r.blob(); } catch {}
      if (!blob) {
        const d = await fs("GET", `/gjest/${INN.g}/bilder/${b}`);
        if (!d) throw new Error("mangler");
        const bin = atob(felt(d).c), u = new Uint8Array(bin.length);
        for (let i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i);
        blob = new Blob([u], { type: "image/jpeg" });
        try { if (c) await c.put(nok, new Response(blob)); } catch {}
      }
      const url = URL.createObjectURL(blob); BILDER.set(b, url); return url;
    })();
    BLAST.set(b, p);
    try { return await p; } finally { BLAST.delete(b); }
  }
  async function fyll(el) {
    const b = el.dataset.b || el.dataset.fb; if (!b || el.dataset.ok) return; el.dataset.ok = "1";
    try {
      const url = await bilde(b);
      if (el.dataset.b) { el.onload = () => { el.classList.add("klar"); const l = el.parentElement && el.parentElement.querySelector(".laster"); if (l) l.remove(); }; el.src = url; }
      else el.style.backgroundImage = `url("${url}")`;
    } catch { delete el.dataset.ok; const l = el.parentElement && el.parentElement.querySelector(".laster"); if (l) l.textContent = "Fikk ikke hentet bildet"; }
  }
  const obs = "IntersectionObserver" in window ? new IntersectionObserver((xs) => xs.forEach((x) => { if (x.isIntersecting) { obs.unobserve(x.target); fyll(x.target); } }), { rootMargin: "600px 600px" }) : null;
  const fyllAlle = () => $$("[data-b],[data-fb]").forEach((el) => (obs ? obs.observe(el) : fyll(el)));

  // ---------- datoer og steder ----------
  const TZ = () => (DATA.opp && DATA.opp.tz) || "Asia/Ho_Chi_Minh";
  const idag = () => new Intl.DateTimeFormat("sv-SE", { timeZone: TZ(), year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());
  const dt = (d) => new Date(d + "T12:00:00Z");
  const pluss = (d, n) => { const x = dt(d); x.setUTCDate(x.getUTCDate() + n); return x.toISOString().slice(0, 10); };
  const mellom = (a, b) => Math.round((dt(b) - dt(a)) / 864e5);
  const pen = (d, uke = true) => new Intl.DateTimeFormat("nb-NO", { timeZone: "UTC", weekday: uke ? "long" : undefined, day: "numeric", month: "long" }).format(dt(d));
  const stor = (s) => s.charAt(0).toUpperCase() + s.slice(1);
  const kortDato = (d) => new Intl.DateTimeFormat("nb-NO", { timeZone: "UTC", day: "numeric", month: "short" }).format(dt(d)).replace(".", "");
  const steder = () => (DATA.opp && DATA.opp.steder) || [];
  const stedFor = (d) => steder().filter((s) => s.fra <= d && d <= s.til).sort((a, b) => (a.fra < b.fra ? 1 : -1))[0] || null;
  // v111: kort fra dager utenfor stedene (reisedagene dit og hjem) får egen gruppe i albumet – før ble de telt, men ikke vist
  const veiFor = (d) => {
    const st = steder(); if (!st.length) return { id: "underveis", navn: "Underveis" };
    const a = st.reduce((m, s) => (s.fra < m ? s.fra : m), st[0].fra), b = st.reduce((m, s) => (s.til > m ? s.til : m), st[0].til);
    return d < a ? { id: "vei-dit", navn: "På vei til Vietnam" } : d > b ? { id: "vei-hjem", navn: "På vei hjem" } : { id: "underveis", navn: "Underveis" };
  };
  const personer = () => (DATA.opp && DATA.opp.personer) || [];
  const navnPaa = (id) => (personer().find((p) => p.id === id) || {}).navn || "";
  const etikett = (d) => (d === idag() ? "I dag" : d === pluss(idag(), -1) ? "I går" : stor(pen(d)));
  const datoTekst = (d) => new Intl.DateTimeFormat("nb-NO", { timeZone: "UTC", day: "2-digit", month: "2-digit", year: "2-digit" }).format(dt(d)).replace(/\//g, ".");
  const utenAksent = (s) => String(s).normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/đ/g, "d").replace(/Đ/g, "D");

  // ---------- utvalg ----------
  const synlig = () => Object.entries(DATA.kort).filter(([, k]) => k && !k.x && k.b && k.d <= pluss(idag(), 1)).map(([id, k]) => ({ id, ...k })); // aldri kort fra fremtiden
  const rekkef = (a, b) => personer().findIndex((p) => p.id === a.hvem) - personer().findIndex((p) => p.id === b.hvem);
  const kortPaa = (d) => synlig().filter((k) => k.d === d).sort(rekkef);
  const dager = () => [...new Set(synlig().map((k) => k.d))].sort().reverse();
  const minId = () => (INN ? INN.e : "");
  const likFor = (id) => Object.values(DATA.lik).filter((l) => l.p === id && l.v === 1).sort((a, b) => (a.s || 0) - (b.s || 0));
  const hilsenFor = (id) => Object.entries(DATA.hilsen).filter(([, h]) => h.p === id && !h.x).map(([hid, h]) => ({ hid, ...h })).sort((a, b) => (a.s || 9e15) - (b.s || 9e15));
  const erNy = (k) => FORRIGE && k.s > FORRIGE;
  const erFam = (e) => /^familie:/.test(e || "");
  const albumRekkef = (a, b) => (a.d === b.d ? rekkef(a, b) : a.d < b.d ? -1 : 1);

  // ---------- svar til deg (v107): familiens hilsener på et kort etter at du selv har skrevet der ----------
  // En familiehilsen regnes som svar til dem som har skrevet på kortet siden forrige familiehilsen (kommer det to svar på rad, gjelder begge de samme).
  // Hva som er lest, huskes bare på enheten: {fra: bare svar nyere enn dette kan være uleste, sett: {hilsen-ID: 1}}.
  let SV = lesJson(LS.svar, null);
  if (!SV || typeof SV.fra !== "number") { SV = { fra: FORRIGE || Date.now(), sett: {} }; lagre.set(LS.svar, JSON.stringify(SV)); }
  const NYSVAR = new Set(); // lest i denne økta – beholder markeringen til siden lukkes
  function svarFor(id) {
    const meg = minId(), ut = []; let venter = new Set(), sist = new Set();
    for (const h of hilsenFor(id)) {
      if (!h.s) continue;
      if (erFam(h.e)) { if (venter.size) { sist = venter; venter = new Set(); } if (sist.has(meg)) ut.push(h); }
      else venter.add(h.e);
    }
    return ut;
  }
  const ulesteSvar = (id) => svarFor(id).filter((h) => h.s > SV.fra && !SV.sett[h.hid]);
  function svarLest(id) {
    const U = ulesteSvar(id); if (!U.length) return;
    for (const h of U) { SV.sett[h.hid] = 1; NYSVAR.add(h.hid); }
    for (const hid of Object.keys(SV.sett)) if (!DATA.hilsen[hid]) delete SV.sett[hid];
    lagre.set(LS.svar, JSON.stringify(SV));
  }
  const ogListe = (L) => (L.length < 2 ? L.join("") : L.slice(0, -1).join(", ") + " og " + L[L.length - 1]);

  // ---------- siden sist (v107): det som er nytt siden forrige besøk, øverst på forsiden ----------
  function sidenNaar(ms) {
    const dag = (x) => { const d = new Date(x); return `${d.getFullYear()}-${to(d.getMonth() + 1)}-${to(d.getDate())}`; };
    const n = mellom(dag(ms), dag(Date.now())), d = new Date(ms);
    if (n <= 0) return `i dag kl. ${to(d.getHours())}:${to(d.getMinutes())}`;
    if (n === 1) return "i går";
    if (n < 7) return new Intl.DateTimeFormat("nb-NO", { weekday: "long" }).format(d);
    return new Intl.DateTimeFormat("nb-NO", { day: "numeric", month: "long" }).format(d);
  }
  const kortLenke = (k, bak) => `#/dag/${esc(k.d)}/${esc(k.hvem)}${bak ? "/bak" : ""}`;
  function sidenSistHtml() {
    const K = synlig(), paa = new Map(K.map((k) => [k.id, k]));
    const svar = K.flatMap((k) => ulesteSvar(k.id).map((h) => ({ h, k }))).sort((a, b) => b.h.s - a.h.s), svarId = new Set(svar.map((x) => x.h.hid));
    const nyeKort = FORRIGE ? K.filter(erNy).sort(albumRekkef) : [];
    const nyeHils = FORRIGE ? Object.entries(DATA.hilsen).filter(([hid, h]) => h && !h.x && paa.has(h.p) && h.e !== minId() && (h.s || 0) > FORRIGE && !svarId.has(hid)).map(([, h]) => h).sort((a, b) => b.s - a.s) : [];
    if (!svar.length && !nyeKort.length && !nyeHils.length) return "";
    const biter = [];
    if (svar.length) {
      const navn = [...new Set(svar.map((x) => x.h.n))];
      biter.push(`<a class="ss-bit svar" href="${kortLenke(svar[0].k, true)}">${IK.brev}<span><b>${esc(ogListe(navn))}</b> har svart deg</span></a>`);
    }
    if (nyeKort.length) {
      const dg = [...new Set(nyeKort.map((k) => k.d))], d0 = dager()[0];
      const tekst = `<b>${nyeKort.length}</b> ${nyeKort.length === 1 ? "nytt kort" : "nye kort"}${dg.length > 1 ? ` fra ${dg.length} dager` : ""}`;
      biter.push(dg.length === 1 && dg[0] === d0 ? `<button class="ss-bit" data-hopp="${esc(nyeKort[0].hvem)}">${IK.dag}<span>${tekst}</span></button>` : `<a class="ss-bit" href="#/dag/${esc(dg[0])}">${IK.dag}<span>${tekst}</span></a>`);
    }
    if (nyeHils.length) {
      const k = paa.get(nyeHils[0].p);
      biter.push(`<a class="ss-bit" href="${kortLenke(k, true)}">${IK.hjerte}<span><b>${nyeHils.length}</b> ${nyeHils.length === 1 ? "ny hilsen" : "nye hilsener"}</span></a>`);
    }
    return `<section class="ss" aria-label="Nytt siden sist"><h2>${FORRIGE ? `Siden sist <small>· ${esc(sidenNaar(FORRIGE))}</small>` : "Nytt til deg"}</h2><div class="ss-rad">${biter.join("")}</div></section>`;
  }

  // ---------- tips om hjemskjermen (v107): vises til det er gjort, skjult eller sett fire dager ----------
  let TIPS = null, TIPS_AAPEN = false, INSTALLER = null;
  function tipsVis() {
    if (TIPS != null) return TIPS;
    const T = lesJson(LS.tips, {}), d = new Date().toDateString();
    if (HJEMSKJERM || I_ANNEN_APP || T.x) return (TIPS = false);
    if (T.d !== d) { if ((T.n || 0) >= 4) return (TIPS = false); T.n = (T.n || 0) + 1; T.d = d; lagre.set(LS.tips, JSON.stringify(T)); }
    return (TIPS = true);
  }
  const DEL_IKON = '<svg class="del-ikon" viewBox="0 0 24 24" aria-label="Del-knappen" role="img"><path d="M12 15V3.5M8 7l4-4 4 4M6.5 11H5.2A1.2 1.2 0 0 0 4 12.2v7.6A1.2 1.2 0 0 0 5.2 21h13.6a1.2 1.2 0 0 0 1.2-1.2v-7.6a1.2 1.2 0 0 0-1.2-1.2h-1.3"/></svg>';
  const PLUSS_IKON = '<svg class="del-ikon" viewBox="0 0 24 24" aria-hidden="true"><rect x="4" y="4" width="16" height="16" rx="4"/><path d="M12 8.5v7M8.5 12h7"/></svg>';
  function tipsHtml() {
    if (!tipsVis()) return "";
    let tittel, ingress, steg = "", knapp = "";
    if (ER_IOS) {
      tittel = "Legg postkortene på Hjem‑skjermen"; ingress = "Da er de ett trykk unna – som en app.";
      steg = `<ol class="tips-steg"><li>Trykk på Del-knappen ${DEL_IKON} i nettleseren.<small>Ser du den ikke? Trykk på <b>•••</b> først.</small></li>
        <li>Velg <b>Legg til på Hjem‑skjerm</b> ${PLUSS_IKON}<small>Bla litt ned i lista hvis du ikke ser det.</small></li>
        <li>Åpne <b>Postkort</b> fra Hjem‑skjermen og logg inn én gang til.<small>Samme e-post og passord som i invitasjonen.</small></li></ol>`;
      knapp = `<button class="knapp tips-vis" data-tips="vis" aria-expanded="${TIPS_AAPEN}">${TIPS_AAPEN ? "Skjul stegene" : "Vis hvordan"}</button>`;
    } else if (ER_ANDROID) {
      tittel = "Legg postkortene på startskjermen"; ingress = "Da er de ett trykk unna – som en app.";
      steg = `<ol class="tips-steg"><li>Trykk på menyen <b>⋮</b> øverst til høyre i nettleseren.</li><li>Velg <b>Legg til på startskjermen</b> (eller <b>Installer app</b>).</li></ol>`;
      knapp = INSTALLER ? `<button class="knapp tips-vis" data-tips="installer">Legg til nå</button>` : `<button class="knapp tips-vis" data-tips="vis" aria-expanded="${TIPS_AAPEN}">${TIPS_AAPEN ? "Skjul stegene" : "Vis hvordan"}</button>`;
    } else {
      tittel = "Lagre siden som bokmerke"; ingress = `Trykk <b>${/Mac/.test(UA) ? "⌘ D" : "Ctrl + D"}</b>, så finner du lett tilbake til postkortene.`;
      if (INSTALLER) knapp = `<button class="knapp tips-vis" data-tips="installer">Installer som app</button>`;
    }
    return `<section class="tips${TIPS_AAPEN ? " åpen" : ""}" aria-label="Tips"><div class="tips-ikon" aria-hidden="true"><img src="ikon-180.png" alt="" width="44" height="44"></div>
      <div class="tips-tekst"><h2>${tittel}</h2><p>${ingress}</p></div>
      <div class="tips-knapper">${knapp}<button class="tips-lukk" data-tips="skjul" aria-label="Skjul tipset">Ikke nå</button></div>
      ${TIPS_AAPEN ? steg : ""}</section>`;
  }
  window.addEventListener("beforeinstallprompt", (e) => { e.preventDefault(); INSTALLER = e; const el = $(".tips"); if (el) { const t = document.createElement("div"); t.innerHTML = tipsHtml(); if (t.firstElementChild) el.replaceWith(t.firstElementChild); } });
  window.addEventListener("appinstalled", () => { INSTALLER = null; TIPS = false; lagre.set(LS.tips, JSON.stringify({ x: 1 })); const el = $(".tips"); if (el) el.remove(); });

  // ---------- grafikk ----------
  const IK = {
    hjerte: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 20.5s-7.3-4.5-9.4-9C1.2 8.3 3.1 5 6.5 5c2 0 3.6 1.2 4.5 2.6C11.9 6.2 13.5 5 15.5 5c3.4 0 5.3 3.3 3.9 6.5-2.1 4.5-7.4 9-7.4 9Z"/></svg>',
    brev: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><rect x="3" y="5" width="18" height="14" rx="2"/><path d="m3 7 9 6 9-6"/></svg>',
    snu: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 12a8 8 0 0 1 14-5.3M20 4v4h-4M20 12a8 8 0 0 1-14 5.3M4 20v-4h4"/></svg>',
    dag: '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="4" y="5" width="16" height="14" rx="1.5"/><path d="M4 9h16M15 13l3 3"/></svg>',
    kart: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M9 4 3 6v14l6-2 6 2 6-2V4l-6 2-6-2Zm0 0v14m6-12v14"/></svg>',
    album: '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="4" y="3" width="16" height="18" rx="2"/><path d="M8 3v18"/></svg>',
    tlf: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6.6 3.5h2.6l1.4 4.2-2 1.5a12 12 0 0 0 6.2 6.2l1.5-2 4.2 1.4v2.6a2.1 2.1 0 0 1-2.3 2.1A17.4 17.4 0 0 1 4.5 5.8 2.1 2.1 0 0 1 6.6 3.5Z"/></svg>',
    fly: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M10.5 21h2l4-7.5h4.2a1.5 1.5 0 0 0 0-3h-4.2l-4-7.5h-2l2 7.5H8L6.5 8.5H4.8l1 3.5-1 3.5h1.7L8 13.5h4.5l-2 7.5Z"/></svg>',
    hus: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3.5 11 12 4l8.5 7M6 9.5V20h12V9.5M10 20v-5.5h4V20"/></svg>',
    spill: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M8 5.2v13.6a.6.6 0 0 0 .9.5l11-6.8a.6.6 0 0 0 0-1L8.9 4.7a.6.6 0 0 0-.9.5Z" fill="currentColor"/></svg>',
    pause: '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="6.5" y="5" width="4" height="14" rx="1" fill="currentColor"/><rect x="13.5" y="5" width="4" height="14" rx="1" fill="currentColor"/></svg>',
    venstre: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M14.5 5 8 12l6.5 7" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/></svg>',
    hoyre: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M9.5 5 16 12l-6.5 7" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/></svg>',
  };
  const frim = (b, txt, v, stil = "") => `<div class="frim" style="${stil}" aria-hidden="true"><div class="i" ${b ? `data-fb="${esc(b)}"` : ""}><span>${esc(txt)}</span><em>${esc(v)}</em></div></div>`;
  let stN = 0;
  function stempel(sted, d, farge = "currentColor", stil = "") {
    const id = "st" + (++stN);
    return `<svg class="stempel" style="color:var(--blekk);${stil}" width="150" height="86" viewBox="0 0 150 86" aria-hidden="true"><defs><path id="${id}" d="M43 43m-30 0a30 30 0 1 1 60 0a30 30 0 1 1 -60 0"/></defs>
      <circle cx="43" cy="43" r="38" fill="none" stroke="${farge}" stroke-width="1.6"/><circle cx="43" cy="43" r="26" fill="none" stroke="${farge}" stroke-width="1"/>
      <text font-family="Be Vietnam Pro, sans-serif" font-size="8.5" font-weight="700" fill="${farge}" letter-spacing="1.5"><textPath href="#${id}">${esc(String(sted).toUpperCase())} · VIỆT NAM ·</textPath></text>
      <text x="43" y="47" text-anchor="middle" font-family="Be Vietnam Pro, sans-serif" font-size="11" font-weight="700" fill="${farge}">${esc(d)}</text>
      ${[0, 1, 2, 3].map((i) => `<path d="M84 ${26 + i * 10}q8 -5 16 0t16 0t16 0t16 0" fill="none" stroke="${farge}" stroke-width="1.4"/>`).join("")}</svg>`;
  }
  // Tegnede frimerker til innloggingen (ingen bilder fra reisen før man er logget inn)
  const MOTIV = {
    lykt: '<svg viewBox="0 0 100 120"><rect width="100" height="120" fill="#1d2b45"/><circle cx="20" cy="18" r="1" fill="#fff8"/><circle cx="80" cy="30" r="1.2" fill="#fff8"/><circle cx="62" cy="12" r=".8" fill="#fff8"/><path d="M50 8v14" stroke="#c3923a" stroke-width="1.5"/><ellipse cx="50" cy="56" rx="26" ry="31" fill="#e2553f"/><ellipse cx="50" cy="56" rx="17" ry="27" fill="#ff8a5c" opacity=".7"/><ellipse cx="50" cy="56" rx="7" ry="22" fill="#ffd27a" opacity=".8"/><rect x="38" y="20" width="24" height="7" rx="2" fill="#c3923a"/><rect x="38" y="85" width="24" height="7" rx="2" fill="#c3923a"/><path d="M44 92l-3 14M50 92v16M56 92l3 14" stroke="#c3923a" stroke-width="1.5"/></svg>',
    bukt: '<svg viewBox="0 0 120 100"><defs><linearGradient id="hv" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#f6d9a8"/><stop offset="1" stop-color="#e9b78a"/></linearGradient></defs><rect width="120" height="100" fill="url(#hv)"/><circle cx="88" cy="28" r="10" fill="#fff3d6"/><path d="M0 70 C8 30 18 28 22 70 Z M18 70 C26 20 40 18 44 70 Z M60 70 C64 40 72 36 78 70 Z M86 70 C90 46 100 44 104 70Z" fill="#3f6b5f"/><path d="M30 70 C34 44 44 42 50 70 Z" fill="#2e5247"/><rect y="70" width="120" height="30" fill="#5d8c88"/><path d="M48 82h26l-4 6H52Z" fill="#7a3d22"/><path d="M60 82V64l10 16" fill="#f4ecdc"/><path d="M0 78h120M10 90h40M70 94h40" stroke="#ffffff55" stroke-width="1"/></svg>',
    hatt: '<svg viewBox="0 0 100 120"><rect width="100" height="120" fill="#2e6b5a"/><path d="M0 92 Q50 70 100 92 V120 H0Z" fill="#6aa86a"/><path d="M0 100 Q50 84 100 102 V120 H0Z" fill="#8cc07a"/><path d="M14 74 L50 34 L86 74 Z" fill="#e8cf96"/><path d="M14 74 Q50 82 86 74" fill="none" stroke="#b58f4c" stroke-width="2"/><path d="M50 34 L38 74M50 34 L62 74M50 34 L26 74M50 34 L74 74" stroke="#c7a568" stroke-width="1"/></svg>',
    flagg: '<svg viewBox="0 0 100 100"><rect width="100" height="100" fill="#f6d9a8"/><path d="M0 78 Q30 62 60 74 T100 70 V100 H0Z" fill="#6aa86a"/><path d="M0 88 Q40 76 100 86 V100 H0Z" fill="#4f8f5a"/><path d="M30 86 V18" stroke="#5b4630" stroke-width="2.5"/><path d="M31 20 C44 14 54 26 72 20 L72 50 C54 56 44 44 31 50Z" fill="#DA251D"/><polygon points="51.5,25 54.4,32.6 62.3,32.9 56.1,37.8 58.3,45.4 51.5,41 44.7,45.4 46.9,37.8 40.7,32.9 48.6,32.6" fill="#FFDD00"/></svg>',
    lotus: '<svg viewBox="0 0 100 100"><rect width="100" height="100" fill="#f3d6d0"/><path d="M50 74 C34 64 30 44 50 28 C70 44 66 64 50 74Z" fill="#e58aa0"/><path d="M50 74 C30 72 18 56 22 42 C38 46 48 58 50 74Z" fill="#d86c88"/><path d="M50 74 C70 72 82 56 78 42 C62 46 52 58 50 74Z" fill="#d86c88"/><path d="M14 80 Q50 66 86 80" fill="none" stroke="#3f7d5f" stroke-width="3"/><circle cx="50" cy="60" r="4" fill="#f2c45a"/></svg>',
  };
  // Vietnams flagg (rødt med gul stjerne) – med litt stoff-skygge
  const STJERNE = (cx, cy, r) => Array.from({ length: 10 }, (_, i) => { const a = -Math.PI / 2 + (i * Math.PI) / 5, rr = i % 2 ? r * 0.382 : r; return `${(cx + rr * Math.cos(a)).toFixed(2)},${(cy + rr * Math.sin(a)).toFixed(2)}`; }).join(" ");
  const flagg = (cls = "flagg") => `<svg class="${cls}" viewBox="0 0 30 20" role="img" aria-label="Vietnams flagg"><defs><linearGradient id="fl-sk" x1="0" x2="1"><stop offset="0" stop-color="#fff" stop-opacity="0"/><stop offset=".35" stop-color="#fff" stop-opacity=".18"/><stop offset=".55" stop-color="#000" stop-opacity=".08"/><stop offset=".8" stop-color="#fff" stop-opacity=".12"/><stop offset="1" stop-color="#000" stop-opacity=".1"/></linearGradient></defs><rect width="30" height="20" rx="1.2" fill="#DA251D"/><polygon points="${STJERNE(15, 10.4, 6)}" fill="#FFDD00"/><rect width="30" height="20" rx="1.2" fill="url(#fl-sk)"/></svg>`;
  const TR = {
    fly: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M21 15.5v-2L13.5 9V4a1.5 1.5 0 0 0-3 0v5L3 13.5v2l7.5-2.3V18l-2 1.5V21l3.5-1 3.5 1v-1.5l-2-1.5v-4.8z"/></svg>',
    bil: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 16V11l2-4.5h10L19 11v5M5 16h14M5 16v2.5M19 16v2.5M3.5 11h17"/><circle cx="8" cy="13.5" r=".9"/><circle cx="16" cy="13.5" r=".9"/></svg>',
    bat: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 16.5 5 20h14l2-3.5zM6 16.5V11h12v5.5M9 11V7h6v4M12 4v3"/></svg>',
  };
  const tegnetFrim = (motiv, txt, v, stil) => `<div class="frim" style="${stil}" aria-hidden="true"><div class="i">${MOTIV[motiv]}<span>${esc(txt)}</span><em>${esc(v)}</em></div></div>`;

  // ---------- reisebrettet (v98): klokka i Vietnam, hvor vi er nå, været, nedtelling og kilometer reist ----------
  // Etappene (tider, km), stedene og byene i Norge kommer fra oppsettet bak innloggingen – ingenting av det står i koden.
  // Været hentes fra Open-Meteo (uten nøkkel) og mellomlagres 20 min. Alt tikker lokalt hvert sekund uten å tegne siden på nytt.
  const VN_TZ = "Asia/Ho_Chi_Minh", NO_TZ = "Europe/Oslo";
  const rolig = () => { try { return matchMedia("(prefers-reduced-motion: reduce)").matches; } catch { return false; } };
  const etapper = () => ((DATA.opp && DATA.opp.etapper) || []).map((e) => ({ ...e, a: Date.parse(e.t0), b: Date.parse(e.t1) })).filter((e) => e.a && e.b).sort((x, y) => x.a - y.a);
  function tzDeler(tz, ms = Date.now()) {
    const p = {}; for (const x of new Intl.DateTimeFormat("en-GB", { timeZone: tz, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit", hourCycle: "h23" }).formatToParts(new Date(ms))) p[x.type] = Number(x.value);
    return p;
  }
  const tzOff = (tz, ms = Date.now()) => { const p = tzDeler(tz, ms); return Math.round((Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second) - Math.floor(ms / 1000) * 1000) / 60000); };
  const to = (n) => String(n).padStart(2, "0");
  const kl = (tz, ms) => { const p = tzDeler(tz, ms); return `${to(p.hour)}:${to(p.minute)}`; };
  const klIso = (iso) => String(iso).slice(11, 16); // lokal tid slik den står i etappen
  const tusen = (n) => Math.round(n).toLocaleString("nb-NO").replace(/\s/g, " ");
  const varighet = (ms) => { const m = Math.max(0, Math.round(ms / 60000)), d = Math.floor(m / 1440), t = Math.floor((m % 1440) / 60), mm = m % 60; return d ? `${d} d ${t} t` : t ? `${t} t ${mm} min` : `${mm} min`; };
  const stedNavn = (id) => (steder().find((s) => s.id === id) || {}).navn || "";

  // Hvor er vi nå? fase: for · lufta · vei · stopp (mellomstopp) · bytte (flybytte) · venter (på flyplassen) · her · hjemme
  function reiseStatus(ms = Date.now()) {
    const E = etapper(); if (!E.length) return null;
    const tot = E.reduce((s, e) => s + (e.km || 0), 0);
    let km = 0, cur = null, sist = null;
    for (const e of E) {
      if (ms >= e.b) { km += e.km || 0; sist = e; continue; }
      if (ms >= e.a) { const f = (ms - e.a) / (e.b - e.a); km += (e.km || 0) * f; cur = { e, f }; }
      break;
    }
    const neste = E.find((e) => e.a > ms) || null;
    const fase = cur ? (cur.e.type === "fly" ? "lufta" : "vei") : !sist ? "for" : sist === E[E.length - 1] ? "hjemme" : sist.bytte ? "bytte" : sist.venter ? "venter" : !sist.sted ? "stopp" : "her";
    return { E, tot, km, cur, sist, neste, fase };
  }
  const FASE = { for: "Fortsatt hjemme", lufta: "I lufta", vei: "På vei", stopp: "Mellomstopp", bytte: "Flybytte", venter: "På flyplassen", her: "Her er vi nå", hjemme: "Hjemme igjen" };

  // Hvor været og sola skal hentes for «der vi er»
  function vaerSted(R) {
    const st = steder(), forste = st[0], siste = st[st.length - 1];
    if (!R) { const s = stedFor(idag()) || forste; return s ? { navn: s.navn, lat: s.lat, lon: s.lon } : null; }
    if (R.fase === "for") return forste ? { navn: forste.navn, lat: forste.lat, lon: forste.lon, merk: "første stopp" } : null;
    if (R.fase === "hjemme") return siste ? { navn: siste.navn, lat: siste.lat, lon: siste.lon } : null;
    if (R.cur) return { navn: R.cur.e.til, lat: R.cur.e.pos[0], lon: R.cur.e.pos[1], merk: "dit vi skal" };
    if (R.fase === "her") { const s = st.find((x) => x.id === R.sist.sted); if (s) return { navn: s.navn, lat: s.lat, lon: s.lon }; }
    return { navn: R.sist.til.replace(/ lufthavn$/, ""), lat: R.sist.pos[0], lon: R.sist.pos[1] };
  }

  // ----- været (Open-Meteo, flere steder i én forespørsel) -----
  let VAER = lesJson("kg.vaer", null), vaerGaar = null;
  const vaerSteder = (R) => { const v = vaerSted(R), n = (DATA.opp && DATA.opp.norge) || []; return v ? [v, ...n] : n; };
  const vaerNok = (L) => L.map((p) => `${(+p.lat).toFixed(2)},${(+p.lon).toFixed(2)}`).join(";");
  async function hentVaer(L) {
    if (!L.length || !navigator.onLine || vaerGaar) return;
    const nok = vaerNok(L);
    if (VAER && VAER.nok === nok && Date.now() - VAER.t < 20 * 60e3) return;
    vaerGaar = (async () => {
      try {
        const q = `latitude=${L.map((p) => p.lat).join(",")}&longitude=${L.map((p) => p.lon).join(",")}&current=temperature_2m,weather_code,is_day&daily=sunrise,sunset&timezone=auto&forecast_days=1`;
        const r = await fetch("https://api.open-meteo.com/v1/forecast?" + q, { referrerPolicy: "no-referrer" });
        if (!r.ok) throw new Error("vær " + r.status);
        let j = await r.json(); if (!Array.isArray(j)) j = [j];
        const min = (s) => { const m = String(s || "").match(/T(\d\d):(\d\d)/); return m ? +m[1] * 60 + +m[2] : null; };
        VAER = { nok, t: Date.now(), r: j.map((x) => ({ t: x.current && x.current.temperature_2m, k: x.current && x.current.weather_code, dag: x.current ? !!x.current.is_day : true })),
          sol: [min(j[0].daily && j[0].daily.sunrise && j[0].daily.sunrise[0]), min(j[0].daily && j[0].daily.sunset && j[0].daily.sunset[0])] };
        lagre.set("kg.vaer", JSON.stringify(VAER));
        const el = $("#rb-vaer"); if (el) { el.innerHTML = vaerInnhold(reiseStatus()); }
        brettTikk(true);
      } catch {} finally { vaerGaar = null; }
    })();
  }
  // WMO-kode → [tekst, ikon]
  function vaerKode(k, dag = true) {
    if (k == null) return ["", "sky"];
    if (k === 0) return ["Klart", dag ? "sol" : "maane"];
    if (k <= 2) return [k === 1 ? "Nesten klart" : "Lettskyet", dag ? "solsky" : "maanesky"];
    if (k === 3) return ["Overskyet", "sky"];
    if (k <= 48) return ["Tåke", "take"];
    if (k <= 57) return ["Yr", "regn"];
    if (k <= 67) return ["Regn", "regn"];
    if (k <= 77) return ["Snø", "sno"];
    if (k <= 82) return ["Regnbyger", "regn"];
    if (k <= 86) return ["Snøbyger", "sno"];
    return ["Torden", "torden"];
  }
  const VIK = {
    sol: '<circle cx="12" cy="12" r="4.2"/><path d="M12 2.5v2.2M12 19.3v2.2M2.5 12h2.2M19.3 12h2.2M5.3 5.3l1.6 1.6M17.1 17.1l1.6 1.6M5.3 18.7l1.6-1.6M17.1 6.9l1.6-1.6"/>',
    maane: '<path d="M19.5 14.2A7.8 7.8 0 1 1 9.8 4.5a6.3 6.3 0 0 0 9.7 9.7Z"/>',
    sky: '<path d="M7 18.5h10.2a4 4 0 0 0 .4-8 5.6 5.6 0 0 0-10.8 1.4A3.3 3.3 0 0 0 7 18.5Z"/>',
    solsky: '<path d="M8.6 3.2v1.6M3.4 8.4H5M4.9 4.7l1.1 1.1M12.3 4.7l-1.1 1.1"/><path d="M5.9 10.4a3 3 0 0 1 5.5-1.9"/><path d="M8.5 19.5h9a3.6 3.6 0 0 0 .3-7.2 5 5 0 0 0-9.6 1.2 3 3 0 0 0 .3 6Z"/>',
    maanesky: '<path d="M11.8 7.2A4.6 4.6 0 0 1 6 11.6a4.6 4.6 0 0 0 5.8-4.4Z"/><path d="M8.5 19.5h9a3.6 3.6 0 0 0 .3-7.2 5 5 0 0 0-9.6 1.2 3 3 0 0 0 .3 6Z"/>',
    regn: '<path d="M7 15h10.2a3.8 3.8 0 0 0 .4-7.6 5.4 5.4 0 0 0-10.4 1.3A3.2 3.2 0 0 0 7 15Z"/><path d="M8.5 18l-1 2.5M12.5 18l-1 2.5M16.5 18l-1 2.5"/>',
    sno: '<path d="M7 14.5h10.2a3.8 3.8 0 0 0 .4-7.6 5.4 5.4 0 0 0-10.4 1.3A3.2 3.2 0 0 0 7 14.5Z"/><path d="M8.5 18.2h.01M12 19.8h.01M15.5 18.2h.01M10.2 21.4h.01M13.8 21.4h.01" stroke-width="2.6"/>',
    torden: '<path d="M7 14.5h10.2a3.8 3.8 0 0 0 .4-7.6 5.4 5.4 0 0 0-10.4 1.3A3.2 3.2 0 0 0 7 14.5Z"/><path d="m12.8 15.5-2.3 3.5h3l-2 3.2"/>',
    take: '<path d="M4 9h16M6 12.5h12M4 16h16M7 19.5h10"/>',
  };
  const vIkon = (n) => `<svg class="vik" viewBox="0 0 24 24" aria-hidden="true">${VIK[n] || VIK.sky}</svg>`;
  function vaerInnhold(R) {
    const L = vaerSteder(R), V = VAER && VAER.nok === vaerNok(L) ? VAER.r : null;
    const rad = (p, i) => { const v = V && V[i], [txt, ik] = vaerKode(v && v.k, v ? v.dag : true), t = v && v.t != null ? Math.round(v.t) : null;
      return `<div class="rb-vr${i ? "" : " hoved"}">${vIkon(ik)}<b class="rb-gr">${t == null ? "–" : `${t}°`}</b><span class="rb-vn"><b>${esc(p.navn)}</b><small>${esc([txt, i === 0 ? p.merk : ""].filter(Boolean).join(" · ") || " ")}</small></span></div>`; };
    let skala = "", diff = "";
    if (V && V[0] && V[0].t != null && L.length > 1) {
      const lo = -20, hi = 38, pos = (t) => Math.max(0, Math.min(100, ((t - lo) / (hi - lo)) * 100));
      const nor = L.slice(1).map((p, i) => ({ p, t: V[i + 1] && V[i + 1].t })).filter((x) => x.t != null);
      let forrige = -99;
      skala = `<div class="rb-skala" aria-hidden="true"><div class="rb-bar"></div>
        <span class="rb-m vn" style="left:${pos(V[0].t).toFixed(1)}%"><i></i><em>${esc(L[0].navn)}</em></span>
        ${nor.sort((a, b) => a.t - b.t).map((x) => { const l = pos(x.t), lav = l - forrige < 16; forrige = lav ? -99 : l; return `<span class="rb-m no${lav ? " lav" : ""}" style="left:${l.toFixed(1)}%"><i></i><em>${esc(x.p.navn)}</em></span>`; }).join("")}
        <span class="rb-s0" style="left:${pos(0).toFixed(1)}%">0°</span></div>`;
      const n0 = nor.find((x) => x.p === L[1]);
      if (n0) { const d = Math.round(V[0].t - n0.t); diff = d >= 2 ? `${d} grader varmere enn i ${esc(n0.p.navn)}` : d <= -2 ? `${-d} grader kaldere enn i ${esc(n0.p.navn)}` : `Like varmt som i ${esc(n0.p.navn)}`; }
    }
    return `<div class="rb-et">Været nå</div><div class="rb-vliste">${L.map(rad).join("")}</div>${skala}${diff ? `<p class="rb-hand">${diff}</p>` : V ? "" : `<p class="rb-liten">Henter været …</p>`}`;
  }

  // ----- himmelen over Vietnam: farger, sol og måne etter klokka der -----
  function himmel(m) {
    const sr = (VAER && VAER.sol && VAER.sol[0]) || 375, ss = (VAER && VAER.sol && VAER.sol[1]) || 1050;
    const t = m < sr - 50 || m > ss + 50 ? "natt" : m < sr + 50 ? "gry" : m > ss - 55 ? "skumring" : "dag";
    const dagLengde = ss - sr + 80, nattLengde = 1440 - dagLengde;
    const sol = m >= sr - 40 && m <= ss + 40, u = sol ? (m - (sr - 40)) / dagLengde : (((m - (ss + 40)) % 1440) + 1440) % 1440 / nattLengde;
    return { t, sol, u: Math.max(0, Math.min(1, u)), sr, ss };
  }
  const himmelXY = (u) => [206 + u * 138, 160 - Math.sin(u * Math.PI) * 86]; // høyre halvdel – teksten står til venstre
  const STJ = [[22, 18, 1], [48, 44, .7], [70, 12, .9], [96, 32, .6], [120, 20, 1.1], [142, 52, .7], [168, 14, .8], [190, 38, .6], [214, 22, 1], [240, 48, .7], [262, 12, .9], [288, 30, .6], [312, 20, 1.1], [336, 46, .7], [358, 16, .8], [384, 34, .6], [30, 70, .6], [110, 74, .5], [206, 70, .6], [300, 66, .5], [372, 76, .6]];
  function sceneSvg() {
    return `<svg class="rb-scene" viewBox="0 0 400 220" preserveAspectRatio="xMidYMax slice" aria-hidden="true"><defs>
      <linearGradient id="rbH" x1="0" y1="0" x2="0" y2="1"><stop offset="0" class="h0"/><stop offset=".62" class="h1"/><stop offset="1" class="h2"/></linearGradient>
      <radialGradient id="rbG"><stop offset="0" class="g0"/><stop offset="1" class="g1"/></radialGradient>
      <linearGradient id="rbV" x1="0" y1="0" x2="0" y2="1"><stop offset="0" class="v0"/><stop offset="1" class="v1"/></linearGradient>
      <mask id="rbMm"><rect x="-20" y="-20" width="40" height="40" fill="#fff"/><circle cx="5.5" cy="-3.5" r="9.5" fill="#000"/></mask></defs>
      <rect width="400" height="220" fill="url(#rbH)"/>
      <g class="rb-stj">${STJ.map(([x, y, r], i) => `<circle cx="${x}" cy="${y}" r="${r}" style="animation-delay:${(i * 0.37) % 3}s"/>`).join("")}</g>
      <g class="rb-sol"><circle r="34" fill="url(#rbG)"/><circle class="kjerne" r="11"/></g>
      <g class="rb-maane"><circle r="10" class="kjerne" mask="url(#rbMm)"/></g>
      <path class="f3" d="M0 168C10 150 16 118 30 116S44 150 52 152C60 120 70 94 84 96S96 150 106 150C116 130 126 126 134 140C142 110 156 90 170 94S180 150 190 152H230C238 126 250 110 262 114S272 148 280 150C290 116 304 102 318 106S330 150 340 150C350 130 362 122 372 132C380 118 392 114 400 120V220H0Z"/>
      <path class="f2" d="M-5 184C5 160 12 128 26 126S40 170 50 172H118C124 150 134 116 150 114S164 168 176 172H250C258 150 270 126 286 128S298 172 306 176C314 160 322 150 332 156C342 134 354 120 366 124S378 172 390 176L405 178V220H-5Z"/>
      <rect class="vann" y="186" width="400" height="34" fill="url(#rbV)"/>
      <path class="glimt" d="M60 196h26M150 203h40M232 194h18M286 208h34M20 211h22M330 198h20"/>
      <path class="f1" d="M-5 220V200C2 180 10 148 22 146S34 196 46 204V220ZM322 220C328 200 342 156 358 154S380 196 392 204L405 206V220Z"/>
      <g class="rb-bat"><g transform="translate(48 0)"><path class="seil" d="M209 196V176.5l11 5.5-1.6 14ZM207 196v-15l-7.5 4 .8 11Z"/><path class="skrog" d="M195 196.5h31l-4.5 5.5h-22Z"/></g></g>
    </svg>`;
  }

  // ----- det familien (trolig) holder på med -----
  function holderPaa(R, m) {
    const h = Math.floor(m / 60), H = himmel(m);
    if (!R) return "";
    if (R.fase === "for") { const s = (steder()[0] || {}).navn || "Vietnam"; return h < 6 ? `${s} sover nå` : h < 11 ? `Morgen i ${s}` : h < 17 ? `Ettermiddag i ${s}` : `Kveld i ${s}`; }
    if (R.fase === "lufta") return `Lander kl. ${klIso(R.cur.e.t1)} lokal tid`;
    if (R.fase === "vei") return `Framme ca. kl. ${klIso(R.cur.e.t1)}`;
    if (["bytte", "stopp", "venter"].includes(R.fase)) return R.neste ? `Neste fly går kl. ${klIso(R.neste.t0)}` : "";
    if (R.fase === "hjemme") return "Takk for at du fulgte med!";
    if (Math.abs(m - H.ss) <= 30) return "Solnedgang!";
    return h < 6 ? "Familien sover (forhåpentligvis)" : h < 8 ? "Frokosttid" : h < 12 ? "Ute på dagens eventyr" : h < 14 ? "Lunsjtid – phở, kanskje?" : h < 17 ? "Bading eller utforsking" : h < 19 ? "Gyllen time" : h < 21 ? "Middag" : "Dagens postkort velges nå";
  }

  // ----- tellere -----
  const odoPlasser = (tot) => { const L = []; for (let p = 10 ** Math.max(4, String(Math.round(tot || 0)).length - 1); p >= 1; p /= 10) L.push(p); L.push(0.1); return L; };
  function odoPos(v, p) {
    if (p < 1) { const x = v * 10; return x % 10; }
    const base = Math.floor(v / p + 1e-9) % 10, rest = v % p, terskel = p - 0.1;
    return base + (rest > terskel ? (rest - terskel) / 0.1 : 0);
  }
  const odoHtml = (P) => `<div class="rb-odo" aria-hidden="true">${P.map((p) => `<span class="hjul${p < 1 ? " tidel" : ""}" data-p="${p}"><span class="rull">${[0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 0].map((d) => `<i>${d}</i>`).join("")}</span></span>${p === 1 ? '<span class="komma">,</span>' : ""}`).join("")}</div>`;
  function odoSett(v) {
    $$(".rb-odo .hjul").forEach((el) => {
      const p = Number(el.dataset.p), pos = odoPos(v, p);
      el.firstElementChild.style.transform = `translateY(${(-pos * 100) / 11}%)`;
      el.classList.toggle("null", p >= 10 && v < p);
    });
  }
  const flapp = (id, n) => `<span class="rb-fl" data-cd="${id}">${String(n).split("").map((c) => `<b><span>${c}</span></b>`).join("")}</span>`;
  function flappSett(id, n) {
    const el = $(`[data-cd="${id}"]`); if (!el) return;
    const s = String(n), B = el.children;
    if (B.length !== s.length) { el.outerHTML = flapp(id, s); return; }
    for (let i = 0; i < s.length; i++) { const sp = B[i].firstElementChild; if (sp.textContent !== s[i]) { sp.textContent = s[i]; if (!rolig()) { B[i].classList.remove("rb-vipp"); void B[i].offsetWidth; B[i].classList.add("rb-vipp"); } } }
  }
  const nedtelling = (ms) => { const s = Math.max(0, Math.floor(ms / 1000)); return { d: Math.floor(s / 86400), t: to(Math.floor((s % 86400) / 3600)), m: to(Math.floor((s % 3600) / 60)), s: to(s % 60) }; };

  // ----- brettet -----
  let BRETT = { nok: "", animert: false, sistMin: -1, sistKm: Number(lagre.get("kg.km") || 0) };
  function brettNokkel(R) { return [R ? R.fase : "x", R && R.cur ? R.cur.e.t0 : "", R && R.sist ? R.sist.t0 : "", idag(), DATA.opp ? 1 : 0].join("|"); }
  function heroInnhold(R) {
    const fase = R ? R.fase : (stedFor(idag()) ? "her" : "for"), o = DATA.opp || {};
    let chip = FASE[fase] || "", stor = "", om = "", ekstra = "";
    if (!R) { const s = stedFor(idag()) || steder()[0]; stor = s ? s.navn : "Việt Nam"; om = s ? ((o.om || {})[s.id] || "") : ""; if (!stedFor(idag())) chip = "Snart avreise"; }
    else if (fase === "for") { const s = steder()[0]; stor = s ? s.navn : "Việt Nam"; om = `Første stopp${s && (o.om || {})[s.id] ? " · " + o.om[s.id].toLowerCase() : ""}`; }
    else if (fase === "lufta" || fase === "vei") {
      const e = R.cur.e;
      stor = `${esc(e.fra.replace(/ lufthavn$/, ""))}<span class="pil">→</span>${esc(e.til.replace(/ lufthavn$/, ""))}`;
      ekstra = `<div class="rb-fram"><div class="spor"><i style="width:${(R.cur.f * 100).toFixed(2)}%" data-rb="framfyll"></i><span class="farkost" style="left:${(R.cur.f * 100).toFixed(2)}%" data-rb="farkost">${e.type === "fly" ? TR.fly : TR.bil}</span></div>
        <div class="rb-framtekst"><span data-rb="framtekst">Framme om ${varighet(e.b - Date.now())}</span>${e.type === "fly" ? `<span>${tusen((e.km || 0) / ((e.b - e.a) / 3.6e6))} km/t i snitt</span>` : ""}</div></div>`;
      return { chip, stor, om, ekstra, html: true };
    }
    else if (fase === "her") { stor = stedNavn(R.sist.sted) || R.sist.til; om = (o.om || {})[R.sist.sted] || ""; }
    else if (fase === "hjemme") { stor = R.sist.til; om = `${steder().length} stopp · ${tusen(R.tot)} km`; }
    else { stor = R.sist.til; om = R.neste ? `Videre til ${R.neste.til.replace(/ lufthavn$/, "")}` : ""; }
    return { chip, stor: esc(stor), om: esc(om), ekstra };
  }
  function tidInnhold(R) {
    const o = DATA.opp || {}, naa = Date.now();
    if (R && R.fase === "for") {
      const n = nedtelling(R.E[0].a - naa), p = tzDeler(NO_TZ, R.E[0].a);
      return `<div class="rb-et">Avreise om</div><div class="rb-ned">
        <div class="dager">${flapp("d", n.d)}<small>${n.d === 1 ? "dag" : "dager"}</small></div>
        <div class="hms"><div>${flapp("t", n.t)}<small>t</small></div><i>:</i><div>${flapp("m", n.m)}<small>min</small></div><i>:</i><div class="sek">${flapp("s", n.s)}<small>sek</small></div></div></div>
        <p class="rb-liten">Flyet letter ${esc(pen(`${p.year}-${to(p.month)}-${to(p.day)}`, false))} kl. ${to(p.hour)}:${to(p.minute)}</p>`;
    }
    if (!o.start) return "";
    const d = idag(), n = mellom(o.start, o.slutt) + 1;
    if (d < o.start) { const k = mellom(d, o.start); return `<div class="rb-et">Avreise om</div><div class="rb-ned"><div>${flapp("d", k)}<small>${k === 1 ? "dag" : "dager"}</small></div></div>`; }
    if (d > o.slutt || (R && R.fase === "hjemme")) return `<div class="rb-et">Reisen er over</div><div class="rb-ring-rad"><div class="rb-ring ferdig">${ringSvg(1)}<b>${n}</b></div><p><b>${n} dager</b><span>${steder().length} stopp · ${R ? tusen(R.tot) + " km" : ""}</span></p></div>`;
    const i = mellom(o.start, d) + 1, igjen = n - i;
    const nesteSted = R && R.E.find((e) => e.a > naa && e.sted && e.sted !== (R.sist || {}).sted);
    const hjem = R && R.E.find((e) => e.type === "fly" && !e.sted && e.a > naa);
    const linje = nesteSted ? `Neste stopp: <b>${esc(stedNavn(nesteSted.sted))}</b> om <span data-rb="om" data-mal="${nesteSted.a}">${varighet(nesteSted.a - naa)}</span>`
      : hjem ? `Hjemreisen starter om <span data-rb="om" data-mal="${hjem.a}">${varighet(hjem.a - naa)}</span>` : "";
    return `<div class="rb-et">Dag ${i} av ${n}</div><div class="rb-ring-rad"><div class="rb-ring">${ringSvg(i / n)}<b>${i}</b></div><p><b>${igjen ? `${igjen} ${igjen === 1 ? "dag" : "dager"} igjen` : "Siste dag!"}</b><span>${linje}</span></p></div>
      <div class="rb-dager" aria-hidden="true">${Array.from({ length: n }, (_, k) => `<i class="${k < i - 1 ? "f" : k === i - 1 ? "n" : ""}"></i>`).join("")}</div>`;
  }
  const ringSvg = (f) => { const r = 26, c = 2 * Math.PI * r; return `<svg viewBox="0 0 64 64" aria-hidden="true"><circle cx="32" cy="32" r="${r}" class="spor"/><circle cx="32" cy="32" r="${r}" class="fyll" stroke-dasharray="${c.toFixed(1)}" stroke-dashoffset="${(c * (1 - f)).toFixed(1)}" transform="rotate(-90 32 32)"/></svg>`; };
  function kmInnhold(R) {
    if (!R) return "";
    let akk = 0;
    const merker = R.E.slice(0, -1).map((e) => { akk += e.km || 0; return `<i style="left:${((akk / R.tot) * 100).toFixed(2)}%"${akk <= R.km ? ' class="f"' : ""}></i>`; }).join("");
    const rundt = R.tot / 40075;
    const fakta = R.fase === "for" ? `Klar for ${tusen(R.tot)} km – ${rundt > 0.6 && rundt < 0.75 ? "to tredjedeler av veien rundt jorda" : `${Math.round(rundt * 100)} % av veien rundt jorda`}!`
      : `= <span data-rb="rundt">${(R.km / 40075).toLocaleString("nb-NO", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</span> ganger rundt jorda`;
    const siden = R.km - BRETT.sistKm >= 1 && BRETT.sistKm > 0 ? `<span class="rb-pluss">+${tusen(R.km - BRETT.sistKm)} km siden sist du var innom</span>` : "";
    return `<div class="rb-et">Kilometer reist</div><div class="rb-odo-rad">${odoHtml(odoPlasser(R.tot))}<span class="enhet">km</span>${siden}</div>
      <div class="rb-spor" aria-hidden="true"><div class="linje"></div><div class="fyll" data-rb="kmfyll" style="width:${((R.km / R.tot) * 100).toFixed(2)}%"></div>${merker}<span class="fly" data-rb="kmfly" style="left:${((R.km / R.tot) * 100).toFixed(2)}%">${TR.fly}</span></div>
      <div class="rb-spor-tekst"><span>0</span><span>${tusen(R.tot)} km</span></div><p class="rb-hand">${fakta}</p>`;
  }
  function brettHtml() {
    if (!DATA.opp) return "";
    const R = reiseStatus(), H = heroInnhold(R), m = (() => { const p = tzDeler(VN_TZ); return p.hour * 60 + p.minute; })(), hm = himmel(m);
    BRETT.nok = brettNokkel(R);
    const forskjell = Math.round((tzOff(VN_TZ) - tzOff(NO_TZ)) / 60);
    const sammendrag = `Klokka i Vietnam er ${kl(VN_TZ)}. ${H.chip}: ${String(H.stor).replace(/<[^>]+>/g, " ")}.`;
    return `<section class="rb" id="rb" aria-label="${esc(sammendrag)}">
      <div class="rb-hero" data-t="${hm.t}" data-fase="${R ? R.fase : ""}">${sceneSvg()}
        <div class="rb-lag">
          <div class="rb-topp"><div><div class="rb-et rb-lys">Klokka i Việt Nam</div><div class="rb-tid"><span data-rb="hh">${kl(VN_TZ).slice(0, 2)}</span><i class="kolon">:</i><span data-rb="mm">${kl(VN_TZ).slice(3)}</span></div>
            <div class="rb-no">I Norge: <b data-rb="no">${kl(NO_TZ)}</b> · ${forskjell > 0 ? `${forskjell} t foran` : forskjell < 0 ? `${-forskjell} t bak` : "samme tid"}</div></div>
            <p class="rb-gjor" data-rb="gjor">${esc(holderPaa(R, m))}</p></div>
          <div class="rb-bunn"><span class="rb-chip"><i></i>${esc(H.chip)}</span><h2 class="rb-sted">${H.stor}</h2>${H.om ? `<p class="rb-om">${H.om}</p>` : ""}${H.ekstra || ""}</div>
        </div></div>
      <div class="rb-flis rb-vaer" id="rb-vaer">${vaerInnhold(R)}</div>
      <div class="rb-flis rb-tidflis">${tidInnhold(R)}</div>
      ${R ? `<div class="rb-flis rb-km">${kmInnhold(R)}</div>` : ""}
    </section>`;
  }
  // Etter at siden er tegnet: start telleren (km rulles opp første gang), hent været
  function brettEtterTegn() {
    if (!$("#rb")) return;
    const R = reiseStatus();
    hentVaer(vaerSteder(R));
    if (R) {
      const mål = R.km, fra = BRETT.animert || rolig() ? mål : Math.min(BRETT.sistKm, mål);
      if (fra === mål) odoSett(mål);
      else {
        BRETT.animert = true; BRETT.ruller = true; const t0 = performance.now(), varig = 2200;
        odoSett(fra);
        const steg = (t) => { const x = Math.min(1, (t - t0) / varig), e = 1 - Math.pow(1 - x, 3); odoSett(fra + (reiseStatus().km - fra) * e); if (x < 1) requestAnimationFrame(steg); else BRETT.ruller = false; };
        requestAnimationFrame(steg);
      }
      BRETT.animert = true;
    }
    brettTikk(true);
  }
  function brettTikk(tving) {
    const rb = $("#rb"); if (!rb) return;
    const R = reiseStatus();
    if (brettNokkel(R) !== BRETT.nok) { const ny = document.createElement("div"); ny.innerHTML = brettHtml(); rb.replaceWith(ny.firstElementChild); brettEtterTegn(); return; }
    const naa = Date.now(), p = tzDeler(VN_TZ, naa), m = p.hour * 60 + p.minute, sett = (k, v) => { const el = $(`[data-rb="${k}"]`); if (el && el.textContent !== v) el.textContent = v; };
    sett("hh", to(p.hour)); sett("mm", to(p.minute)); sett("no", kl(NO_TZ, naa));
    if (m !== BRETT.sistMin || tving) {
      BRETT.sistMin = m;
      const hm = himmel(m), hero = $(".rb-hero"); if (hero) hero.dataset.t = hm.t;
      const [x, y] = himmelXY(hm.u), sol = $(".rb-sol"), maa = $(".rb-maane");
      if (sol) { sol.setAttribute("transform", `translate(${x.toFixed(1)} ${(hm.sol ? y : 260).toFixed(1)})`); }
      if (maa) { maa.setAttribute("transform", `translate(${x.toFixed(1)} ${(hm.sol ? 260 : y).toFixed(1)})`); }
      sett("gjor", holderPaa(R, m));
    }
    if (!R) return;
    if (R.fase === "for") { const n = nedtelling(R.E[0].a - naa); flappSett("d", n.d); flappSett("t", n.t); flappSett("m", n.m); flappSett("s", n.s); }
    if (R.cur) {
      const f = (R.cur.f * 100).toFixed(2) + "%", fy = $('[data-rb="framfyll"]'), fk = $('[data-rb="farkost"]');
      if (fy) fy.style.width = f; if (fk) fk.style.left = f;
      sett("framtekst", `Framme om ${varighet(R.cur.e.b - naa)}`);
      if (!BRETT.ruller) odoSett(R.km);
      const kf = $('[data-rb="kmfyll"]'), kp = $('[data-rb="kmfly"]'), k = ((R.km / R.tot) * 100).toFixed(2) + "%";
      if (kf) kf.style.width = k; if (kp) kp.style.left = k;
      sett("rundt", (R.km / 40075).toLocaleString("nb-NO", { minimumFractionDigits: 2, maximumFractionDigits: 2 }));
    }
    const om = $('[data-rb="om"]'); if (om) { const v = varighet(Number(om.dataset.mal) - naa); if (om.textContent !== v) om.textContent = v; }
  }
  setInterval(() => { if (document.visibilityState === "visible") brettTikk(false); }, 1000);
  setInterval(() => { if (document.visibilityState === "visible" && $("#rb")) hentVaer(vaerSteder(reiseStatus())); }, 5 * 60e3);
  setTimeout(() => { const R = reiseStatus(); if (R && INN && INN.g) lagre.set("kg.km", String(R.km)); }, 8000);

  // ---------- visninger ----------
  const app = $("#app");
  const rute = () => { const [, side = "", a = "", b = "", c = ""] = renHash().split("/"); return { side, a: decodeURIComponent(a), b: decodeURIComponent(b), c }; };
  const tittel = () => (DATA.opp && DATA.opp.tittel) || (OPP && OPP.t) || "Postkort fra reisen";
  function tittelHtml() {
    const t = tittel(), m = t.match(/^(#\S+)\s+(.*)$/);
    return m ? `<b>${esc(m[1])}</b> <i>${esc(m[2])}</i>` : esc(t);
  }

  function visInngang(feil = "") {
    document.title = tittel();
    const e = (INN && INN.e) || (OPP && OPP.e) || "";
    app.innerHTML = `<div class="inn"><div class="inn-kunst">
        ${tegnetFrim("lykt", "Việt Nam", "5000đ", "left:4%;top:34px;width:44%;height:52%;transform:rotate(-7deg)")}
        ${tegnetFrim("bukt", "Việt Nam", "3000đ", "left:50%;top:12px;width:46%;height:36%;transform:rotate(5deg)")}
        ${tegnetFrim("hatt", "Việt Nam", "4000đ", "left:44%;top:44%;width:34%;height:40%;transform:rotate(-2deg)")}
        ${tegnetFrim("flagg", "Việt Nam", "2000đ", "left:12%;top:63%;width:28%;height:29%;transform:rotate(4deg)")}
        ${stempel("Post fra reisen", "★", "var(--lakk)", "left:56%;top:76%;transform:rotate(-12deg);opacity:.8")}
      </div><form class="inn-skjema" id="innskjema" novalidate>
        <div class="sup">Post fra reisen</div><h1>${tittelHtml().replace(/<\/b> <i>/, "</b><br><i>")}${flagg("flagg inn-flagg")}</h1>
        ${OPP ? `<p class="ingress">${HJEMSKJERM ? "Logg inn én gang til her, så husker appen deg. Bruk e-posten og passordet du fikk i invitasjonen." : "Ett postkort fra hver av de reisende – hver dag. Logg inn med e-posten og passordet du fikk i invitasjonen."}</p>
        <label class="felt"><span>E-post</span><input type="email" id="epost" autocomplete="username" inputmode="email" value="${esc(e)}" required></label>
        <label class="felt"><span>Passord</span><input type="password" id="passord" autocomplete="current-password" required></label>
        <button class="go" id="innknapp" type="submit">Åpne postkassen ${IK.brev}</button>
        <p class="feil" id="innfeil" role="alert">${esc(feil)}</p>
        <button type="button" class="lenkeknapp" id="glemt">Glemt passord?</button>`
        : `<p class="ingress">Åpne lenken du fikk i invitasjonen (på SMS eller e-post) – da kommer du rett inn hit.</p>
        <label class="felt"><span>… eller lim inn lenken her</span><input type="url" id="lenke" inputmode="url" autocomplete="off" autocapitalize="off" spellcheck="false" placeholder="https://…"></label>
        <button class="go" id="innknapp" type="submit">Koble til ${IK.brev}</button>
        <p class="feil" id="innfeil" role="alert">${esc(feil)}</p>`}
      </form></div>`;
    const f = $("#innskjema");
    if (!OPP) {
      f.addEventListener("submit", (ev) => {
        ev.preventDefault();
        const m = $("#lenke").value.match(/[#&]i=([\w-]+)/);
        if (!m) { $("#innfeil").textContent = "Fant ikke tilkoblingen i lenken. Kopier hele lenken fra invitasjonen."; return; }
        location.hash = "#i=" + m[1];
      });
      return;
    }
    f.addEventListener("submit", async (ev) => {
      ev.preventDefault();
      const ep = $("#epost").value.trim(), pw = $("#passord").value, b = $("#innknapp"), fe = $("#innfeil");
      if (!ep || !pw) { fe.textContent = "Skriv inn e-post og passord."; return; }
      b.disabled = true; b.firstChild.textContent = "Åpner … "; fe.textContent = "";
      try { await loggInn(ep, pw); location.hash = "#/"; await hent(); tegn(); }
      catch (e) {
        b.disabled = false; b.firstChild.textContent = "Åpne postkassen ";
        const k = e.kode || "";
        fe.textContent = /INVALID|EMAIL_NOT_FOUND|PASSWORD/.test(k) ? "Feil e-post eller passord." : /TOO_MANY/.test(k) ? "For mange forsøk. Vent litt og prøv igjen."
          : k === "IKKE_PAA_LISTA" ? "Kontoen finnes, men står ikke på gjestelista (ennå). Spør familien." : /DISABLED/.test(k) ? "Kontoen er stengt." : navigator.onLine ? "Noe gikk galt. Prøv igjen om litt." : "Ingen nettforbindelse.";
        if (k === "IKKE_PAA_LISTA") { INN = null; lagre.del(LS.inn); }
      }
    });
    $("#glemt").addEventListener("click", async () => {
      const ep = $("#epost").value.trim(), fe = $("#innfeil");
      if (!ep) { fe.textContent = "Skriv e-posten din først, så sender vi en lenke for nytt passord."; $("#epost").focus(); return; }
      try { await idPost("accounts:sendOobCode", { requestType: "PASSWORD_RESET", email: ep }); fe.textContent = ""; toast("Sjekk e-posten – lenken for nytt passord er sendt.", 5000); }
      catch { fe.textContent = "Fikk ikke sendt. Sjekk e-posten og prøv igjen."; }
    });
  }
  let FEIL_INN = "";
  const visFeilInn = (t) => { FEIL_INN = t; tegn(); };

  const nav = (side) => `<nav class="nav" aria-label="Meny">
      <a href="#/" ${side === "" || side === "dag" ? 'aria-current="page"' : ""}>${IK.dag}<span>Dagens kort</span></a>
      <a href="#/rute" ${side === "rute" ? 'aria-current="page"' : ""}>${IK.kart}<span>Reiseruten</span></a>
      <a href="#/album" ${side === "album" ? 'aria-current="page"' : ""}>${IK.album}<span>Albumet</span></a>${DATA.utv || (DATA.opp && DATA.opp.kontakt) ? `
      <a href="#/kontakt" ${side === "kontakt" ? 'aria-current="page"' : ""}>${IK.tlf}<span>Kontakt</span></a>` : ""}</nav>`;
  const mast = (side) => `<header class="mast"><div class="t">${tittelHtml()}${flagg("flagg mast-flagg")}</div>${nav(side)}<button class="meg" data-meg title="${esc(INN.n || INN.e)}" aria-label="Innlogget som ${esc(INN.n || INN.e)}">${esc((INN.n || INN.e || "?").charAt(0).toUpperCase())}</button></header>`;

  function rutelinje(d) {
    const st = steder(); if (!st.length) return "";
    const n = st.length - 1, naa = stedFor(d);
    const i0 = naa ? st.indexOf(naa) : d < st[0].fra ? -1 : n;
    return `<div class="rute" aria-hidden="true"><div class="linje"></div><div class="fl" style="width:calc((100% - 48px) * ${Math.max(0, i0) / (n || 1)})"></div>
      ${st.map((s, i) => `<a class="st ${i < i0 ? "f" : i === i0 ? "n" : ""}" href="#/album/${esc(s.id)}" style="left:calc(24px + (100% - 48px) * ${i / (n || 1)})"><i></i>${esc(s.kort || s.navn)}</a>`).join("")}</div>`;
  }

  function kortHtml(k, nr) {
    const navn = k.n || navnPaa(k.hvem), lik = likFor(k.id), jeg = lik.some((l) => l.e === minId()), hs = hilsenFor(k.id);
    const r = [-0.8, 0.6, -0.4, 0.9][nr % 4], sted = k.sted || (stedFor(k.d) || {}).navn || "";
    const likTekst = !lik.length ? "" : lik.length === 1 && jeg ? "♥ Du liker dette" : `♥ ${lik.slice(-2).map((l) => esc(l.e === minId() ? "deg" : l.n)).join(lik.length > 2 ? ", " : " og ")}${lik.length > 2 ? ` og ${lik.length - 2} ${lik.length - 2 === 1 ? "annen" : "andre"}` : ""}`;
    const snudd = SNUDD.has(k.id), svar = svarFor(k.id), uSvar = ulesteSvar(k.id), svarId = new Set(svar.map((h) => h.hid));
    return `<div class="kortplass" id="k-${esc(k.id)}" data-hvem="${esc(k.hvem)}"><div class="pkort${snudd ? " snudd" : ""}" style="--r:${r}deg">
      <div class="side forside" ${snudd ? 'aria-hidden="true"' : ""}>
        ${erNy(k) ? `<span class="ny-merke">Ny</span>` : ""}
        <button class="foto" data-stor="${esc(k.id)}" style="--ar:${k.w && k.h ? `${k.w} / ${k.h}` : "4 / 3"}" aria-label="Vis bildet fra ${esc(navn)} stort"><img data-b="${esc(k.b)}" alt="Bildet fra ${esc(navn)}"><span class="laster">Henter bildet …</span>${stempel(sted, datoTekst(k.d), "#fffdf8", "right:2%;bottom:3%;opacity:.85")}</button>
        ${frim(k.b, utenAksent(sted), kortDato(k.d))}
        <p class="tekst"><b>${esc(navn)}:</b> ${k.tekst ? esc(k.tekst) : `<span class="stille">…</span>`}</p>
        <div class="handlinger">
          <button class="knapp lik${jeg ? " på" : ""}" data-lik="${esc(k.id)}" aria-pressed="${jeg}" aria-label="${jeg ? "Du liker dette – trykk for å angre" : "Lik"}">${IK.hjerte}<span>${lik.length || ""}</span></button>
          <button class="knapp${uSvar.length ? " har-svar" : ""}" data-snu="${esc(k.id)}">${IK.brev}<span>${uSvar.length ? "Svar til deg" : hs.length ? `${hs.length} ${hs.length === 1 ? "hilsen" : "hilsener"}` : "Skriv en hilsen"}</span></button>
          <button class="snu" data-snu="${esc(k.id)}">${IK.snu}Snu kortet</button>
        </div>
        ${likTekst ? `<p class="likte">${likTekst}</p>` : ""}
      </div>
      <div class="side bakside" ${snudd ? "" : 'aria-hidden="true"'}>
        <div class="bak-topp"><h4>Hilsener til ${esc(navn)}${hs.length ? ` · ${hs.length}` : ""}</h4><button class="snu" data-snu="${esc(k.id)}">${IK.snu}Snu</button></div>
        <div class="bak-innhold"><div class="hilsener">${hs.length ? hs.map((h) => `<div class="h${erFam(h.e) ? " fam" : ""}${svarId.has(h.hid) ? " svar" : ""}${NYSVAR.has(h.hid) || (svarId.has(h.hid) && h.s > SV.fra && !SV.sett[h.hid]) ? " nytt" : ""}"><b>${esc(h.n)}${svarId.has(h.hid) ? `<em class="svar-tag">svar til deg</em>` : ""}${h.s ? `<small>${esc(siden(h.s))}</small>` : ""}${h.e === minId() ? `<button class="slett" data-slett="${esc(h.hid)}">Slett</button>` : ""}</b>${esc(h.t)}</div>`).join("") : `<p class="ingen">Bli den første som skriver på kortet!</p>`}</div>
          <div class="adresse">${frim(k.b, utenAksent(sted), kortDato(k.d))}${stempel(sted, datoTekst(k.d), "currentColor", "transform:rotate(-10deg) scale(.8);transform-origin:0 0")}
            <div class="l">Til ${esc(navn)}</div><div class="l">${esc(utenAksent(sted))}</div><div class="l">Vietnam</div>${k.tekst ? `<p class="sitat">«${esc(k.tekst)}»</p>` : ""}</div></div>
        <div class="skriv"><textarea data-skriv="${esc(k.id)}" rows="1" maxlength="500" placeholder="Skriv på kortet …" aria-label="Skriv en hilsen til ${esc(navn)}">${esc(UTKAST.get(k.id) || "")}</textarea><button data-send="${esc(k.id)}" ${(UTKAST.get(k.id) || "").trim() ? "" : "disabled"}>Send</button></div>
      </div></div></div>`;
  }
  function siden(ms) {
    const s = Math.max(0, (Date.now() - ms) / 1000);
    if (s < 90) return "nå nettopp"; if (s < 3600) return `for ${Math.round(s / 60)} min siden`; if (s < 86400) return `for ${Math.round(s / 3600)} t siden`;
    return new Intl.DateTimeFormat("nb-NO", { day: "numeric", month: "short" }).format(new Date(ms));
  }

  function dagHtml(d, ekstra = "") {
    const K = kortPaa(d), st = stedFor(d), ps = personer();
    return `<div class="dagtopp"><h2>${esc(etikett(d))}</h2>${st ? `<span class="sted">${esc(st.navn)}</span>` : ""}${ekstra}</div>
      ${ps.length > 1 ? `<div class="velg" role="tablist">${ps.map((p) => { const k = K.find((x) => x.hvem === p.id); return `<button data-hopp="${esc(p.id)}" ${k ? "" : "disabled"} aria-label="${esc(p.navn)}${k ? "" : " – ikke valgt ennå"}">${esc(p.navn.charAt(0))}${k && ulesteSvar(k.id).length ? '<span class="prikk svar"></span>' : k && erNy(k) ? '<span class="prikk"></span>' : ""}</button>`; }).join("")}</div>` : ""}
      <div class="karusell-ramme"><div class="karusell">${K.map((k, i) => kortHtml(k, i)).join("")}</div></div>`;
  }
  function tidligereHtml(utenom) {
    const L = dager().filter((d) => d !== utenom);
    if (!L.length) return "";
    return `<section class="tidl"><h3>Tidligere dager</h3><div class="liste">${L.map((d) => {
      const K = kortPaa(d), st = stedFor(d), ny = K.some(erNy), sv = K.find((k) => ulesteSvar(k.id).length);
      return `<a class="dagrad" href="${sv ? kortLenke(sv, true) : `#/dag/${d}`}"><div class="mini-rad">${K.slice(0, 4).map((k, i) => `<div class="mini" style="--r:${[-3, 2, -1.5, 3][i]}deg"><div data-fb="${esc(k.b)}"></div></div>`).join("")}</div>
        <div class="dt"><b>${esc(stor(pen(d)))}</b><span>${st ? esc(st.navn) + " · " : ""}${K.length} ${K.length === 1 ? "kort" : "kort"}</span>${sv ? '<em class="ny-merke svar">Svar til deg</em>' : ""}</div>${ny && !sv ? '<span class="ny-merke">Ny</span>' : ""}<span class="pil">›</span></a>`;
    }).join("")}</div></section>`;
  }

  // Kartet over reiseruten: nummererte stopp fra nord til sør, piler i reiseretningen, fly som buer med fly-ikon,
  // inn- og utreise (fra og til Norge), og et lite flagg der vi er nå. kompakt = venstre spalte på PC.
  function kartHtml(h, venstre = 0, kompakt = false) {
    const K = window.KART, st = steder(); if (!K || !st.length) return "";
    const [la0, lo0, la1, lo1] = K.bb, k = K.H / (la1 - la0), c = K.W / ((lo1 - lo0) * k);
    const P = st.map((s) => ({ ...s, x: (s.lon - lo0) * k * c, y: (la1 - s.lat) * k })).filter((p) => isFinite(p.x));
    const d = idag(), naa = stedFor(d), o = DATA.opp || {}, iN = naa ? P.findIndex((p) => p.id === naa.id) : -1;
    const iF = d < (st[0] || {}).fra ? -1 : iN >= 0 ? iN : P.length - 1; // siste stopp vi har kommet til
    const f = (n) => n.toFixed(1);
    // Én etappe: kvadratisk kurve som buer ut mot havet (østover), pil eller fly midt på
    function etappe(A, B, modus, ferdig) {
      const dx = B.x - A.x, dy = B.y - A.y, L = Math.hypot(dx, dy) || 1, bue = modus === "fly" ? 0.28 : 0.16;
      const C = { x: (A.x + B.x) / 2 + (dy / L) * L * bue, y: (A.y + B.y) / 2 - (dx / L) * L * bue };
      const t = 0.55, px = (1 - t) ** 2 * A.x + 2 * (1 - t) * t * C.x + t * t * B.x, py = (1 - t) ** 2 * A.y + 2 * (1 - t) * t * C.y + t * t * B.y;
      const tx = 2 * (1 - t) * (C.x - A.x) + 2 * t * (B.x - C.x), ty = 2 * (1 - t) * (C.y - A.y) + 2 * t * (B.y - C.y), vin = (Math.atan2(ty, tx) * 180) / Math.PI;
      const kl = `etappe ${modus === "fly" ? "fly" : "land"}${ferdig ? " ferdig" : ""}`;
      const tegn = modus === "fly"
        ? `<g transform="translate(${f(px)} ${f(py)}) rotate(${f(vin + 90)}) scale(.42) translate(-12 -12)" class="e-ikon">${TR.fly.replace(/<\/?svg[^>]*>/g, "")}</g>`
        : `<path class="e-pil" transform="translate(${f(px)} ${f(py)}) rotate(${f(vin)})" d="M-2.6 -2.4 L2.4 0 L-2.6 2.4 Z"/>`;
      return `<path class="${kl}" d="M${f(A.x)} ${f(A.y)} Q${f(C.x)} ${f(C.y)} ${f(B.x)} ${f(B.y)}"/>${tegn.replace('class="e-', `class="${ferdig ? "ferdig " : ""}e-`)}`;
    }
    let lag = "";
    // inn fra Norge (fra nordvest) og hjem (mot sørøst)
    const inn = o.fra || ["fly", "Fly fra Norge"], hjem = o.hjem || ["fly", "Fly hjem"], A0 = P[0], Z = P[P.length - 1];
    lag += etappe({ x: 6, y: 6 }, A0, inn[0], iF >= 0);
    lag += etappe(Z, { x: K.W - 6, y: K.H - 4 }, hjem[0], d > (o.slutt || "9"));
    for (let i = 1; i < P.length; i++) lag += etappe(P[i - 1], P[i], modusTil(P[i - 1], P[i]), i <= iF);
    // stopp med nummer og navn – etikettene spres så de ikke kolliderer (strek fra punktet hvis flyttet)
    const fs = kompakt ? 9.5 : 8.2, r = kompakt ? 6.4 : 5.6, hoyde = kompakt ? fs * 1.25 : fs * 2.05;
    const E = P.map((p, i) => { const side = p.x < 60 ? "under" : p.x < 100 ? "v" : "h"; return { p, i, side, y: side === "under" ? p.y + r + fs + 1 : p.y + fs * 0.32 }; });
    for (const side of ["v", "h"]) {
      const L = E.filter((e) => e.side === side).sort((a, b) => a.y - b.y);
      for (let j = 1; j < L.length; j++) if (L[j].y - L[j - 1].y < hoyde) { L[j - 1].y -= (hoyde - (L[j].y - L[j - 1].y)) / 2; L[j].y = L[j - 1].y + hoyde; }
    }
    const merk = E.map(({ p, i, side, y: ly }) => {
      const ferdig = i <= iF, her = i === iN, flyttet = side !== "under" && Math.abs(ly - (p.y + fs * 0.32)) > 1;
      const lx = side === "v" ? p.x - r - (flyttet ? 8 : 3) : side === "h" ? p.x + r + (flyttet ? 8 : 3) : p.x;
      const anker = side === "v" ? "end" : side === "h" ? "start" : "middle";
      return `<g class="stopp${ferdig ? " ferdig" : ""}${her ? " her" : ""}">
        ${flyttet ? `<path class="leder" d="M${f(p.x + (side === "v" ? -r : r))} ${f(p.y)} L${f(lx + (side === "v" ? 2 : -2))} ${f(ly - fs * 0.32)}"/>` : ""}
        ${her ? `<circle class="puls" cx="${f(p.x)}" cy="${f(p.y)}" r="${r + 4}"/>` : ""}
        <circle cx="${f(p.x)}" cy="${f(p.y)}" r="${r}"/><text class="nr" x="${f(p.x)}" y="${f(p.y + r * 0.42)}" text-anchor="middle" font-size="${f(r * 1.25)}">${i + 1}</text>
        <text class="knavn" x="${f(lx)}" y="${f(ly)}" text-anchor="${anker}" font-size="${fs}">${esc(p.kort || p.navn)}</text>
        ${kompakt ? "" : `<text class="kdato" x="${f(lx)}" y="${f(ly + fs * 0.95)}" text-anchor="${anker}" font-size="${f(fs * 0.68)}">${esc(periode(p))}</text>`}
      </g>`;
    }).join("");
    // flagget der vi er nå (tegnes til slutt, over alt annet)
    const H = iN >= 0 ? P[iN] : null;
    const flaggHer = H ? `<g transform="translate(${f(H.x)} ${f(H.y - r)})"><path class="stang" d="M0 0 V-11"/><g transform="translate(0.3 -11) scale(.3)">${flagg("kartflagg").replace(/<\/?svg[^>]*>/g, "")}</g></g>` : "";
    const w = (K.W * h) / K.H;
    return `<div class="rutekart${kompakt ? " kompakt" : ""}" style="height:${h}px"><svg width="${f(w)}" height="${h}" viewBox="0 0 ${K.W} ${K.H}" style="margin-left:${venstre}px" role="img" aria-label="Kart over reiseruten fra nord til sør: ${esc(P.map((p, i) => `${i + 1} ${p.navn}`).join(", "))}">
      <path class="vn" d="${K.vn}"/>${lag}${merk}${flaggHer}
      </svg></div>`;
  }
  // Hvordan vi reiser til et sted: fra oppsettet, ellers anslått ut fra avstanden (over 250 km = fly)
  const km = (a, b) => { const R = 6371, r = Math.PI / 180, dLa = (b.lat - a.lat) * r, dLo = (b.lon - a.lon) * r; return 2 * R * Math.asin(Math.sqrt(Math.sin(dLa / 2) ** 2 + Math.cos(a.lat * r) * Math.cos(b.lat * r) * Math.sin(dLo / 2) ** 2)); };
  const modusTil = (a, b) => (b.inn && b.inn[0]) || (km(a, b) > 250 ? "fly" : "bil");
  const reiseTil = (a, b) => (b.inn && b.inn[1] ? b.inn : modusTil(a, b) === "fly" ? ["fly", "Fly"] : ["bil", "Bil og båt"]);
  // Tidslinja under kartet: stoppene i rekkefølge, med hvordan vi reiser mellom dem
  function tidslinjeHtml(kompakt = false) {
    const d = idag(), naa = stedFor(d), o = DATA.opp || {}, st = steder();
    const reise = (m) => m ? `<li class="tl-reise"><span class="tl-ikon">${TR[m[0]] || TR.bil}</span><span>${esc(m[1] || "")}</span></li>` : "";
    return `<ol class="tidslinje${kompakt ? " kompakt" : ""}">${kompakt ? "" : reise(o.fra)}${st.map((s, i) => {
      const K = synlig().filter((k) => (stedFor(k.d) || {}).id === s.id).sort((a, b) => (a.d < b.d ? 1 : -1)), fut = d < s.fra, her = naa && naa.id === s.id;
      return `${i ? reise(reiseTil(st[i - 1], s)) : ""}<li class="tl-sted${fut ? " fut" : " ferdig"}${her ? " her" : ""}"><a href="#/album/${esc(s.id)}"><span class="nr">${i + 1}</span><span class="tl-tekst"><b>${esc(s.navn)}</b><small>${esc(periode(s))}${K.length ? ` · ${K.length} kort` : ""}</small>
        ${K.length && !kompakt ? `<span class="ims">${K.slice(0, 4).map((k) => `<span data-fb="${esc(k.b)}"></span>`).join("")}</span>` : ""}</span>${her ? `<span class="her-merke">${flagg("flagg")}Her er vi nå</span>` : ""}</a></li>`;
    }).join("")}${kompakt ? "" : reise(o.hjem)}</ol>`;
  }
  function stedlisteHtml() {
    const d = idag(), naa = stedFor(d);
    return `<div class="stedliste">${steder().map((s) => {
      const K = synlig().filter((k) => (stedFor(k.d) || {}).id === s.id).sort((a, b) => (a.d < b.d ? 1 : -1)), fut = d < s.fra;
      return `<a class="stedkort${fut ? " fut" : ""}${naa && naa.id === s.id ? " naa" : ""}" href="#/album/${esc(s.id)}"><div class="n">${esc(s.navn)}</div><div class="d">${esc(periode(s))}${K.length ? ` · ${K.length} kort` : naa && naa.id === s.id ? " · nå" : ""}</div>
        ${K.length ? `<div class="ims">${K.slice(0, 3).map((k) => `<div data-fb="${esc(k.b)}"></div>`).join("")}</div>` : ""}</a>`;
    }).join("")}</div>`;
  }
  const periode = (s) => { const a = dt(s.fra), b = dt(s.til); const m = (x) => new Intl.DateTimeFormat("nb-NO", { timeZone: "UTC", month: "short" }).format(x).replace(".", ""); return s.fra === s.til ? `${a.getUTCDate()}. ${m(a)}` : a.getUTCMonth() === b.getUTCMonth() ? `${a.getUTCDate()}.–${b.getUTCDate()}. ${m(b)}` : `${a.getUTCDate()}. ${m(a)} – ${b.getUTCDate()}. ${m(b)}`; };
  const venstreSpalte = () => `<aside class="side-v"><h2>Reiseruten</h2><p class="sub">Fra nord til sør · ${esc(dagNr())}</p>${kartHtml(440, 0, true)}${tidslinjeHtml(true)}</aside>`;
  function dagNr() {
    const o = DATA.opp; if (!o || !o.start) return "";
    const d = idag(), n = mellom(o.start, o.slutt) + 1, i = mellom(o.start, d) + 1;
    return d < o.start ? `Avreise om ${mellom(d, o.start)} ${mellom(d, o.start) === 1 ? "dag" : "dager"}` : d > o.slutt ? "Reisen er over – takk for at du fulgte med!" : `Dag ${i} av ${n}`;
  }

  function sideHjem() {
    const L = dager(), d0 = L[0], o = DATA.opp;
    const topp = `${mast("")}<div class="dato"><b>${esc(stor(pen(idag())))}</b>${dagNr() ? ` · ${esc(dagNr().toLowerCase())}` : ""}</div>${sidenSistHtml()}${tipsHtml()}${brettHtml()}${rutelinje(idag())}`;
    let midt = "";
    if (!o) midt = `<div class="tomt"><h2>Henter …</h2><p>Et øyeblikk.</p></div>`;
    else if (!d0) midt = `<div class="tomt"><h2>${idag() < o.start ? "Snart kommer det post!" : "Ingen kort ennå"}</h2><p>${idag() < o.start ? `Det første postkortet kommer ${esc(pen(o.start, false))}. Hver kveld velger hver av de reisende sitt beste bilde fra dagen.` : "De reisende har ikke valgt dagens bilder ennå – kom tilbake i kveld."}</p><p class="hand">Hilsen ${esc(personer().map((p) => p.navn).join(", ").replace(/, ([^,]*)$/, " og $1"))}</p></div>`;
    else midt = dagHtml(d0) + tidligereHtml(d0);
    return `<div class="ramme">${topp}<div class="flate">${venstreSpalte()}<main>${midt}${bunntekst()}</main></div></div>`;
  }
  function sideDag(d) {
    const ok = dager().includes(d);
    return `<div class="ramme">${mast("dag")}<div class="dato"><a href="#/">‹ Til dagens kort</a></div>${rutelinje(d)}<div class="flate">${venstreSpalte()}<main>${ok ? dagHtml(d) : `<div class="tomt"><h2>Ingen kort denne dagen</h2></div>`}${tidligereHtml(d)}${bunntekst()}</main></div></div>`;
  }
  function sideRute() {
    const n = steder().length;
    return `<div class="ramme">${mast("rute")}<main class="ruteside"><h1>Reiseruten</h1><p class="sub">Fra nord til sør · ${n} stopp · ${esc(dagNr())}</p>
      <div class="rute-flate"><section class="kartkort">${kartHtml(560)}<p class="tegnforklaring"><span><i class="tf-land"></i>Bil og båt</span><span><i class="tf-fly"></i>Fly</span><span><i class="tf-ferdig"></i>Reist</span></p></section>
      <section class="tl-kort">${tidslinjeHtml()}</section></div>${bunntekst()}</main></div>`;
  }
  // Albumet (v107): filter per person og lysbildevisning. Valget huskes til siden lukkes.
  let ALBUM_HVEM = "";
  const albumHvem = () => (personer().some((p) => p.id === ALBUM_HVEM) ? ALBUM_HVEM : "");
  const albumUtvalg = () => { const F = albumHvem(); return synlig().filter((k) => !F || k.hvem === F).sort(albumRekkef); };
  function sideAlbum(sid) {
    const F = albumHvem(), alle = synlig(), utvalg = albumUtvalg(), ps = personer(), n = utvalg.length, fNavn = navnPaa(F);
    const grupper = []; // i datorekkefølge (utvalg er sortert), også kort som ikke hører til et sted
    for (const k of utvalg) { const s = stedFor(k.d) || veiFor(k.d); let g = grupper.find((x) => x.s.id === s.id); if (!g) grupper.push((g = { s, K: [] })); g.K.push(k); }
    grupper.forEach((g) => { if (!g.s.fra) g.s = { ...g.s, fra: g.K[0].d, til: g.K[g.K.length - 1].d }; });
    const brikke = (id, navn, ant) => `<button class="fbrikke" data-filter="${esc(id)}" aria-pressed="${F === id}" ${ant || !id ? "" : "disabled"}>${id ? `<i aria-hidden="true">${esc(navn.charAt(0))}</i>` : ""}<span>${esc(navn)}</span><small>${ant}</small></button>`;
    const filter = ps.length > 1 && alle.length ? `<div class="filter" role="group" aria-label="Vis kort fra">${brikke("", "Alle", alle.length)}${ps.map((p) => brikke(p.id, p.navn, alle.filter((k) => k.hvem === p.id).length)).join("")}</div>` : "";
    return `<div class="ramme">${mast("album")}<div class="flate">${venstreSpalte()}<main class="albumside"><div class="album-topp"><div><h1>Albumet</h1><p class="sub">${F ? `${n} kort fra ${esc(fNavn)}` : `${n} kort fra reisen`}</p></div>
      ${n ? `<button class="knapp lysknapp" data-lysbilder>${IK.spill}<span>Vis som lysbilder</span></button>` : ""}</div>${filter}
      ${grupper.length ? grupper.map((g) => `<section class="albumgruppe" id="a-${esc(g.s.id)}"><h2>${esc(g.s.navn)}</h2><p class="d">${esc(periode(g.s))}${F ? ` · ${g.K.length} kort` : ""}</p><div class="rutenett">${g.K.map((k) => `<a href="#/dag/${esc(k.d)}/${esc(k.hvem)}" data-lys="${esc(k.id)}" aria-label="Vis bildet fra ${esc(k.n)} ${esc(pen(k.d, false))} stort"><img data-b="${esc(k.b)}" alt=""><span>${esc(F ? kortDato(k.d) : k.n)}</span></a>`).join("")}</div></section>`).join("")
        : `<div class="tomt"><h2>${F ? `Ingen kort fra ${esc(fNavn)} ennå` : "Albumet er tomt ennå"}</h2><p>Bildene samles her etter hvert som postkortene kommer.</p></div>`}
      ${bunntekst()}</main></div></div>`;
  }
  // ---------- reiserute og kontakt (v103): bare for gjester med «Utvidet info» – reglene stopper alle andre ----------
  const fet = (t) => esc(t).replace(/\*\*(.+?)\*\*/g, "<b>$1</b>");
  const telHref = (t) => "tel:" + String(t).replace(/[^\d+]/g, "");
  const waHref = (t) => "https://wa.me/" + String(t).replace(/\D/g, "");
  const dKort = (d) => new Intl.DateTimeFormat("nb-NO", { timeZone: "UTC", weekday: "short", day: "numeric", month: "short" }).format(dt(d)).replace(/\./g, "");
  const dSpenn = (a, b) => (!a ? "" : !b || a === b ? dKort(a) : periode({ fra: a, til: b }));
  function ruteRad(x, d) {
    if (x.type === "fly") {
      const no = x.depNo || x.arrNo ? `<small class="ut-no">Norsk tid: ${esc(x.depNo || x.dep)}–${esc(x.arrNo || x.arr)}${x.arrNoDag !== x.d ? " (neste dag)" : ""}</small>` : "";
      const ferdig = x.dagTil < d;
      return `<li class="ut-fly${ferdig ? " ferdig" : ""}"><div class="ut-d">${esc(dKort(x.d))}</div><div class="ut-i">${IK.fly}</div><div class="ut-x">
        <b>${esc(x.fra)} → ${esc(x.til)}</b><span>${esc(x.id)} · ${esc(x.dep)}–${esc(x.arr)}${x.dagTil !== x.d ? " (neste dag)" : ""} lokal tid</span>${no}
        <a class="ut-folg" href="https://www.flightradar24.com/data/flights/${esc(x.id.toLowerCase())}" target="_blank" rel="noopener">Følg flyet ↗</a></div></li>`;
    }
    if (x.type === "hjem") return `<li class="ut-bo ut-hjem${x.d < d ? " ferdig" : ""}"><div class="ut-d">${esc(dKort(x.d))}</div><div class="ut-i">${IK.hus}</div><div class="ut-x"><b>${esc(x.tekst)}</b></div></li>`;
    const naa = x.d <= d && d < x.til, ferdig = x.til <= d;
    return `<li class="ut-bo${naa ? " naa" : ""}${ferdig ? " ferdig" : ""}"><div class="ut-d">${esc(periode({ fra: x.d, til: x.til }))}${naa ? `<em>Her er vi nå</em>` : ""}</div><div class="ut-i">${IK.hus}</div><div class="ut-x">
      <b class="ut-sted">${esc(x.sted)}</b>${x.om ? `<span>${esc(x.om)}</span>` : ""}${x.merk ? `<span class="ut-merk">${esc(x.merk)}</span>` : ""}
      <div class="ut-hot"><b>${esc(x.hotell)}</b><span>${esc(x.adr)}</span>${(x.nr || []).map(([t, n]) => `<a href="${t === "wa" ? waHref(n) : telHref(n)}"${t === "wa" ? ' target="_blank" rel="noopener"' : ""}>${t === "wa" ? "WhatsApp " : ""}${esc(n)}</a>`).join("")}</div></div></li>`;
  }
  // v105: forenklet kontaktside for alle gjester (oppsett/reise.kontakt) – bare navn, nummer og WhatsApp
  function sideKontaktEnkel(K) {
    return `<div class="ramme">${mast("kontakt")}<main class="utside"><div class="ut-topp"><div><h1>Kontakt</h1><p class="sub">Slik når du oss på turen</p></div></div>
      <section class="ut-kort"><h2>${esc(K.overskrift || "Kontakt")}</h2>
        <div class="ut-pers">${(K.personer || []).map((p) => `<div class="ut-p"><b>${esc(p.n)}</b><span class="ut-nr">${esc(p.t)}</span><div class="ut-kn"><a class="knapp ut-wa" href="${waHref(p.t)}" target="_blank" rel="noopener">WhatsApp</a></div></div>`).join("")}</div>
        <ol class="ut-steg">${(K.steg || []).map((t) => `<li>${fet(t)}</li>`).join("")}</ol>
        ${K.tid ? `<p class="ut-tid">${esc(K.tid)} <span class="ut-klokke">Klokka i Vietnam nå: <b>${esc(kl(TZ()))}</b></span></p>` : ""}
      </section>
      ${K.svindel ? `<section class="ut-kort ut-svindel"><h2>Pass på svindel</h2><p>${esc(K.svindel)}</p></section>` : ""}
      ${bunntekst()}</main></div>`;
  }
  function sideKontakt() {
    const U = DATA.utv;
    if (!U && DATA.opp && DATA.opp.kontakt) return sideKontaktEnkel(DATA.opp.kontakt);
    if (!U) return `<div class="ramme">${mast("kontakt")}<main class="utside"><div class="tomt"><h2>Ikke tilgjengelig</h2><p>Denne siden er ikke delt med deg.</p></div>${bunntekst()}</main></div>`;
    const d = idag();
    const dek = (U.dekning || []).filter(([a, b]) => !b || b >= d);
    return `<div class="ramme">${mast("kontakt")}<main class="utside"><div class="ut-topp"><div><h1>Reiserute og kontakt</h1><p class="sub">Bare for de nærmeste · oppdatert ${esc(pen(U.oppdatert, false))}</p></div><button class="ut-skrivut" data-skrivut>Skriv ut</button></div>
      <section class="ut-kort"><h2>Slik når du oss</h2>
        <div class="ut-pers">${(U.kontakt || []).map((p) => `<div class="ut-p"><b>${esc(p.n)}</b><span class="ut-nr">${esc(p.t)}</span><div class="ut-kn"><a class="knapp ut-wa" href="${waHref(p.t)}" target="_blank" rel="noopener">WhatsApp</a><a class="knapp" href="${telHref(p.t)}">Ring</a></div></div>`).join("")}</div>
        <ol class="ut-steg">${(U.steg || []).map((t) => `<li>${fet(t)}</li>`).join("")}</ol>
        <p class="ut-tid">${esc(U.tid || "")} <span class="ut-klokke">Klokka i Vietnam nå: <b>${esc(kl(TZ()))}</b></span></p>
        ${dek.length ? `<h3>Her har vi lite dekning</h3><ul class="ut-dek">${dek.map(([a, b, t]) => `<li>${a ? `<b>${esc(dSpenn(a, b))}:</b> ` : ""}${esc(t)}</li>`).join("")}</ul>` : ""}
      </section>
      <section class="ut-kort"><h2>Reiseruta</h2><p class="ut-hjelp">Hotellene kan ringes hvis du ikke får tak i oss. Tidene står i lokal tid der flyet går fra og lander.</p><ol class="ut-rute">${(U.rute || []).map((x) => ruteRad(x, d)).join("")}</ol></section>
      <section class="ut-kort"><h2>Viktige numre</h2><div class="ut-numre">${(U.numre || []).map((x) => `<div><b>${esc(x.n)}</b><a href="${telHref(x.t)}">${esc(x.t)}</a><span>${esc(x.m || "")}</span></div>`).join("")}</div></section>
      ${U.svindel ? `<section class="ut-kort ut-svindel"><h2>Pass på svindel</h2><p>${esc(U.svindel)}</p></section>` : ""}
      ${bunntekst()}</main></div>`;
  }
  const bunntekst = () => `<p class="bunntekst">Logget inn som ${esc(INN.n || INN.e)} · <button data-loggut>Logg ut</button></p>`;

  // ---------- bruk: enkel besøksstatistikk for familien ----------
  // Bare tellere per gjest, enhet og dag – ikke hva som skrives eller hvor man er. Bare familien kan lese dem (se firestore.rules).
  // gjest/<g>/bruk/<e-post>~<dato>~<enhet> {e, n, d, enh, o: besøk, sek: tid synlig, sn: kort snudd, st: bilde i stort, ru: ruten, al: albumet, dg: en dag, pf}
  const BR_SIDE = { rute: "ru", album: "al", dag: "dg" }, BR_FELT = ["o", "sek", "sn", "st", "ru", "al", "dg"];
  const BR = { startet: false, vis: false, synlig: 0, skjult: 0, sendt: 0, gaar: null };
  const brDato = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`; };
  function brEnhet() {
    let e = lagre.get("kg.enhet");
    if (!/^[0-9a-f]{6}$/.test(e || "")) { e = Array.from(crypto.getRandomValues(new Uint8Array(3)), (b) => b.toString(16).padStart(2, "0")).join(""); lagre.set("kg.enhet", e); }
    return e;
  }
  function brPlattform() {
    const ua = navigator.userAgent || "", mt = navigator.maxTouchPoints > 1;
    const ipad = /iPad/.test(ua) || (/Macintosh/.test(ua) && mt), iphone = /iPhone|iPod/.test(ua);
    const type = ipad ? "iPad" : iphone ? "iPhone" : /Android/.test(ua) ? "Android" : /Macintosh|Mac OS X/.test(ua) ? "Mac" : /Windows/.test(ua) ? "PC" : "Annen";
    const nl = /Edg\//.test(ua) ? "Edge" : /CriOS|Chrome\//.test(ua) ? "Chrome" : /FxiOS|Firefox/.test(ua) ? "Firefox" : /Safari/.test(ua) ? "Safari" : "nettleser";
    let hs = false; try { hs = window.matchMedia("(display-mode: standalone)").matches || navigator.standalone === true; } catch {}
    return `${type} · ${hs ? "hjemskjerm" : nl}`;
  }
  const brLes = () => { const b = lesJson("kg.bruk", null); return b && b.p ? b : { p: {}, u: {} }; };
  function brTell(felt, n = 1) {
    if (!INN || !INN.g || !INN.e) return;
    try {
      const b = brLes(), d = brDato(), enh = brEnhet(), id = `${INN.e}~${d}~${enh}`;
      const p = b.p[id] || (b.p[id] = { e: INN.e, d, enh, o: 0, sek: 0, sn: 0, st: 0, ru: 0, al: 0, dg: 0 });
      p[felt] = (p[felt] || 0) + n; p.n = (INN.n || "").slice(0, 40); p.pf = brPlattform().slice(0, 60);
      b.u[id] = 1;
      for (const k of Object.keys(b.p)) if (!b.u[k] && b.p[k].d < d) delete b.p[k]; // sendte dager trengs ikke lenger
      lagre.set("kg.bruk", JSON.stringify(b));
    } catch {}
  }
  function brTid() { // synlig tid, maks 10 min om gangen (i tilfelle enheten sovnet uten å si fra)
    const naa = Date.now();
    if (BR.vis && BR.synlig) { const dt = Math.min(naa - BR.synlig, 10 * 60e3); if (dt >= 1000) brTell("sek", Math.round(dt / 1000)); }
    BR.synlig = naa;
  }
  async function brSend(tving) {
    if (BR.gaar || !INN || !INN.g || !navigator.onLine || (!tving && Date.now() - BR.sendt < 2 * 60e3)) return;
    const b = brLes(), ider = Object.keys(b.u).filter((k) => b.p[k]); if (!ider.length) return;
    BR.sendt = Date.now();
    BR.gaar = (async () => {
      try {
        const sendt = {}, writes = ider.map((id) => { const p = b.p[id]; sendt[id] = JSON.stringify(p);
          const data = { e: p.e, n: p.n || "", d: p.d, enh: p.enh, pf: p.pf || "" }; for (const f of BR_FELT) data[f] = Math.max(0, Math.round(p[f] || 0));
          return { update: { name: `${ROT()}/gjest/${INN.g}/bruk/${id}`, fields: Object.fromEntries(Object.entries(data).map(([k, v]) => [k, til(v)])) }, updateTransforms: [{ fieldPath: "s", setToServerValue: "REQUEST_TIME" }] }; });
        await fs("POST", ":commit", { writes });
        const n = brLes(); for (const id of ider) if (n.p[id] && JSON.stringify(n.p[id]) === sendt[id]) delete n.u[id];
        lagre.set("kg.bruk", JSON.stringify(n));
      } catch {} finally { BR.gaar = null; }
    })();
    return BR.gaar;
  }
  document.addEventListener("visibilitychange", () => {
    if (!INN || !INN.g) return;
    if (document.visibilityState === "hidden") { brTid(); BR.vis = false; BR.skjult = Date.now(); brSend(true); }
    else { BR.vis = true; BR.synlig = Date.now(); if (BR.skjult && Date.now() - BR.skjult > 60e3) brTell("o"); }
  });
  window.addEventListener("pagehide", () => { if (INN && INN.g) { brTid(); brSend(true); } });
  setInterval(() => { if (INN && INN.g && BR.vis) { brTid(); brSend(); } }, 30e3);

  // ---------- tegning (bevarer snudde kort, utkast og rulleposisjon) ----------
  const SNUDD = new Set(), UTKAST = new Map();
  let ventTegn = false;
  function tegn() {
    if (!OPP || !INN || !INN.g) { visInngang(FEIL_INN); FEIL_INN = ""; return; }
    document.title = tittel();
    const r = rute(), y = window.scrollY, kar = $(".karusell"), kx = kar ? kar.scrollLeft : 0, sammeSide = tegn.sist === renHash();
    let bak = null; // #/dag/<dato>/<hvem>/bak: vis baksiden (hilsenene) med en gang
    if (!sammeSide && r.side === "dag" && r.b && r.c === "bak") { bak = synlig().find((k) => k.d === r.a && k.hvem === r.b) || null; if (bak) SNUDD.add(bak.id); }
    app.innerHTML = r.side === "rute" ? sideRute() : r.side === "album" ? sideAlbum(r.a) : r.side === "dag" && r.a ? sideDag(r.a) : r.side === "kontakt" ? sideKontakt() : sideHjem();
    fyllAlle();
    brettEtterTegn();
    if (!BR.startet) { BR.startet = true; BR.vis = document.visibilityState === "visible"; BR.synlig = Date.now(); brTell("o"); }
    if (!sammeSide && BR_SIDE[r.side]) brTell(BR_SIDE[r.side]);
    if (sammeSide) { window.scrollTo(0, y); const k2 = $(".karusell"); if (k2) k2.scrollLeft = kx; }
    else {
      window.scrollTo(0, 0);
      if (r.side === "dag" && r.b) hoppTil(r.b, bak ? "auto" : "smooth");
      if (r.side === "album" && r.a) { const el = document.getElementById("a-" + r.a); if (el) el.scrollIntoView({ block: "start" }); }
      if (bak) { rullHilsener(bak.id); lesSvar(bak.id); }
    }
    karusellEtterTegn(sammeSide, r.side === "dag" && !!r.b);
    merkUrl();
    tegn.sist = renHash();
  }
  // ---------- v112: sveip i karusellen (mobil) – kortet du ser på er markert i B/E/T/S-raden, og et hint viser at man kan sveipe ----------
  // Hintet vises til gjesten har sveipet (eller trykket seg videre) én gang på denne enheten. Forsvinner av seg selv etter 8 s.
  let SVEIP_HINT = false;
  function karusellEtterTegn(sammeSide, dyp) {
    const kar = $(".karusell"); if (!kar) { SVEIP_HINT = false; return; }
    const kort = [...kar.children], knapper = $$(".velg button[data-hopp]"), flex = () => getComputedStyle(kar).display === "flex";
    const merk = () => {
      if (!flex() || !knapper.length) return;
      const kr = kar.getBoundingClientRect(), m = kr.left + kr.width / 2; let best = null, bd = 1e9;
      kort.forEach((el) => { const r = el.getBoundingClientRect(), dd = Math.abs(r.left + r.width / 2 - m); if (dd < bd) { bd = dd; best = el; } });
      knapper.forEach((b) => (best && b.dataset.hopp === best.dataset.hvem ? b.setAttribute("aria-current", "true") : b.removeAttribute("aria-current")));
    };
    let raf = 0;
    kar.addEventListener("scroll", () => { if (!raf) raf = requestAnimationFrame(() => { raf = 0; merk(); }); }, { passive: true });
    merk();
    if (kort.length < 2 || !flex() || lagre.get(LS.sveip) === "1" || dyp || kar.scrollLeft > 10 || (sammeSide && !SVEIP_HINT)) { SVEIP_HINT = false; return; }
    const h = document.createElement("div");
    h.className = "sveip-hint"; h.setAttribute("aria-hidden", "true");
    h.innerHTML = `<span class="spor"><i></i></span><span>Sveip for neste kort</span>`;
    kar.parentElement.appendChild(h);
    if (!sammeSide && !rolig()) kar.classList.add("dytt");
    SVEIP_HINT = true;
    const sjekk = () => { if (kar.scrollLeft > 24) bort(true); };
    function bort(laert) {
      if (laert) lagre.set(LS.sveip, "1");
      SVEIP_HINT = false; kar.removeEventListener("scroll", sjekk);
      h.classList.add("ut"); setTimeout(() => h.remove(), 450);
    }
    kar.addEventListener("scroll", sjekk, { passive: true });
    clearTimeout(karusellEtterTegn.t); karusellEtterTegn.t = setTimeout(() => { if (h.isConnected && SVEIP_HINT) bort(false); }, 8000);
  }
  function tegnTrygt() {
    const a = document.activeElement;
    if (a && a.matches && a.matches("textarea, input")) { ventTegn = true; return; }
    if ($(".lys")) { ventTegn = true; return; }
    tegn();
  }
  function hoppTil(hvem, behavior = "smooth") {
    const el = $(`.kortplass[data-hvem="${CSS.escape(hvem)}"]`); if (!el) return;
    const kar = el.parentElement;
    if (getComputedStyle(kar).display === "flex") kar.scrollTo({ left: el.offsetLeft - kar.offsetLeft - (kar.clientWidth - el.clientWidth) / 2, behavior });
    else el.scrollIntoView({ block: "center", behavior });
  }
  const rullHilsener = (id) => setTimeout(() => { const h = $(`#k-${CSS.escape(id)} .hilsener`); if (h) h.scrollTop = h.scrollHeight; }, 50);
  // Baksiden er vist: svarene der er lest. Forsiden og «Siden sist» friskes opp når kortet har snudd seg.
  function lesSvar(id) {
    if (!ulesteSvar(id).length) return;
    svarLest(id);
    setTimeout(() => {
      const a = document.activeElement; if (a && a.matches && a.matches("textarea, input")) return;
      if ($(".lys")) return;
      tegnKort(id); rullHilsener(id); friskSist();
      $$(".velg .prikk.svar").forEach((el) => { const k = kortPaa(rute().a || dager()[0] || "").find((x) => x.hvem === el.parentElement.dataset.hopp); if (!k || !ulesteSvar(k.id).length) el.remove(); });
    }, 700);
  }
  function friskSist() {
    const el = $(".ss"); if (!el) return;
    const t = document.createElement("div"); t.innerHTML = sidenSistHtml();
    if (t.firstElementChild) el.replaceWith(t.firstElementChild); else el.remove();
  }
  function tipsKlikk(h) {
    const el = $(".tips");
    if (h === "skjul") { TIPS = false; lagre.set(LS.tips, JSON.stringify({ x: 1 })); if (el) el.remove(); return; }
    if (h === "installer" && INSTALLER) { const p = INSTALLER; INSTALLER = null; try { p.prompt(); } catch {} return; }
    TIPS_AAPEN = !TIPS_AAPEN;
    if (el) { const t = document.createElement("div"); t.innerHTML = tipsHtml(); if (t.firstElementChild) el.replaceWith(t.firstElementChild); }
  }

  // ---------- handlinger ----------
  function toast(t, ms = 2600) {
    const el = $("#toast"); el.textContent = t; el.hidden = false;
    clearTimeout(toast.t); toast.t = setTimeout(() => { el.hidden = true; }, ms);
  }
  async function likToggle(id, knapp) {
    const e = minId(), lid = id + "~" + e, her = DATA.lik[lid], v = her && her.v === 1 ? 0 : 1;
    const ny = { p: id, e, n: INN.n || e, v };
    DATA.lik[lid] = { ...ny, s: Date.now() }; tegnKort(id);
    if (v) { const b = $(`[data-lik="${CSS.escape(id)}"]`); if (b) b.classList.add("puls"); }
    try { await skriv(`gjest/${INN.g}/lik/${lid}`, ny); hent(); }
    catch { if (her) DATA.lik[lid] = her; else delete DATA.lik[lid]; tegnKort(id); toast(navigator.onLine ? "Fikk ikke lagret – prøv igjen" : "Ingen nett – prøv igjen senere"); }
  }
  async function send(id) {
    const ta = $(`[data-skriv="${CSS.escape(id)}"]`), t = (ta ? ta.value : "").trim(); if (!t) return;
    const hid = Array.from(crypto.getRandomValues(new Uint8Array(12)), (b) => (b % 36).toString(36)).join("") + Date.now().toString(36);
    const ny = { p: id, e: minId(), n: INN.n || minId(), t: t.slice(0, 500), x: false };
    DATA.hilsen[hid] = { ...ny, s: 0 }; UTKAST.delete(id); if (ta) ta.blur(); tegnKort(id);
    try { await skriv(`gjest/${INN.g}/hilsen/${hid}`, ny); await hent(); tegnKort(id); toast("Hilsenen er sendt"); }
    catch { delete DATA.hilsen[hid]; UTKAST.set(id, t); tegnKort(id); toast(navigator.onLine ? "Fikk ikke sendt – prøv igjen" : "Ingen nett – hilsenen ligger klar"); }
  }
  async function slett(hid) {
    const h = DATA.hilsen[hid]; if (!h || !confirmSlett()) return;
    DATA.hilsen[hid] = { ...h, x: true }; tegnKort(h.p);
    try { await skriv(`gjest/${INN.g}/hilsen/${hid}`, { x: true }, ["x"]); hent(); }
    catch { DATA.hilsen[hid] = h; tegnKort(h.p); toast("Fikk ikke slettet – prøv igjen"); }
  }
  const confirmSlett = () => true; // ingen dialogboks – kan skrives på nytt
  // Tegn bare ett kort på nytt (uten å miste plassen i karusellen)
  function tegnKort(id) {
    const gml = document.getElementById("k-" + id); if (!gml) return tegnTrygt();
    const k = synlig().find((x) => x.id === id); if (!k) return tegnTrygt();
    const nr = Array.from(gml.parentElement.children).indexOf(gml), tmp = document.createElement("div");
    tmp.innerHTML = kortHtml(k, nr); gml.replaceWith(tmp.firstElementChild); fyllAlle();
  }
  // Stor visning (v107): bla gjennom bildene med sveip, piler eller piltaster – i samme rekkefølge som albumet. ▶ spiller av som lysbilder.
  // Tre flater ligger på rekke (forrige · dette · neste); etter hvert bytte flyttes den ytterste flata over på motsatt side og fylles på nytt.
  function lysboks(id, K, spillAv) {
    K = K && K.length ? K : synlig().sort(albumRekkef);
    let i = K.findIndex((x) => x.id === id); if (i < 0) return;
    const VARIG = 4500, apner = document.activeElement;
    let spiller = null, laas = null, dra = null, opptatt = false, dratt = false;
    const d = document.createElement("div"); d.className = "lys"; d.setAttribute("role", "dialog"); d.setAttribute("aria-modal", "true"); d.setAttribute("aria-label", "Bildene i stort format");
    d.innerHTML = `<div class="lys-topp"><span class="lys-nr" aria-live="polite"></span><button class="lys-spill" data-l="spill"></button><button class="lukk" data-l="lukk" aria-label="Lukk">×</button></div>
      <div class="lys-bane"><div class="lys-spor"><div class="lys-b"></div><div class="lys-b"></div><div class="lys-b"></div></div></div>
      <button class="lys-pil forrige" data-l="forrige" aria-label="Forrige bilde">${IK.venstre}</button><button class="lys-pil neste" data-l="neste" aria-label="Neste bilde">${IK.hoyre}</button>
      <div class="lys-fot"><p class="cap"></p><p class="lys-meta"></p><div class="lys-fram" aria-hidden="true"><i></i></div></div>`;
    const spor = $(".lys-spor", d), bane = $(".lys-bane", d), B = $$(".lys-b", d);
    const sett = (el, k) => {
      el.innerHTML = k ? `<img data-b="${esc(k.b)}" alt="Bildet fra ${esc(k.n || navnPaa(k.hvem))}, ${esc(pen(k.d, false))}" draggable="false"><span class="laster">Henter bildet …</span>` : "";
      const im = $("img", el); if (im) fyll(im);
    };
    const flytt = (x, anim) => { spor.style.transition = anim && !rolig() ? "transform .28s cubic-bezier(.2, .7, .2, 1)" : "none"; spor.style.transform = `translate3d(calc(-33.3333% + ${Math.round(x)}px), 0, 0)`; };
    function tekst() {
      const k = K[i], sted = k.sted || (stedFor(k.d) || {}).navn || "", navn = k.n || navnPaa(k.hvem);
      $(".lys-nr", d).textContent = `${i + 1} av ${K.length}`;
      $(".cap", d).innerHTML = `<b>${esc(navn)}:</b> ${esc(k.tekst || "")}`;
      $(".lys-meta", d).innerHTML = `<span>${esc([sted, stor(pen(k.d))].filter(Boolean).join(" · "))}</span><a href="${kortLenke(k)}" data-l="kort">Se kortet ›</a>`;
      $(".forrige", d).disabled = i === 0; $(".neste", d).disabled = i === K.length - 1;
    }
    function til(n) { i = n; B.forEach((el, x) => sett(el, K[i - 1 + x])); flytt(0, false); tekst(); }
    function gaa(r, fraSpill) {
      if (opptatt) return;
      if (!fraSpill) stopp();
      const m = i + r;
      if (m < 0 || m >= K.length) { flytt(0, true); return; }
      opptatt = true; flytt(-r * bane.clientWidth, true);
      let gjort = false;
      const ferdig = (e) => {
        if (gjort || (e && e.target !== spor)) return;
        gjort = true; spor.removeEventListener("transitionend", ferdig); clearTimeout(t);
        i = m;
        if (r > 0) { const el = B.shift(); spor.appendChild(el); B.push(el); sett(el, K[i + 1]); }
        else { const el = B.pop(); spor.insertBefore(el, spor.firstChild); B.unshift(el); sett(el, K[i - 1]); }
        flytt(0, false); tekst(); opptatt = false;
      };
      const t = setTimeout(ferdig, rolig() ? 0 : 360);
      spor.addEventListener("transitionend", ferdig);
    }
    const spillKnapp = () => { const b = $(".lys-spill", d); b.innerHTML = spiller ? `${IK.pause}<span>Pause</span>` : `${IK.spill}<span>Spill av</span>`; b.setAttribute("aria-pressed", String(!!spiller)); };
    function start() {
      if (spiller || K.length < 2) return;
      if (i >= K.length - 1) til(0);
      spiller = setInterval(() => { if (i >= K.length - 1) stopp(); else gaa(1, true); }, VARIG);
      d.classList.add("spiller"); spillKnapp();
      try { if (navigator.wakeLock) navigator.wakeLock.request("screen").then((l) => { if (spiller) laas = l; else l.release(); }).catch(() => {}); } catch {}
    }
    function stopp() {
      if (!spiller) return;
      clearInterval(spiller); spiller = null; d.classList.remove("spiller"); spillKnapp();
      try { if (laas) laas.release(); } catch {} laas = null;
    }
    function lukk() {
      stopp(); d.remove(); document.removeEventListener("keydown", tast); document.documentElement.classList.remove("lys-aapen");
      try { if (apner && document.contains(apner)) apner.focus({ preventScroll: true }); } catch {}
      if (ventTegn) { ventTegn = false; tegn(); }
    }
    // Bildet fyller hele flata (object-fit: contain) – regn ut om trykket traff selve bildet eller det svarte rundt
    const paaBildet = (e) => {
      const im = e.target; if (im.tagName !== "IMG" || !im.naturalWidth) return im.tagName === "IMG";
      const r = im.getBoundingClientRect(), k = Math.min(r.width / im.naturalWidth, r.height / im.naturalHeight), w = im.naturalWidth * k, h = im.naturalHeight * k;
      return Math.abs(e.clientX - (r.left + r.width / 2)) <= w / 2 && Math.abs(e.clientY - (r.top + r.height / 2)) <= h / 2;
    };
    const tast = (e) => {
      if (e.key === "Escape") lukk(); else if (e.key === "ArrowRight") gaa(1); else if (e.key === "ArrowLeft") gaa(-1);
      else if (e.key === " " && !(e.target.closest && e.target.closest("button, a"))) { e.preventDefault(); if (spiller) stopp(); else start(); }
    };
    d.addEventListener("click", (e) => {
      const t = e.target.closest("[data-l]");
      if (!t) { if (!dratt && !paaBildet(e) && !e.target.closest(".lys-fot, .lys-topp")) lukk(); return; }
      const h = t.dataset.l;
      if (h === "lukk" || h === "kort") lukk(); else if (h === "forrige") gaa(-1); else if (h === "neste") gaa(1); else if (h === "spill") { if (spiller) stopp(); else start(); }
    });
    // Sveip: til siden = forrige/neste, nedover = lukk. Ikke mens bildet er zoomet inn med to fingre.
    const zoomet = () => !!(window.visualViewport && window.visualViewport.scale > 1.05);
    const nullstill = () => { d.style.removeProperty("--lys-a"); setTimeout(() => { dratt = false; }, 0); };
    bane.addEventListener("pointerdown", (e) => {
      if (opptatt || (e.pointerType === "mouse" && e.button !== 0)) return;
      if (dra) { dra = null; flytt(0, true); nullstill(); return; } // en finger til: avbryt (to fingre zoomer)
      dra = { id: e.pointerId, x: e.clientX, y: e.clientY, t: performance.now(), akse: "" };
    });
    bane.addEventListener("pointermove", (e) => {
      if (!dra || e.pointerId !== dra.id || zoomet()) return;
      const dx = e.clientX - dra.x, dy = e.clientY - dra.y;
      if (!dra.akse) {
        if (Math.hypot(dx, dy) < 8) return;
        dra.akse = Math.abs(dx) >= Math.abs(dy) ? "x" : "y"; dratt = true; stopp();
        try { bane.setPointerCapture(e.pointerId); } catch {}
      }
      if (dra.akse === "x") flytt((dx > 0 && i === 0) || (dx < 0 && i === K.length - 1) ? dx / 3 : dx, false);
      else if (dy > 0) { spor.style.transition = "none"; spor.style.transform = `translate3d(-33.3333%, ${Math.round(dy)}px, 0)`; d.style.setProperty("--lys-a", String(Math.max(0.3, 1 - dy / 420))); }
    });
    const slipp = (e) => {
      if (!dra || e.pointerId !== dra.id) return;
      const dx = e.clientX - dra.x, dy = e.clientY - dra.y, fart = Math.abs(dx) / Math.max(1, performance.now() - dra.t), a = dra.akse;
      dra = null; nullstill();
      if (!a || zoomet() || e.type === "pointercancel") { flytt(0, true); return; }
      if (a === "y") { if (dy > 90) lukk(); else flytt(0, true); return; }
      if (Math.abs(dx) > Math.min(90, bane.clientWidth * 0.18) || (fart > 0.45 && Math.abs(dx) > 24)) gaa(dx < 0 ? 1 : -1); else flytt(0, true);
    };
    bane.addEventListener("pointerup", slipp); bane.addEventListener("pointercancel", slipp);
    document.body.appendChild(d); document.documentElement.classList.add("lys-aapen");
    til(i); spillKnapp(); $(".lukk", d).focus();
    document.addEventListener("keydown", tast);
    if (spillAv) start();
  }
  document.addEventListener("click", (e) => {
    const t = e.target.closest && e.target.closest("[data-lik],[data-snu],[data-send],[data-slett],[data-stor],[data-hopp],[data-loggut],[data-meg],[data-skrivut],[data-lys],[data-lysbilder],[data-filter],[data-tips]");
    if (!t) return;
    if (t.hasAttribute("data-skrivut")) { window.print(); return; }
    if (t.dataset.lik) likToggle(t.dataset.lik, t);
    else if (t.dataset.snu) {
      const id = t.dataset.snu, el = $(`#k-${CSS.escape(id)} .pkort`); if (!el) return;
      const på = !SNUDD.has(id); if (på) SNUDD.add(id); else SNUDD.delete(id);
      el.classList.toggle("snudd", på);
      $(".forside", el).setAttribute("aria-hidden", på); $(".bakside", el).setAttribute("aria-hidden", !på);
      if (på && !UTKAST.get(id)) setTimeout(() => { const h = $(".hilsener", el); if (h) h.scrollTop = h.scrollHeight; }, 50);
      if (på) { hent(); brTell("sn"); lesSvar(id); } // nye hilsener med en gang kortet snus
    }
    else if (t.dataset.send) send(t.dataset.send);
    else if (t.dataset.slett) slett(t.dataset.slett);
    else if (t.dataset.stor) { lysboks(t.dataset.stor); brTell("st"); }
    else if (t.dataset.lys) { e.preventDefault(); lysboks(t.dataset.lys, albumUtvalg()); brTell("st"); }
    else if (t.hasAttribute("data-lysbilder")) { const K = albumUtvalg(); if (K.length) { lysboks(K[0].id, K, true); brTell("st"); } }
    else if (t.hasAttribute("data-filter")) { ALBUM_HVEM = t.dataset.filter; tegn(); }
    else if (t.dataset.tips) tipsKlikk(t.dataset.tips);
    else if (t.dataset.hopp) {
      const topp = t.classList.contains("ss-bit") && $(".dagtopp"); // fra «Siden sist»: rull først ned til kortene
      if (topp) { topp.scrollIntoView({ behavior: rolig() ? "auto" : "smooth", block: "start" }); setTimeout(() => hoppTil(t.dataset.hopp), 450); }
      else hoppTil(t.dataset.hopp);
    }
    else if (t.hasAttribute("data-loggut")) loggUt();
    else if (t.hasAttribute("data-meg")) toast(`Logget inn som ${INN.n || ""} (${INN.e})`);
  });
  document.addEventListener("input", (e) => {
    const ta = e.target.closest && e.target.closest("[data-skriv]"); if (!ta) return;
    UTKAST.set(ta.dataset.skriv, ta.value);
    const b = ta.parentElement.querySelector("[data-send]"); if (b) b.disabled = !ta.value.trim();
    ta.style.height = "auto"; ta.style.height = Math.min(120, ta.scrollHeight) + "px";
  });
  document.addEventListener("keydown", (e) => {
    const ta = e.target.closest && e.target.closest("[data-skriv]");
    if (ta && e.key === "Enter" && (e.metaKey || e.ctrlKey)) { e.preventDefault(); send(ta.dataset.skriv); }
  });
  document.addEventListener("focusout", () => setTimeout(() => { if (ventTegn && !(document.activeElement && document.activeElement.matches("textarea, input")) && !$(".lys")) { ventTegn = false; tegn(); } }, 200));
  window.addEventListener("hashchange", () => { if (/[#&]i=/.test(location.hash)) { lesInvitasjon(); OPP = lesJson(LS.opp, null); } tegn(); });
  // Merk som sett etter en stund på siden (da forsvinner «Ny» neste gang)
  setTimeout(() => { if (INN && INN.g) lagre.set(LS.sett, String(Date.now())); }, 8000);
  let SKJULT = 0; // siden kan ligge åpen i dagevis (hjemskjermen): borte i over en halvtime regnes som et nytt besøk
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "visible") { if (SKJULT && Date.now() - SKJULT > 30 * 60e3 && INN && INN.g) { FORRIGE = SKJULT; tegnTrygt(); } SKJULT = 0; hent(); }
    else if (INN && INN.g) { SKJULT = Date.now(); lagre.set(LS.sett, String(SKJULT)); }
  });
  window.addEventListener("online", () => hent());
  setInterval(() => { if (document.visibilityState === "visible") hent(); }, 30e3);

  // ---------- start ----------
  tegn();
  if (OPP && INN && INN.rt && !INN.g) finnInngang().then(() => hent()).then(tegn).catch((e) => { if (e.kode === "IKKE_PAA_LISTA") { INN = null; lagre.del(LS.inn); visFeilInn("Kontoen står ikke på gjestelista (ennå). Spør familien."); } });
  else hent();
})();
