// ===================== Bài của tôi và các công cụ luyện tập =====================
// Nguồn bài: (1) file đặt trong thư mục my-songs/ rồi chạy build.py; (2) nút "📂 Thêm bài" (lưu trong trình duyệt).
const MY_FILES = /*__MY_FILES__*/null;
if (MY_FILES) {
  WIDE_PRAC = true;
  NOTE_GAP = 1.5;
  noteSpace = dt => Math.max(40, 70 * Math.pow(Math.min(dt, 4), 0.75));
  // Bản local chỉ hiện bài có sẵn đã chọn. Để trống [] để giữ tất cả.
  const KEEP_SONGS = ["birthday"];
  if (KEEP_SONGS.length) for (let i = SONGS.length - 1; i >= 0; i--) if (!KEEP_SONGS.includes(SONGS[i].id)) SONGS.splice(i, 1);
}

// ---- Trường độ: chọn hình nốt gần nhất với số phách thực tế ----
const NOTE_TYPES = [[6, "whole", 1], [4, "whole", 0], [3, "half", 1], [2, "half", 0], [1.5, "quarter", 1], [1, "quarter", 0],
  [0.75, "eighth", 1], [0.5, "eighth", 0], [0.375, "sixteenth", 1], [0.25, "sixteenth", 0]];
function typeOf(beats) {
  let best = NOTE_TYPES[0], bd = Infinity;
  NOTE_TYPES.forEach(t => { const dd = Math.abs(Math.log(beats / t[0])); if (dd < bd) { bd = dd; best = t; } });
  return best;
}
function finishNote(n) {
  const [, type, dot] = typeOf(n.beats);
  n.type = type; n.dot = !!dot;
  if (!n.rest) n.midi = midiOf(n.d, n.acc);
  return n;
}

// ---- Từ danh sách nốt (thời điểm + độ dài, tính bằng phách) ra một làn nốt có dấu lặng và ô nhịp ----
// evs: [{ on, dur, d, acc, fing }], mStarts: thời điểm bắt đầu từng ô nhịp + thời điểm kết thúc bài
function buildLane(evs, mStarts) {
  if (!evs.length) return null;
  const EPS = 1e-4, endAll = mStarts[mStarts.length - 1], out = [];
  const barOf = t => { let i = 0; while (i + 1 < mStarts.length - 1 && mStarts[i + 1] <= t + EPS) i++; return i; };
  const REST_V = [4, 3, 2, 1.5, 1, 0.75, 0.5, 0.25];
  const rest = (a, b) => {
    while (a < b - EPS) {
      const bar = barOf(a), segEnd = Math.min(b, mStarts[bar + 1] != null && mStarts[bar + 1] > a + EPS ? mStarts[bar + 1] : b);
      let left = segEnd - a;
      while (left > EPS) {
        const v = REST_V.find(x => x <= left + EPS) || left;
        out.push(finishNote({ rest: true, beats: v, bar }));
        a += v; left -= v;
      }
      a = Math.max(a, segEnd);
    }
  };
  const groups = new Map();
  evs.forEach(e => { const k = Math.round(e.on * 1000) / 1000; if (!groups.has(k)) groups.set(k, []); groups.get(k).push(e); });
  const ons = [...groups.keys()].sort((x, y) => x - y);
  let t = 0;
  ons.forEach((on, k) => {
    if (on > t + EPS) rest(t, on);
    const g = groups.get(on), next = k + 1 < ons.length ? ons[k + 1] : Infinity;
    let end = Math.min(next, on + Math.max(...g.map(e => e.dur)));
    if (end - on < 0.05) end = Math.min(next, on + 0.25);
    const seen = new Set(), bar = barOf(on), lyr = (g.find(e => e.lyric) || {}).lyric;
    g.sort((x, y) => x.d - y.d).forEach(e => {
      const m = midiOf(e.d, e.acc);
      if (seen.has(m)) return;
      const n = finishNote({ d: e.d, acc: e.acc, beats: end - on, fing: e.fing || 0, bar, chord: seen.size > 0 });
      if (lyr && !seen.size) n.lyric = lyr; // lời bài hát: gắn vào nốt đầu của bước
      out.push(n);
      seen.add(m);
    });
    t = end;
  });
  if (endAll > t + EPS) rest(t, endAll);
  return out;
}
// Đặt tên nốt cho phím MIDI theo hóa biểu (giọng giáng thì dùng ♭)
function spellNote(m, key) {
  const s = spellMidi(m, key < 0 ? -1 : 1);
  return { d: (Math.floor(m / 12) - 1) * 7 + s.li, acc: s.acc };
}

// ---- MIDI (.mid) ----
function parseMidiFile(buf) {
  const b = new Uint8Array(buf);
  let p = 0;
  const u32 = () => ((b[p++] << 24) | (b[p++] << 16) | (b[p++] << 8) | b[p++]) >>> 0;
  const u16 = () => (b[p++] << 8) | b[p++];
  const str = n => { const x = String.fromCharCode(...b.subarray(p, p + n)); p += n; return x; };
  const vlq = () => { let v = 0, c; do { c = b[p++]; v = (v << 7) | (c & 0x7f); } while (c & 0x80 && p < b.length); return v; };
  if (str(4) !== "MThd") throw new Error("Không phải file MIDI");
  const hl = u32(); u16(); const ntr = u16(), div = u16();
  p = 8 + hl;
  if (div & 0x8000) throw new Error("File MIDI dạng SMPTE chưa hỗ trợ");
  const notes = [], tsigs = [];
  let key = null, tempo = null;
  for (let tr = 0; tr < ntr && p + 8 <= b.length; tr++) {
    const id = str(4), len = u32(), end = Math.min(b.length, p + len);
    if (id !== "MTrk") { p = end; continue; }
    let tick = 0, rs = 0;
    const open = {};
    while (p < end) {
      tick += vlq();
      let st = b[p];
      if (st & 0x80) p++; else st = rs;
      if (st === 0xff) {
        const type = b[p++], l = vlq(), data = b.subarray(p, p + l);
        p += l;
        if (type === 0x51 && tempo == null && l >= 3) tempo = (data[0] << 16) | (data[1] << 8) | data[2];
        else if (type === 0x58 && l >= 2) tsigs.push({ on: tick / div, num: data[0], den: 1 << data[1] });
        else if (type === 0x59 && key == null && l >= 1) key = (data[0] << 24) >> 24;
      } else if (st === 0xf0 || st === 0xf7) { p += vlq(); }
      else {
        rs = st;
        const cmd = st & 0xf0, ch = st & 15, a = b[p++], v = cmd === 0xc0 || cmd === 0xd0 ? 0 : b[p++];
        if (ch === 9) continue; // kênh trống
        const k = ch * 128 + a;
        if (cmd === 0x90 && v > 0) (open[k] = open[k] || []).push(notes.push({ on: tick / div, end: null, m: a, src: tr * 16 + ch }) - 1);
        else if (cmd === 0x80 || cmd === 0x90) { const q = open[k]; if (q && q.length) notes[q.shift()].end = tick / div; }
      }
    }
    Object.values(open).forEach(q => q.forEach(i => { notes[i].end = tick / div; }));
    p = end;
  }
  if (!notes.length) throw new Error("File MIDI không có nốt nào");
  // Lượng tử hóa về lưới móc kép hoặc chùm ba
  const qz = x => { const a = Math.round(x * 4) / 4, c = Math.round(x * 3) / 3; return Math.abs(a - x) <= Math.abs(c - x) ? a : c; };
  notes.forEach(n => { n.on = qz(n.on); n.dur = Math.max(0.25, qz(n.end) - n.on); });
  // Chia tay: nếu có ≥ 2 track/kênh thì track cao hơn là tay phải; chỉ 1 track thì chia ở Đô giữa
  const srcs = {};
  notes.forEach(n => { (srcs[n.src] = srcs[n.src] || []).push(n.m); });
  const avg = a => a.reduce((x, y) => x + y, 0) / a.length;
  const ids = Object.keys(srcs).sort((x, y) => srcs[y].length - srcs[x].length);
  let handOf;
  if (ids.length >= 2) {
    const [r, l] = [ids[0], ids[1]].sort((x, y) => avg(srcs[y]) - avg(srcs[x])), ar = avg(srcs[r]), al = avg(srcs[l]);
    handOf = n => n.src == r ? "rh" : n.src == l ? "lh" : Math.abs(n.m - ar) < Math.abs(n.m - al) ? "rh" : "lh";
  } else handOf = n => n.m >= 60 ? "rh" : "lh";
  key = key == null ? 0 : Math.max(-7, Math.min(7, key));
  // Ô nhịp theo số chỉ nhịp
  const last = Math.max(...notes.map(n => n.on + n.dur));
  if (!tsigs.length || tsigs[0].on > 0) tsigs.unshift({ on: 0, num: 4, den: 4 });
  const mStarts = [];
  let t = 0, si = 0;
  while (t < last - 1e-4) {
    while (si + 1 < tsigs.length && tsigs[si + 1].on <= t + 1e-4) si++;
    mStarts.push(t);
    t += tsigs[si].num * 4 / tsigs[si].den;
  }
  mStarts.push(t);
  const ev = h => notes.filter(n => handOf(n) === h).map(n => ({ on: n.on, dur: n.dur, ...spellNote(n.m, key) }));
  return { title: "", key, bpm: tempo ? Math.round(60e6 / tempo) : 100, rh: buildLane(ev("rh"), mStarts), lh: buildLane(ev("lh"), mStarts),
    bars: mStarts.length - 1, src: "MIDI" };
}

// ---- MusicXML (.musicxml / .xml / .mxl nén) ----
async function unzipFirstScore(buf) {
  const dv = new DataView(buf), u8 = new Uint8Array(buf), files = {};
  let e = buf.byteLength - 22;
  while (e >= 0 && dv.getUint32(e, true) !== 0x06054b50) e--;
  if (e < 0) throw new Error("File .mxl bị hỏng");
  let p = dv.getUint32(e + 16, true);
  for (let i = dv.getUint16(e + 10, true); i > 0; i--) {
    if (dv.getUint32(p, true) !== 0x02014b50) break;
    const method = dv.getUint16(p + 10, true), size = dv.getUint32(p + 20, true), nl = dv.getUint16(p + 28, true);
    const xl = dv.getUint16(p + 30, true), cl = dv.getUint16(p + 32, true), off = dv.getUint32(p + 42, true);
    const name = new TextDecoder().decode(u8.subarray(p + 46, p + 46 + nl));
    const start = off + 30 + dv.getUint16(off + 26, true) + dv.getUint16(off + 28, true);
    files[name] = { method, data: u8.slice(start, start + size) };
    p += 46 + nl + xl + cl;
  }
  const read = async f => {
    if (f.method === 0) return f.data.buffer;
    if (typeof DecompressionStream === "undefined") throw new Error("Trình duyệt chưa giải nén được .mxl – hãy xuất file .musicxml");
    return new Response(new Blob([f.data]).stream().pipeThrough(new DecompressionStream("deflate-raw"))).arrayBuffer();
  };
  let path = null;
  if (files["META-INF/container.xml"]) {
    const c = new DOMParser().parseFromString(decodeText(await read(files["META-INF/container.xml"])), "application/xml");
    const rf = c.querySelector("rootfile");
    path = rf && rf.getAttribute("full-path");
  }
  if (!path || !files[path]) path = Object.keys(files).find(n => !n.startsWith("META-INF") && /\.(musicxml|xml)$/i.test(n));
  if (!path) throw new Error("Không tìm thấy bản nhạc trong file .mxl");
  return decodeText(await read(files[path]));
}
function decodeText(buf) {
  const u = new Uint8Array(buf);
  if (u[0] === 0xff && u[1] === 0xfe) return new TextDecoder("utf-16le").decode(u);
  if (u[0] === 0xfe && u[1] === 0xff) return new TextDecoder("utf-16be").decode(u);
  return new TextDecoder().decode(u);
}
function parseMusicXml(text) {
  const doc = new DOMParser().parseFromString(text, "application/xml");
  if (doc.querySelector("parsererror")) throw new Error("File MusicXML bị lỗi");
  if (doc.querySelector("score-timewise")) throw new Error("MusicXML dạng timewise chưa hỗ trợ – hãy xuất lại bằng MuseScore");
  const kids = (el, tag) => [...el.children].filter(c => c.tagName === tag);
  const kid = (el, tag) => kids(el, tag)[0];
  const num = (el, tag, def = 0) => { const c = el && el.querySelector(tag); return c ? +c.textContent : def; };
  const parts = [...doc.querySelectorAll("score-partwise > part")];
  if (!parts.length) throw new Error("Không có bè nào trong bản nhạc");
  const staves = pt => Math.max(1, ...[...pt.querySelectorAll("attributes > staves")].map(x => +x.textContent || 1));
  // Ưu tiên bè piano (2 khuông): khuông 1 = tay phải, khuông 2 = tay trái; không có thì bè 1 = phải, bè 2 = trái
  const piano = parts.find(pt => staves(pt) >= 2);
  const plan = piano ? [[piano, "rh"], [piano, "lh"]] : parts.slice(0, 2).map((pt, i) => [pt, i ? "lh" : "rh"]);
  let key = null, tempo = null, mStarts = null;
  const evs = { rh: [], lh: [] };
  const used = new Set();
  plan.forEach(([pt, hand]) => {
    if (used.has(pt)) return;
    used.add(pt);
    let div = 1, t0 = 0;
    const starts = [], open = {};
    kids(pt, "measure").forEach(ms => {
      starts.push(t0);
      let pos = 0, maxPos = 0, lastOn = 0;
      [...ms.children].forEach(c => {
        if (c.tagName === "attributes") {
          if (kid(c, "divisions")) div = +kid(c, "divisions").textContent || 1;
          const f = c.querySelector("key > fifths");
          if (f && key == null) key = +f.textContent;
        } else if (c.tagName === "direction" || c.tagName === "sound") {
          const snd = c.tagName === "sound" ? c : c.querySelector("sound");
          if (tempo == null && snd && snd.getAttribute("tempo")) tempo = +snd.getAttribute("tempo");
          const pm = c.querySelector("metronome > per-minute");
          if (tempo == null && pm && +pm.textContent) tempo = +pm.textContent;
        } else if (c.tagName === "backup") pos -= num(c, "duration") / div;
        else if (c.tagName === "forward") { pos += num(c, "duration") / div; maxPos = Math.max(maxPos, pos); }
        else if (c.tagName === "note") {
          if (kid(c, "grace") || kid(c, "cue")) return; // bỏ nốt hoa mỹ
          const dur = num(c, "duration") / div, isChord = !!kid(c, "chord");
          const on = isChord ? lastOn : pos;
          if (!isChord) { lastOn = pos; pos += dur; maxPos = Math.max(maxPos, pos); }
          const pitch = kid(c, "pitch");
          if (!pitch || kid(c, "rest")) return;
          const staff = +(kid(c, "staff") || { textContent: 1 }).textContent || 1;
          const h = piano ? (staff >= 2 ? "lh" : "rh") : hand;
          const step = pitch.querySelector("step").textContent.trim(), oct = num(pitch, "octave", 4);
          let acc = Math.round(num(pitch, "alter", 0)), d = oct * 7 + LETTERS.indexOf(step);
          const m = midiOf(d, acc);
          if (Math.abs(acc) > 1) ({ d, acc } = spellNote(m, key || 0)); // thăng kép / giáng kép: đổi sang tên khác
          const ties = [...c.querySelectorAll(":scope > tie")].map(x => x.getAttribute("type"));
          const absOn = t0 + on, tk = h + m;
          if (ties.includes("stop") && open[tk]) { // nốt nối: kéo dài nốt trước, không phải bấm lại
            open[tk].dur = absOn + dur - open[tk].on;
            if (!ties.includes("start")) delete open[tk];
            return;
          }
          const fg = c.querySelector("notations technical fingering");
          const fing = fg ? +(fg.textContent.match(/[1-5]/) || [0])[0] : 0;
          const e = { on: absOn, dur, d, acc, fing };
          const ly = [...c.children].find(x => x.tagName === "lyric" && (x.getAttribute("number") || "1") === "1") ||
            [...c.children].find(x => x.tagName === "lyric");
          if (ly) {
            const txt = [...ly.children].filter(x => x.tagName === "text").map(x => x.textContent).join("").trim();
            const syl = (ly.querySelector("syllabic") || {}).textContent;
            if (txt) e.lyric = txt + (syl === "begin" || syl === "middle" ? "-" : "");
          }
          evs[h].push(e);
          if (ties.includes("start")) open[tk] = e;
        }
      });
      t0 += maxPos > 0 ? maxPos : 4;
    });
    starts.push(t0);
    if (!mStarts) mStarts = starts;
  });
  const title = (doc.querySelector("work > work-title") || doc.querySelector("movement-title") ||
    doc.querySelector("credit > credit-words") || { textContent: "" }).textContent.trim();
  key = Math.max(-7, Math.min(7, key || 0));
  return { title, key, bpm: tempo ? Math.round(tempo) : 100, rh: buildLane(evs.rh, mStarts), lh: buildLane(evs.lh, mStarts),
    bars: mStarts.length - 1, src: "MusicXML" };
}

async function parseScoreFile(name, buf) {
  const u = new Uint8Array(buf, 0, Math.min(4, buf.byteLength)), sig = String.fromCharCode(...u);
  let r;
  if (sig !== "MThd" && !sig.startsWith("PK") && !/\.(musicxml|xml)$/i.test(name))
    throw new Error("chỉ nhận file MusicXML (.musicxml, .mxl) hoặc MIDI (.mid)");
  if (sig === "MThd") r = parseMidiFile(buf);
  else if (sig.startsWith("PK")) r = parseMusicXml(await unzipFirstScore(buf));
  else r = parseMusicXml(decodeText(buf));
  if (!r.rh && !r.lh) throw new Error("Không đọc được nốt nào");
  const base = name.replace(/\.[^.]+$/, "");
  const hands = r.rh && r.lh ? "hai tay" : r.rh ? "chỉ có tay phải" : "chỉ có tay trái";
  return { name: r.title && r.title.length > 1 ? r.title : base, key: r.key, bpm: Math.max(40, Math.min(200, r.bpm)),
    rh: r.rh, lh: r.lh, user: true, desc: `Bài của tôi · ${base} (${r.src}) · ${r.bars} ô nhịp · ${hands}` };
}

// ---- Lưu bài đã nhập trong trình duyệt (dạng gọn) ----
const encLane = ns => ns && ns.map(n => [n.rest ? -1 : n.d, n.acc || 0, +n.beats.toFixed(4), n.fing || 0, n.bar, n.chord ? 1 : 0,
  ...(n.lyric ? [n.lyric] : [])]);
const decLane = a => a && a.map(([d, acc, beats, fing, bar, chord, lyric]) =>
  finishNote(d < 0 ? { rest: true, beats, bar } : { d, acc, beats, fing, bar, chord: !!chord, ...(lyric ? { lyric } : {}) }));
const myStore = () => lsGet("mySongs", []);
function addMySong(pc, stored) {
  pc.user = true;
  if (stored) pc.stored = true;
  SONGS.push(pc);
  return SONGS.length - 1;
}
function selectSong(i) {
  state.pieceIdx.song = i;
  lsSet("pracPiece", state.pieceIdx);
  if (state.phase === "song") startPractice("song");
}

// ---- Giao diện: nút Thêm bài / Xóa bài, kéo thả file vào trang ----
(function initLocal() {
  const css = document.createElement("style");
  css.textContent = `.myopts { display: inline-flex; gap: 8px; align-items: center; flex-wrap: wrap; justify-content: center; }
  .myopts button { border: 1px solid var(--border); background: var(--card); color: var(--ink); padding: 8px 12px; border-radius: 10px;
    cursor: pointer; font: inherit; }
  .myopts .msg { font-size: .85rem; color: var(--muted, inherit); max-width: 340px; }
  .myopts .msg.bad { color: var(--bad); }
  body.dropping { outline: 3px dashed var(--accent); outline-offset: -8px; }`;
  document.head.appendChild(css);
  const box = document.createElement("span");
  box.className = "myopts"; box.id = "myOpts";
  box.innerHTML = '<button id="importBtn" title="Thêm bài từ file MusicXML (.musicxml, .mxl) hoặc MIDI (.mid) – có thể kéo thả file vào trang">📂 Thêm bài</button>' +
    '<button id="delSongBtn" title="Xóa bài này khỏi Bài của tôi">🗑 Xóa bài</button>' +
    '<input type="file" id="importFile" accept=".mid,.midi,.mxl,.musicxml,.xml" multiple hidden><span class="msg" id="myMsg"></span>';
  $("practiceOpts").appendChild(box);
  const msg = (t, bad) => { $("myMsg").textContent = t; $("myMsg").className = "msg" + (bad ? " bad" : ""); };
  const refresh = () => {
    const song = state.phase === "song", pc = song && state.prac && state.prac.piece;
    box.style.display = song ? "" : "none";
    $("delSongBtn").style.display = pc && pc.stored ? "" : "none";
  };
  const _view = view, _start = startPractice;
  view = function (name) { _view(name); refresh(); };
  startPractice = function (kind) { _start(kind); refresh(); };

  async function importFiles(files) {
    let last = -1, ok = 0;
    const errs = [], list = myStore();
    for (const f of files) {
      try {
        const pc = await parseScoreFile(f.name, await f.arrayBuffer());
        pc.id = "u" + Date.now().toString(36) + ok;
        list.push({ id: pc.id, name: pc.name, desc: pc.desc, key: pc.key, bpm: pc.bpm, rh: encLane(pc.rh), lh: encLane(pc.lh) });
        last = addMySong(pc, true); ok++;
      } catch (e) { errs.push(f.name + ": " + e.message); }
    }
    try { localStorage.setItem("mySongs", JSON.stringify(list)); }
    catch (e) { errs.push(MY_FILES ? "Bộ nhớ trình duyệt đã đầy – hãy chép file vào thư mục my-songs rồi chạy build.py" : "Không lưu được bài trong trình duyệt."); }
    if (last >= 0) { if (state.phase !== "song") setMode("song"); selectSong(last); }
    msg((ok ? `Đã thêm ${ok} bài. ` : "") + errs.join(" · "), errs.length > 0);
  }
  $("importBtn").onclick = () => $("importFile").click();
  $("importFile").onchange = () => { const f = [...$("importFile").files]; $("importFile").value = ""; if (f.length) importFiles(f); };
  $("delSongBtn").onclick = () => {
    const pc = state.prac && state.prac.piece;
    if (!pc || !pc.stored || !confirm(`Xóa bài “${pc.name}” khỏi Bài của tôi?`)) return;
    lsSet("mySongs", myStore().filter(x => x.id !== pc.id));
    SONGS.splice(SONGS.indexOf(pc), 1);
    selectSong(Math.max(0, state.pieceIdx.song - 1));
    msg("Đã xóa bài.");
  };
  // Kéo thả file vào trang
  let depth = 0;
  document.addEventListener("dragenter", e => { if (e.dataTransfer && [...e.dataTransfer.types].includes("Files")) { depth++; document.body.classList.add("dropping"); } });
  document.addEventListener("dragleave", () => { if (--depth <= 0) { depth = 0; document.body.classList.remove("dropping"); } });
  document.addEventListener("dragover", e => e.preventDefault());
  document.addEventListener("drop", e => {
    e.preventDefault(); depth = 0; document.body.classList.remove("dropping");
    const f = [...(e.dataTransfer ? e.dataTransfer.files : [])];
    if (f.length) importFiles(f);
  });

  // Bài trong thư mục my-songs (nhúng sẵn lúc build) + bài đã thêm bằng nút
  myStore().forEach(x => {
    try { addMySong({ id: x.id, name: x.name, desc: x.desc, key: x.key, bpm: x.bpm, rh: decLane(x.rh), lh: decLane(x.lh) }, true); }
    catch (e) { console.warn("Bỏ qua bài lỗi", x.name, e); }
  });
  (async () => {
    const at = SONGS.findIndex(x => x.stored); // bài trong thư mục xếp trước bài thêm bằng nút
    const fromFiles = [];
    for (const f of MY_FILES || []) {
      try {
        const bin = Uint8Array.from(atob(f.data), c => c.charCodeAt(0));
        const pc = await parseScoreFile(f.name, bin.buffer);
        pc.id = "f-" + f.name; pc.user = true;
        fromFiles.push(pc);
      } catch (e) { console.warn("Không đọc được", f.name, e); fromFiles.push(null); msg(f.name + ": " + e.message, true); }
    }
    const ok = fromFiles.filter(Boolean);
    if (!ok.length) return;
    const cur = PRAC.song[state.pieceIdx.song];
    SONGS.splice(at < 0 ? SONGS.length : at, 0, ...ok);
    const saved = lsGet("pracPiece", {}).song; // giữ bài đang chọn lần trước (kể cả bài trong thư mục)
    state.pieceIdx.song = saved != null && saved < SONGS.length ? saved : Math.max(0, SONGS.indexOf(cur));
    if (state.phase === "song") startPractice("song");
  })();
  refresh();
})();

// ---- Thanh trượt: kéo tới bất kỳ chỗ nào trong bài (Luyện ngón / Bài hát) ----
// Kéo xong thì tập tiếp từ nốt đó; bài có tua thì không ghi kỷ lục sao (tránh "nhảy" tới gần cuối để lấy 3 sao).
(function initSeek() {
  const css = document.createElement("style");
  css.textContent = `.seek { display: flex; align-items: center; gap: 10px; margin: 4px 6px 0; font-size: .85rem; color: var(--muted, inherit); }
  .seek input { flex: 1; accent-color: var(--accent); cursor: pointer; height: 22px; }
  .seek span { min-width: 92px; text-align: right; font-variant-numeric: tabular-nums; }`;
  document.head.appendChild(css);
  const box = document.createElement("div");
  box.className = "seek"; box.id = "seekBox";
  box.innerHTML = '<input type="range" id="seekBar" min="0" max="0" value="0" step="1" aria-label="Vị trí trong bài"><span id="seekLbl"></span>';
  $("staff").after(box);
  const bar = $("seekBar");
  let dragging = false;
  const bars = p => Math.max(...p.events.map(e => Math.max(...e.notes.map(n => n.bar)))) + 1;
  function upd() {
    const p = state.prac, show = !!p && state.phase in PRAC;
    box.style.display = show ? "" : "none";
    if (!show) return;
    const E = p.events, i = p.demo >= 0 ? p.demo : Math.min(p.idx, E.length - 1);
    bar.max = String(E.length - 1);
    if (!dragging) bar.value = String(p.done ? E.length - 1 : i);
    const ev = E[+bar.value];
    $("seekLbl").textContent = `Ô nhịp ${ev.notes[0].bar + 1}/${bars(p)}`;
  }
  const _render = renderPractice, _view = view, _finish = finishPractice;
  renderPractice = function (rebuild) { _render(rebuild); upd(); };
  view = function (name) { _view(name); upd(); };
  finishPractice = function () {
    const p = state.prac, before = JSON.stringify(lsGet("pracStars", {}));
    _finish();
    if (p && p.seeked) { // có tua: giữ nguyên kỷ lục cũ
      localStorage.setItem("pracStars", before);
      fillPieceSel(p.kind);
      const h = $("result").querySelector(".hint");
      if (h) h.textContent = "Đã tua bài nên không tính kỷ lục · " + h.textContent;
    }
  };
  function seek(k) {
    const p = state.prac;
    if (!p) return;
    if (p.demoT) stopDemo();
    clearTimeout(p.flashT);
    p.idx = k; p.done = false; p.flash = false; p.badKey = null; p.lastHit = null; p.seeked = true;
    if (!p.start) p.start = performance.now();
    p.events.forEach((e, j) => { if (j >= k) e.notes.forEach(n => { n.hit = false; }); });
    renderPractice();
  }
  bar.addEventListener("pointerdown", () => { dragging = true; });
  bar.addEventListener("input", () => seek(+bar.value));
  bar.addEventListener("change", () => { dragging = false; bar.blur(); upd(); }); // trả phím cho bàn phím máy tính
  document.addEventListener("pointerup", () => { if (dragging) { dragging = false; upd(); } });
  upd();
})();

// ---- Nút "🔁 Phát liên tục" (thay nút Chơi lại): bật lên là nghe mẫu hết bài này tự sang bài kế tiếp, cứ thế mãi ----
// Bấm lại nút, bấm ⏹ Dừng / Space, chọn bài khác hoặc tự bấm phím đàn thì tắt. Phím R vẫn là chơi lại từ đầu.
(function initLoopPlay() {
  const css = document.createElement("style");
  css.textContent = `#restartBtn.on { background: var(--accent); color: #fff; border-color: var(--accent); }`;
  document.head.appendChild(css);
  const btn = $("restartBtn");
  let loopOn = false, advancing = false, gapT = 0;
  function paint() {
    btn.classList.toggle("on", loopOn);
    btn.innerHTML = loopOn ? '🔁<span class="t"> Đang phát liên tục</span>' : '🔁<span class="t"> Phát liên tục</span>';
    btn.title = loopOn ? "Tắt phát liên tục" : "Nghe mẫu liên tục: hết bài tự sang bài kế tiếp";
  }
  function setLoop(on) {
    loopOn = on; clearTimeout(gapT); paint();
    if (on && state.prac && !state.prac.demoT) startDemo();
  }
  // Thời gian phát hết bài mẫu (ms), tính giống startDemo
  function demoMs(p) {
    const lanes = p.lanes.map(l => l.notes), other = p.piece[p.lanes[0].hand === "lh" ? "rh" : "lh"];
    if (p.kind === "song" && p.lanes.length === 1 && other && other.length) lanes.push(pieceNotes(other));
    let end = 0;
    lanes.forEach(ns => { const ts = noteTimes(ns); ns.forEach((n, k) => { end = Math.max(end, ts[k] + n.beats); }); });
    return end * 60 / (p.piece.bpm || 100) * 1000;
  }
  const _startDemo = startDemo, _stopDemo = stopDemo;
  startDemo = function () {
    _startDemo();
    const p = state.prac;
    if (!loopOn || !p || !p.demoT) return;
    // Hết bài: dừng mẫu, sang bài tiếp, nghỉ 1,2 giây rồi phát tiếp (timer nằm trong demoT nên bấm Dừng là hủy luôn)
    p.demoT.push(setTimeout(() => {
      advancing = true;
      try { stopDemo(); nextPiece(); } finally { advancing = false; }
      const q = state.prac;
      gapT = setTimeout(() => {
        if (!loopOn || q.demoT) return;
        if (state.prac === q && state.phase === q.kind && !q.start) startDemo();
        else setLoop(false); // trong lúc nghỉ đã đổi bài / đổi tab / tự bấm phím đàn
      }, 1200);
    }, demoMs(p) + 150));
  };
  stopDemo = function () {
    const p = state.prac, was = !!(p && p.demoT);
    _stopDemo();
    if (was && loopOn && !advancing) setLoop(false); // người dùng tự dừng / đổi bài / bấm phím đàn
  };
  btn.onclick = () => setLoop(!loopOn);
  paint();
})();

// ---- Bài hát: "📄 Xem cả bài" – hiện toàn bộ bản nhạc thành nhiều hàng như sheet in (thay cho dải nốt chạy ngang).
// Chế độ chỉ xem: bấm đàn tự do (chỉ phát tiếng, không chấm đúng / sai). "Nghe mẫu" vẫn chạy: nốt đang phát sáng lên,
// có vạch ở mép trái hàng đang phát và sheet tự cuộn theo.
(function initSheet() {
  // Chép các luật CSS của #staff sang #sheet (cùng màu nốt / dòng kẻ / chữ)
  const css = document.createElement("style");
  let rules = "";
  for (const ss of document.styleSheets) {
    let list; try { list = ss.cssRules; } catch (e) { continue; }
    for (const r of list) if (r.selectorText && r.selectorText.includes("#staff") && !r.cssText.includes("transition"))
      rules += r.cssText.replace(/#staff/g, "#sheet") + "\n";
  }
  css.textContent = rules + `
  #sheet { display: none; overflow-y: auto; overscroll-behavior: contain; padding: 0 4px; position: relative; }
  #sheet svg { width: 100%; height: auto; display: block; margin-bottom: 4px; }
  #sheet .rowhl { fill: transparent; }
  #sheet .rowhl.cur { fill: var(--accent); }
  #sheet .barno { font-size: 11px; fill: var(--muted); }`;
  document.head.appendChild(css);

  const lab = document.createElement("label");
  lab.className = "chk"; lab.id = "sheetOpt";
  lab.innerHTML = '<input type="checkbox" id="sheetMode"> 📄 Xem cả bài';
  $("practiceOpts").appendChild(lab);
  const sh = document.createElement("div");
  sh.id = "sheet";
  $("staff").after(sh);

  let on = !!lsGet("opt_sheetMode", false);
  $("sheetMode").checked = on;
  const active = () => on && state.phase === "song" && !!state.prac && state.prac.kind === "song";
  const NS = "http://www.w3.org/2000/svg";
  // Sheet nhỏ hơn dải nốt: khoảng 1 px màn hình cho 1 đơn vị SVG để mỗi hàng chứa được vài ô
  const sheetW = () => Math.round(Math.max(360, (sh.getBoundingClientRect().width || 600) - 8));
  const rect = (svg, attrs, before) => {
    const r = document.createElementNS(NS, "rect");
    Object.entries(attrs).forEach(([k, v]) => r.setAttribute(k, v));
    svg.insertBefore(r, before);
    return r;
  };

  // Vẽ sheet: mượn buildPracticeSvg để vẽ từng hàng (mỗi hàng chỉ gồm các nốt của hàng đó)
  // Vẽ xong mà 2 hàng (4 khuông nếu hai tay) cao quá khung thì vẽ lại với bề ngang ảo rộng hơn
  // (nhiều ô hơn mỗi hàng, nốt nhỏ lại) để luôn thấy trọn 2 hàng, kể cả dòng tên nốt của khuông dưới cùng
  function buildSheet() {
    const keep = sh.scrollTop, cap = Math.floor(innerHeight * 0.92), W = sheetW();
    let rowW = W, H = 0;
    for (let k = 0; k < 4; k++) {
      H = drawSheet(rowW);
      if (H <= cap) break;
      rowW = Math.ceil(rowW * H / cap) + 2;
    }
    state.prac.sheetW = W;
    sh.style.height = Math.round(Math.min(H, cap)) + "px";
    sh.scrollTop = keep;
  }
  function drawSheet(rowW) {
    const p = state.prac;
    sh.innerHTML = "";
    const bx = [-10, ...p.barXs], endX = p.endX, barEnd = i => i + 1 < bx.length ? bx[i + 1] : endX;
    const avail = rowW - p.L - 10, rows = [];
    let cur = [], w = 0;
    for (let i = 0; i < bx.length; i++) {
      const bw = barEnd(i) - bx[i];
      if (cur.length && w + bw > avail) { rows.push(cur); cur = []; w = 0; }
      cur.push(i); w += bw;
    }
    if (cur.length) rows.push(cur);
    const real = p, staffEl = $("staff");
    p.sheetRows = [];
    rows.forEach((bs, ri) => {
      const a = bs[0], b = bs[bs.length - 1], x0 = bx[a], x1 = barEnd(b), lastRow = ri === rows.length - 1, dx = p.L - 8 - x0;
      const svg = document.createElementNS(NS, "svg");
      sh.appendChild(svg);
      const inRow = n => n.x >= x0 && n.x < x1;
      const fake = { piece: p.piece, lanes: p.lanes.map(l => ({ ...l, notes: l.notes.filter(inRow) })),
        barXs: p.barXs.filter(x => x > x0 && x < x1), endX: lastRow ? endX : -9999, L: p.L,
        X1: dx + x1 + (lastRow ? 5 : 1), vb: `0 ${p.vbTop} ${rowW} ${p.vbH}` };
      const saved = fake.lanes.flatMap(l => l.notes.map(n => [n, n.g]));
      staffEl.id = "staffReal"; svg.id = "staff"; state.prac = fake;
      try { buildPracticeSvg(); }
      finally { state.prac = real; svg.removeAttribute("id"); staffEl.id = "staff"; }
      saved.forEach(([n, g]) => { n.sg = n.g; n.g = g; });
      if (fake.box) fake.box.remove();
      fake.movs.forEach(m => { m.style.transform = `translate(${dx}px, 0)`; });
      svg.querySelectorAll("clipPath").forEach((cp, k) => {
        const id = `shClip${ri}_${k}`, user = svg.querySelector(`[clip-path="url(#${cp.id})"]`);
        if (user) user.setAttribute("clip-path", `url(#${id})`);
        cp.id = id;
      });
      // Cắt bớt khoảng trống trên / dưới của hàng (giữ nguyên bề ngang)
      const bb = svg.getBBox(), y0 = Math.floor(bb.y) - 6, h = Math.ceil(bb.height) + 12;
      svg.setAttribute("viewBox", `0 ${y0} ${rowW} ${h}`);
      const first = svg.querySelector("defs").nextSibling;
      const hl = rect(svg, { x: 0, y: y0 + 18, width: 3, height: h - 30, rx: 1.5, class: "rowhl" }, first); // vạch đánh dấu hàng đang chơi
      const t = document.createElementNS(NS, "text");
      t.setAttribute("x", 3); t.setAttribute("y", y0 + 12); t.setAttribute("class", "barno"); t.textContent = a + 1;
      svg.appendChild(t);
      p.sheetRows.push({ svg, hl, x0, x1 });
    });
    p.sheetNames = $("pracNames").checked;
    // Khung cao vừa đúng 2 hàng (lấy cặp hàng liền nhau cao nhất)
    const hs = p.sheetRows.map(r => r.svg.getBoundingClientRect().height + 4);
    let H = hs[0] || 200;
    for (let i = 0; i + 1 < hs.length; i++) H = Math.max(H, hs[i] + hs[i + 1]);
    return H + 2;
  }
  const rowTop = r => Math.round(r.svg.getBoundingClientRect().top - sh.getBoundingClientRect().top + sh.scrollTop);
  // Lăn chuột trong khung: mỗi nấc chuyển đúng 1 hàng, không bao giờ cuộn cả trang (kể cả khi đã tới hàng đầu / cuối)
  // Đích cuộn tính theo vị trí (px), không theo số thứ tự hàng: hàng cuối không cuộn lên sát mép được thì dừng ở cuối khung
  let wAcc = 0, wLock = 0, wPos = 0, wT = 0, wLast = 0, wDir = 0;
  sh.addEventListener("wheel", e => {
    if (e.ctrlKey) return; // Ctrl + lăn = phóng to trang như thường
    e.preventDefault();
    const p = state.prac, rows = p && p.sheetRows;
    if (!rows || !rows.length) return;
    const d = e.deltaY * (e.deltaMode === 1 ? 40 : e.deltaMode === 2 ? 400 : 1), now = performance.now();
    if (!d) return;
    // Đổi chiều hoặc ngừng lăn một lúc: bỏ phần lăn dồn cũ (tránh cuộn ngược hướng)
    if (Math.sign(d) !== Math.sign(wAcc) || now - wLast > 250) wAcc = 0;
    wLast = now;
    if (now < wLock && Math.sign(d) === wDir) return; // vừa chuyển hàng cùng chiều: bỏ qua nấc này (đảo chiều thì chạy ngay)
    wAcc += d;
    if (Math.abs(wAcc) < 40) return;
    const dir = Math.sign(wAcc);
    wAcc = 0; wLock = now + 160; wDir = dir;
    const max = sh.scrollHeight - sh.clientHeight;
    const base = now - wT < 700 ? wPos : sh.scrollTop; // đang cuộn mượt thì tính từ đích đang tới
    const tops = rows.map(rowTop).map(t => Math.min(Math.max(0, t), max));
    const next = dir > 0 ? tops.find(t => t > base + 2) : [...tops].reverse().find(t => t < base - 2);
    if (next == null) return;
    wPos = next; wT = now;
    sh.scrollTo({ top: next, behavior: "smooth" });
  }, { passive: false });

  function paint() {
    const p = state.prac, demo = p.demo >= 0;
    // Không chấm điểm: nốt giữ màu mặc định, chỉ nốt đang phát mẫu sáng lên
    p.events.forEach(e => e.notes.forEach(n => { if (n.sg) n.sg.setAttribute("class", demo ? n.g.getAttribute("class") : "n"); }));
    const row = demo ? p.sheetRows.find(r => p.events[p.demo].x >= r.x0 && p.events[p.demo].x < r.x1) : null;
    p.sheetRows.forEach(r => r.hl.setAttribute("class", "rowhl" + (r === row ? " cur" : "")));
    if (row && row !== p.curRow) { // hàng mới: cuộn cho hàng nằm trong khung
      const top = rowTop(row), bot = top + row.svg.getBoundingClientRect().height;
      if (top < sh.scrollTop - 1 || bot > sh.scrollTop + sh.clientHeight + 1) sh.scrollTo({ top, behavior: "smooth" });
    }
    p.curRow = row;
    if (demo) return;
    drawKeyboard(null, { range: p.range });
    $("result").innerHTML = `<div class="small"><b>${escapeHTML(p.piece.name)}</b> · ${HAND_NAMES[p.hand]}</div>` +
      '<span class="hint">📄 Chế độ xem cả bài: bấm đàn tự do (không chấm điểm) · bấm ▶ Nghe mẫu để nghe · bỏ tích "Xem cả bài" để tập theo nốt</span>';
  }

  function refresh() {
    lab.style.display = state.phase === "song" ? "" : "none";
    const act = active();
    sh.style.display = act ? "block" : "none";
    if (act) { $("staff").style.display = "none"; if ($("seekBox")) $("seekBox").style.display = "none"; }
    else if (state.phase === "song") {
      const wasHidden = $("staff").style.display === "none", p = state.prac;
      $("staff").style.display = "";
      // Khuông thường vừa hiện lại: tính lại bề ngang (lúc bị ẩn bề ngang = 0 nên khuông bị phóng to)
      if (wasHidden && p && p.vbH) { const W = p.W; setPracWidth(p); if (p.W !== W) renderPractice(true); }
    }
  }

  const _render = renderPractice, _view = view, _press = practicePress;
  // Chế độ xem: bấm phím chỉ phát tiếng
  practicePress = function (m, fromMidi) {
    if (!active()) return _press(m, fromMidi);
    if (!fromMidi) play(m);
  };
  renderPractice = function (rebuild) {
    _render(rebuild);
    refresh();
    const p = state.prac;
    if (!active()) return;
    if (rebuild || !p.sheetRows || !p.sheetRows.length || !p.sheetRows[0].svg.isConnected || p.sheetW !== sheetW() ||
      p.sheetNames !== $("pracNames").checked) { buildSheet(); p.curRow = null; }
    paint();
  };
  view = function (name) { _view(name); refresh(); };

  $("sheetMode").addEventListener("change", () => {
    on = $("sheetMode").checked; lsSet("opt_sheetMode", on); $("sheetMode").blur();
    refresh(); // hiện lại khuông thường trước khi vẽ lại (để tính đúng bề ngang)
    if (state.prac && state.phase === "song") renderPractice(true);
  });
  let rt = 0;
  window.addEventListener("resize", () => { clearTimeout(rt); rt = setTimeout(() => { if (active()) renderPractice(); }, 250); });
  refresh();
  if (active()) renderPractice(true);
})();

// ---- "♭♯ Nhắc dấu hóa" (cho người mới): nốt bị dấu hóa ở đầu khuông (hoặc dấu hóa trước đó trong ô nhịp) ảnh hưởng
// thì ghi thêm ♭ / ♯ nhỏ màu nhấn ngay bên trái nốt. Áp dụng cho Luyện ngón, Bài hát và chế độ Xem cả bài.
(function initAccHint() {
  const css = document.createElement("style");
  css.textContent = `#staff .acchint, #sheet .acchint { font-size: 18px; font-weight: 700; fill: var(--accent); text-anchor: middle; }`;
  document.head.appendChild(css);
  const lab = document.createElement("label");
  lab.className = "chk"; lab.id = "accHintOpt";
  lab.title = "Ghi ♭ / ♯ nhỏ cạnh mọi nốt bị dấu hóa ở đầu khuông ảnh hưởng (dành cho người mới)";
  lab.innerHTML = '<input type="checkbox" id="accHint"> ♭♯ Nhắc dấu hóa';
  $("practiceOpts").insertBefore(lab, $("sheetOpt") || null);
  $("accHint").checked = !!lsGet("opt_accHint", false);
  const NS = "http://www.w3.org/2000/svg";
  const _build = buildPracticeSvg;
  buildPracticeSvg = function () {
    _build();
    if (!$("accHint").checked) return;
    const p = state.prac;
    p.lanes.forEach(ln => ln.notes.forEach(n => {
      if (n.rest || !n.g || n.sign != null || !n.acc) return; // nốt đã có dấu hóa viết sẵn thì thôi
      const t = document.createElementNS(NS, "text");
      t.setAttribute("x", n.x - S * 1.25);
      t.setAttribute("y", yOf(n.d, ln.clef) + 5);
      t.setAttribute("class", "acchint");
      t.textContent = n.acc > 0 ? "♯" : "♭";
      n.g.appendChild(t);
    }));
  };
  $("accHint").addEventListener("change", () => {
    lsSet("opt_accHint", $("accHint").checked); $("accHint").blur();
    if (state.prac && state.phase in PRAC) renderPractice(true);
  });
})();

// ---- "🖐 Gợi ý ngón (tự động)": bài chưa có số ngón thì tự suy ra bằng quy hoạch động (chọn cách đặt ngón ít phải
// dời tay nhất cho cả bài). Mô hình: mỗi ngón ứng với một vị trí trên phím (ngón 1 = 0, 2 = 2, 3 = 4, 4 = 5, 5 = 7 nửa cung
// tính từ ngón cái); chi phí = dời bàn tay + phạt dùng 1 ngón cho 2 nốt khác nhau liền nhau + ngón cái trên phím đen…;
// lật ngón cái / vắt ngón qua ngón cái được tính rẻ. Hợp âm: thử mọi bộ ngón vừa độ mở bàn tay. Tay trái tính như
// tay phải soi gương (đổi chiều cao độ).
(function initAutoFinger() {
  const OFF = [0, 0, 2, 4, 5, 7];                       // vị trí ngón 1..5 (nửa cung, tính từ ngón cái)
  const MAXS = { "1-2": 5, "1-3": 7, "1-4": 9, "1-5": 12, "2-3": 4, "2-4": 5, "2-5": 8, "3-4": 3, "3-5": 5, "4-5": 3 };
  const black = m => [1, 3, 6, 8, 10].includes(((m % 12) + 12) % 12);
  function combos(k) { // các bộ k ngón tăng dần
    const out = [], cur = [];
    (function rec(s) { if (cur.length === k) { out.push(cur.slice()); return; } for (let f = s; f <= 5; f++) { cur.push(f); rec(f + 1); cur.pop(); } })(1);
    return out;
  }
  // Các cách đặt ngón cho một bước (ps: cao độ đã "soi gương" nếu là tay trái, tăng dần; ms: midi gốc cùng thứ tự)
  function candidates(ps, ms) {
    const k = ps.length, list = [];
    if (k > 5) return [{ fs: ps.map((_, i) => Math.min(5, 1 + Math.round(i * 4 / (k - 1)))), own: 50 }];
    combos(k).forEach(fs => {
      let own = 0, ok = true;
      for (let i = 1; i < k; i++) {
        const span = ps[i] - ps[i - 1], lim = MAXS[fs[i - 1] + "-" + fs[i]];
        if (span > lim) { ok = false; break; }
        own += Math.abs(span - (OFF[fs[i]] - OFF[fs[i - 1]])) * 0.3; // lệch khỏi thế tay tự nhiên
      }
      if (k > 1) { const sp = ps[k - 1] - ps[0], lim = MAXS[fs[0] + "-" + fs[k - 1]]; if (sp > lim) ok = false; }
      if (!ok) return;
      if (k >= 3) own += (fs[0] - 1) * 0.6 + (5 - fs[k - 1]) * 0.3; // hợp âm: ưu tiên dùng ngón cái + ngón út (1-3-5)
      fs.forEach((f, i) => { if (f === 1 && black(ms[i])) own += k > 1 ? 0.4 : 2.5; if (f === 4) own += 0.3; if (f === 5 && black(ms[i])) own += 0.3; });
      list.push({ fs, own });
    });
    if (!list.length) list.push({ fs: ps.map((_, i) => k === 1 ? 3 : Math.min(5, 1 + Math.round(i * 4 / (k - 1)))), own: 30 });
    return list;
  }
  const posOf = (ps, fs) => ps.reduce((s, p, i) => s + p - OFF[fs[i]], 0) / ps.length;
  function trans(a, ca, b, cb, rest) {
    const single = a.ps.length === 1 && b.ps.length === 1;
    let c = 0;
    if (single) {
      const pa = a.ps[0], pb = b.ps[0], fa = ca.fs[0], fb = cb.fs[0], iv = pb - pa;
      if (iv === 0) return fa === fb ? 0 : 0.5;
      if (fa === fb) c += rest ? 2 : 8;                         // một ngón cho 2 nốt khác nhau liền nhau
      if (iv > 0 && fb === 1 && fa >= 2 && fa <= 4 && iv <= 5) return c + 1.5 + (fa === 4 ? 0.5 : 0); // lật ngón cái
      if (iv < 0 && fa === 1 && fb >= 2 && fb <= 4 && -iv <= 5) return c + 1.5 + (fb === 4 ? 0.5 : 0); // vắt ngón qua ngón cái
    } else {
      const ma = new Map(a.ps.map((p, i) => [ca.fs[i], p]));
      b.ps.forEach((p, i) => { const q = ma.get(cb.fs[i]); if (q != null && q !== p) c += rest ? 0.5 : 2; });
    }
    const sh = Math.abs(posOf(b.ps, cb.fs) - posOf(a.ps, ca.fs));
    return c + (sh > 0.01 ? (rest ? 0.4 : 1) + sh * (rest ? 0.25 : 0.8) : 0);
  }
  function fingerLane(notes, hand) {
    const ts = noteTimes(notes), groups = [];
    notes.forEach((n, i) => {
      if (n.rest) { if (groups.length) groups[groups.length - 1].restAfter = true; return; }
      let g = groups[groups.length - 1];
      if (!g || Math.abs(g.t - ts[i]) > 1e-6) { g = { t: ts[i], end: ts[i] + n.beats, notes: [] }; groups.push(g); }
      g.notes.push(n); g.end = Math.max(g.end, ts[i] + n.beats);
    });
    const sgn = hand === "lh" ? -1 : 1;
    const ev = groups.map(g => {
      const ns = [...new Map(g.notes.map(n => [n.midi, n])).values()].sort((x, y) => sgn * (x.midi - y.midi));
      return { g, ns, ps: ns.map(n => sgn * n.midi), ms: ns.map(n => n.midi) };
    });
    if (!ev.length) return;
    const C = ev.map(e => candidates(e.ps, e.ms));
    let cost = C[0].map(c => c.own), back = [];
    for (let i = 1; i < ev.length; i++) {
      const rest = ev[i - 1].g.restAfter || ev[i - 1].g.end < ev[i].g.t - 1e-6 || ev[i].g.t - ev[i - 1].g.t >= 2;
      const nc = [], bk = [];
      C[i].forEach((cb, j) => {
        let best = Infinity, bi = 0;
        C[i - 1].forEach((ca, k) => { const v = cost[k] + trans(ev[i - 1], ca, ev[i], cb, rest); if (v < best) { best = v; bi = k; } });
        nc.push(best + cb.own); bk.push(bi);
      });
      cost = nc; back.push(bk);
    }
    let j = cost.indexOf(Math.min(...cost));
    for (let i = ev.length - 1; i >= 0; i--) {
      const fs = C[i][j].fs, byMidi = new Map(ev[i].ms.map((m, k) => [m, fs[k]]));
      ev[i].g.notes.forEach(n => { n.fing = byMidi.get(n.midi); n.autoFing = true; });
      if (i > 0) j = back[i - 1][j];
    }
  }

  const lab = document.createElement("label");
  lab.className = "chk"; lab.id = "autoFingOpt";
  lab.title = "Bài chưa có số ngón: tự suy ra số ngón (tham khảo – có thể khác cách thầy cô dạy)";
  lab.innerHTML = '<input type="checkbox" id="autoFing"> 🖐 Gợi ý ngón (tự động)';
  $("practiceOpts").insertBefore(lab, $("accHintOpt") || $("sheetOpt") || null);
  $("autoFing").checked = !!lsGet("opt_autoFing", false);

  const _layout = layoutPractice;
  layoutPractice = function () {
    const p = state.prac;
    if (p && $("autoFing").checked && !p.lanes.some(l => l.notes.some(n => n.fing))) // chỉ bài chưa có số ngón
      p.lanes.forEach(l => fingerLane(l.notes, l.hand));
    _layout();
  };
  $("autoFing").addEventListener("change", () => {
    lsSet("opt_autoFing", $("autoFing").checked); $("autoFing").blur();
    if (state.prac && state.phase in PRAC) startPractice(state.phase);
  });
})();

// ---- Hợp âm: số ngón và tên các nốt cùng lúc xếp thành cột (thay vì chồng lên nhau) ----
// Số ngón: ghi trên 1 dòng (nốt thấp → nốt cao, ví dụ 5-3-2). Tên nốt: tên hợp âm, hoặc cột tên nốt (nốt cao ở trên).
(function initChordLabels() {
  const LH = 11, FH = 12;
  // Nhận tên hợp âm từ các nốt cùng lúc: thử từng nốt làm gốc, ưu tiên nốt trầm nhất; không nhận ra thì trả về null
  const TPL = [["", [0, 4, 7]], ["m", [0, 3, 7]], ["dim", [0, 3, 6]], ["aug", [0, 4, 8]], ["sus4", [0, 5, 7]], ["sus2", [0, 2, 7]],
    ["7", [0, 4, 7, 10]], ["maj7", [0, 4, 7, 11]], ["m7", [0, 3, 7, 10]], ["m7♭5", [0, 3, 6, 10]], ["dim7", [0, 3, 6, 9]],
    ["6", [0, 4, 7, 9]], ["m6", [0, 3, 7, 9]], ["add9", [0, 2, 4, 7]], ["madd9", [0, 2, 3, 7]], ["7", [0, 4, 10]], ["maj7", [0, 4, 11]], ["m7", [0, 3, 10]]];
  const ACC = { "-2": "𝄫", "-1": "♭", "0": "", "1": "♯", "2": "𝄪" };
  const letter = n => LETTERS[((n.d % 7) + 7) % 7] + ACC[n.acc || 0];
  const pc = m => ((m % 12) + 12) % 12;
  function chordName(ns) {
    const pcs = [...new Set(ns.map(n => pc(n.midi)))];
    if (pcs.length < 3) return null;
    const bass = ns.reduce((a, b) => (b.midi < a.midi ? b : a));
    const roots = [bass, ...ns.filter(n => pc(n.midi) !== pc(bass.midi))];
    for (const r of roots) {
      const iv = pcs.map(x => (x - pc(r.midi) + 12) % 12).sort((a, b) => a - b).join(",");
      const t = TPL.find(([, v]) => v.join(",") === iv);
      if (t) return letter(r) + t[0] + (r === bass || pc(r.midi) === pc(bass.midi) ? "" : "/" + letter(bass));
    }
    return null;
  }
  // Số dòng tên cần cho một nhóm nốt cùng lúc: tên hợp âm = 1 dòng; còn lại mỗi tên nốt (bỏ trùng quãng tám) 1 dòng
  const nameLines = ns => chordName(ns) ? 1 : new Set(ns.map(n => n.d % 7 + ":" + (n.acc || 0))).size;
  const groups = ln => { const g = new Map(); ln.notes.forEach(n => { if (!n.rest) { if (!g.has(n.t)) g.set(n.t, []); g.get(n.t).push(n); } }); return [...g.values()]; };
  const chordSize = ln => { const c = new Map(); ln.notes.forEach(n => { if (!n.rest) c.set(n.t, (c.get(n.t) || 0) + 1); }); return Math.max(1, ...c.values()); };
  const below = (p, li) => p.lanes.length === 2 && li === 1;
  const _layout = layoutPractice;
  layoutPractice = function () {
    _layout();
    const p = state.prac;
    if (!p) return;
    const names = $("pracNames").checked;
    p.lanes.forEach((ln, li) => {
      const k = chordSize(ln) - 1;
      if (!k) return;
      if (names) ln.bottom += (Math.max(1, ...groups(ln).map(nameLines)) - 1) * LH;
    });
    p.lanes.forEach((ln, li) => { if (li) ln.off = p.lanes[li - 1].off + p.lanes[li - 1].bottom + 4 - ln.top; });
    const last = p.lanes[p.lanes.length - 1];
    p.vbTop = p.lanes[0].top; p.vbH = last.off + last.bottom - p.vbTop;
    setPracWidth(p);
  };
  const _build = buildPracticeSvg;
  buildPracticeSvg = function () {
    _build();
    const p = state.prac;
    p.lanes.forEach((ln, li) => {
      const byT = new Map();
      ln.notes.forEach(n => { if (!n.rest && n.g) { if (!byT.has(n.t)) byT.set(n.t, []); byT.get(n.t).push(n); } });
      byT.forEach(ns => {
        if (ns.length < 2) return;
        const down = below(p, li), hi = [...ns].sort((a, b) => b.midi - a.midi);
        const fs = ns.filter(n => n.fing && n.g.querySelector(".fing"));
        if (fs.length > 1) { // số ngón cả hợp âm ghi trên 1 dòng: nốt thấp → nốt cao, ví dụ 5-3-2
          const ord = [...fs].sort((a, b) => a.midi - b.midi);
          const base = down ? Math.max(...fs.map(n => n.fy)) : Math.min(...fs.map(n => n.fy));
          ord.forEach((n, i) => {
            const t = n.g.querySelector(".fing");
            if (i) { t.style.display = "none"; return; }
            t.textContent = ord.map(x => x.fing).join("-"); t.setAttribute("y", base);
          });
        }
        const cn = chordName(ns), seen = new Set();
        let row = 0;
        hi.forEach(n => {
          const t = n.g.querySelector(".lbl");
          if (!t) return;
          const key = n.d % 7 + ":" + (n.acc || 0);
          if (cn) { // cả hợp âm 1 tên, ghi ở nốt cao nhất
            if (n === hi[0]) { t.textContent = cn; t.setAttribute("y", ln.ly); t.style.fontWeight = "800"; } else t.style.display = "none";
          } else if (seen.has(key)) t.style.display = "none"; // cùng tên khác quãng tám: ghi 1 lần
          else { seen.add(key); t.setAttribute("y", ln.ly + row++ * LH); t.style.fontSize = "11px"; }
        });
      });
    });
  };
  // Bật / tắt tên nốt: bố trí lại (để chừa / bỏ chỗ cho cột tên) rồi vẽ lại
  $("pracNames").addEventListener("change", () => {
    if (state.prac && state.phase in PRAC) { layoutPractice(); renderPractice(true); }
  });
})();

// ---- "🎤 Lời bài hát": bài có lời (MusicXML có <lyric>) thì ghi lời dưới khuông tay phải, chữ đang tới lượt sáng lên ----
// Lời của bài trong thư mục my-songs/ soạn ở my-songs/nguon/<tên bài>.loi.txt (xem txt2xml.py).
(function initLyrics() {
  const css = document.createElement("style");
  css.textContent = ["#staff", "#sheet"].map(s => `${s} .lyr { font-size: 14px; text-anchor: middle; fill: var(--ink); font-weight: 500; }
  ${s} .n.hl .lyr { fill: var(--accent); font-weight: 800; } ${s} .n.good .lyr { fill: var(--good); } ${s} .n.bad .lyr { fill: var(--bad); }`).join(" ");
  document.head.appendChild(css);
  const lab = document.createElement("label");
  lab.className = "chk"; lab.id = "lyricsOpt";
  lab.title = "Ghi lời bài hát dưới các nốt tay phải (chỉ bài có lời)";
  lab.innerHTML = '<input type="checkbox" id="lyricsOn"> 🎤 Lời bài hát';
  $("practiceOpts").insertBefore(lab, $("sheetOpt") || null);
  $("lyricsOn").checked = !!lsGet("opt_lyrics", true);
  const lyrLane = p => p.lanes.find(l => l.notes.some(n => n.lyric));
  const LYH = 18; // chỗ dành cho 1 dòng lời
  const _layout = layoutPractice;
  layoutPractice = function () {
    _layout();
    const p = state.prac;
    if (!p) return;
    const ln = lyrLane(p);
    lab.style.display = ln ? "" : "none";
    if (!ln || !$("lyricsOn").checked) return;
    ln.lyY = ln.bottom + 6;    // dưới dòng tên nốt (kể cả khi tắt tên nốt, để chữ không chạm nốt thấp)
    ln.bottom += LYH;
    p.lanes.forEach((l, li) => { if (li) l.off = p.lanes[li - 1].off + p.lanes[li - 1].bottom + 4 - l.top; });
    const last = p.lanes[p.lanes.length - 1];
    p.vbTop = p.lanes[0].top; p.vbH = last.off + last.bottom - p.vbTop;
    setPracWidth(p);
  };
  const _build = buildPracticeSvg;
  buildPracticeSvg = function () {
    _build();
    const p = state.prac, ln = lyrLane(p);
    if (!ln || ln.lyY == null || !$("lyricsOn").checked) return;
    const NS = "http://www.w3.org/2000/svg";
    ln.notes.forEach(n => {
      if (!n.lyric || !n.g) return;
      const t = document.createElementNS(NS, "text");
      t.setAttribute("x", n.x); t.setAttribute("y", ln.lyY); t.setAttribute("class", "lyr");
      t.textContent = n.lyric;
      n.g.appendChild(t);
    });
  };
  $("lyricsOn").addEventListener("change", () => {
    lsSet("opt_lyrics", $("lyricsOn").checked); $("lyricsOn").blur();
    if (state.prac && state.phase in PRAC) { layoutPractice(); renderPractice(true); }
  });
})();

// ---- "Xem cả bài": mỗi hàng có nút ▶ (cạnh số ô nhịp) – nghe mẫu bắt đầu từ hàng đó tới hết bài ----
(function initRowPlay() {
  const css = document.createElement("style");
  css.textContent = `#sheet .rowplay { cursor: pointer; }
  #sheet .rowplay circle { fill: var(--card); stroke: var(--accent); stroke-width: 1.5; }
  #sheet .rowplay path { fill: var(--accent); }
  #sheet .rowplay:hover circle, #sheet .rowplay.on circle { fill: var(--accent); }
  #sheet .rowplay:hover path, #sheet .rowplay.on path { fill: #fff; }
  #sheet .rowplay .ic-pause, #sheet .rowplay.on .ic-play { display: none; }
  #sheet .rowplay.on .ic-pause { display: inline; }`;
  document.head.appendChild(css);
  const NS = "http://www.w3.org/2000/svg";
  // Như startDemo nhưng bắt đầu từ thời điểm t0 (phách): chỉ phát các nốt bắt đầu từ t0 trở đi
  function playFrom(t0, row) {
    const p = state.prac;
    if (!p) return;
    stopDemo();
    const EPS = 1e-6, spb = 60 / (p.piece.bpm || 100), ms = t => (t - t0) * spb * 1000;
    const timers = [], audio = p.lanes.map(l => l.notes);
    const other = p.piece[p.lanes[0].hand === "lh" ? "rh" : "lh"];
    if (p.kind === "song" && p.lanes.length === 1 && other && other.length) audio.push(pieceNotes(other));
    let end = t0;
    audio.forEach(ns => {
      const ts = noteTimes(ns);
      ns.forEach((n, k) => {
        end = Math.max(end, ts[k] + n.beats);
        if (n.rest || ts[k] < t0 - EPS) return;
        const m = n.midi;
        timers.push(setTimeout(() => play(m), ms(ts[k])));
      });
    });
    p.events.forEach((e, k) => { if (e.t >= t0 - EPS) timers.push(setTimeout(() => { p.demo = k; renderPractice(); }, ms(e.t))); });
    timers.push(setTimeout(stopDemo, ms(end) + 200));
    p.demoT = timers; p.demo = Math.max(0, p.events.findIndex(e => e.t >= t0 - EPS));
    p.rowPlay = row;
    renderPractice();
    $("soundBtn").innerHTML = "⏹ Dừng";
  }
  function addButtons(p) {
    p.sheetRows.forEach(r => {
      let b = r.svg.querySelector(".rowplay");
      if (!b) {
        const ev = p.events.find(e => e.x >= r.x0 && e.x < r.x1);
        if (!ev) return;
        const no = r.svg.querySelector(".barno"), vb = r.svg.viewBox.baseVal;
        const cx = 3 + (no ? no.getComputedTextLength() : 8) + 15, cy = vb.y + 11;
        b = document.createElementNS(NS, "g");
        b.setAttribute("class", "rowplay");
        b.innerHTML = `<title>Nghe mẫu từ hàng này</title><circle cx="${cx}" cy="${cy}" r="11"/>` +
          `<path class="ic-play" d="M${cx - 4} ${cy - 6} L${cx + 6} ${cy} L${cx - 4} ${cy + 6} Z"/>` +
          `<path class="ic-pause" d="M${cx - 5} ${cy - 6} h3.6 v12 h-3.6 Z M${cx + 1.4} ${cy - 6} h3.6 v12 h-3.6 Z"/>`;
        b.addEventListener("click", ev2 => {
          ev2.stopPropagation();
          // nút đang hiện ⏸ (hàng đang phát) → dừng; nút khác → nghe từ hàng đó
          if (b.classList.contains("on")) stopDemo();
          else playFrom(ev.t, r.x0);
        });
        r.svg.appendChild(b);
      }
      // ⏸ hiện ở hàng đang phát (đi theo tiến trình nghe mẫu, chuyển hàng khi nhạc sang hàng mới)
      const cur = p.demoT && p.events[p.demo];
      const playing = !!cur && cur.x >= r.x0 && cur.x < r.x1;
      b.classList.toggle("on", playing);
      b.querySelector("title").textContent = playing ? "Dừng nghe" : "Nghe mẫu từ hàng này";
    });
  }
  const _render = renderPractice;
  renderPractice = function (rebuild) {
    _render(rebuild);
    const p = state.prac;
    if (p && !p.demoT) p.rowPlay = null;
    if (p && p.sheetRows && p.sheetRows.length && $("sheet").style.display !== "none") addButtons(p);
  };
})();
