"""Ghép mã nguồn + font + mẫu âm thanh piano thành MỘT file HTML chạy độc lập.

Dùng:  python build.py
Kết quả:
  PianoNoteRecognition.html  – file duy nhất để gửi cho người khác / đưa lên GitHub Pages
  index.html                 – bản giống hệt, dùng làm trang chính của GitHub Pages
  PianoLocal.html            – bản dùng riêng trên máy (không đưa lên GitHub): có thêm "Bài của tôi",
                               nhập bài từ file MusicXML / MIDI; file trong thư mục my-songs/ được nhúng sẵn
"""
import base64
import json
import re
from pathlib import Path

ROOT = Path(__file__).resolve().parent
SRC = ROOT / "src" / "PianoNoteRecognition.src.html"
FONT = ROOT / "assets" / "NotoMusic-music.woff2"
PIANO_DIR = ROOT / "assets" / "piano"
OUT = ROOT / "PianoNoteRecognition.html"
INDEX = ROOT / "index.html"
LOCAL = ROOT / "PianoLocal.html"
LOCAL_JS = ROOT / "src" / "local.js"
MY_SONGS = ROOT / "my-songs"
SCORE_EXT = {".mid", ".midi", ".mxl", ".musicxml", ".xml"}

# Giao diện sáng/tối dùng chung cho mọi app ThanhNhon (chọn ở trang chủ thanhnhon2002.github.io)
# – CHỈ gắn vào bản web (index.html). Bản gửi riêng vẫn tự theo máy như cũ.
WEB_HEAD = """
<script>
/* Giao diện dùng chung cho mọi app ThanhNhon: chọn ở trang chủ, lưu ở localStorage "tn-theme" (auto | light | dark) */
(function () {
  var mq = matchMedia('(prefers-color-scheme: dark)');
  function apply() {
    var t = 'auto';
    try { t = localStorage.getItem('tn-theme') || 'auto'; } catch (e) {}
    var dark = t === 'dark' || (t === 'auto' && mq.matches);
    var root = document.documentElement;
    root.setAttribute('data-theme', dark ? 'dark' : 'light');
    root.setAttribute('data-theme-pref', t);
    document.dispatchEvent(new Event('tn-theme'));
  }
  apply();
  addEventListener('storage', function (e) { if (e.key === 'tn-theme') apply(); });
  if (mq.addEventListener) mq.addEventListener('change', apply);
  window.tnSetTheme = function (t) { try { localStorage.setItem('tn-theme', t); } catch (e) {} apply(); };
})();
</script>
<style>
  :root[data-theme="light"] {
    --bg: #f6f3ee; --card: #ffffff; --ink: #1f1d1a; --muted: #6b665e;
    --line: #2a2723; --accent: #2f6fde; --good: #1f9d55; --bad: #d64545;
    --border: #e4dfd6; --key-hl: #ffd34d; --dim: #9a948a; color-scheme: light;
  }
  :root[data-theme="dark"] {
    --bg: #17161a; --card: #222127; --ink: #f1eee8; --muted: #a39e95;
    --line: #e9e5dd; --accent: #6b9bff; --good: #3ccf7f; --bad: #ff6b6b;
    --border: #34323a; --key-hl: #e0b020; --dim: #77726b; color-scheme: dark;
  }
</style>
"""

# Thống kê lượt truy cập (GoatCounter) – CHỈ gắn vào bản web (index.html),
# không gắn vào file PianoNoteRecognition.html dùng để gửi riêng.
GOATCOUNTER = "nhonpiano"
WEB_ONLY = """
<!-- Nút về trang chủ ThanhNhon Apps – chỉ có ở bản web -->
<a class="tn-home" href="https://thanhnhon2002.github.io/" title="Về trang chủ ThanhNhon Apps" aria-label="Về trang chủ ThanhNhon Apps"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 11l9-8 9 8"/><path d="M5 10v10h5v-6h4v6h5V10"/></svg></a>
<style>
  .tn-home { position: absolute; top: max(12px, env(safe-area-inset-top)); left: max(12px, env(safe-area-inset-left)); z-index: 60;
    width: 40px; height: 40px; display: grid; place-items: center; border-radius: 12px; text-decoration: none;
    border: 1px solid var(--border); background: var(--card); color: var(--ink); box-shadow: 0 2px 8px rgba(0,0,0,.08); }
  .tn-home:hover { color: var(--accent, var(--ink)); }
  .tn-home svg { width: 20px; height: 20px; fill: none; stroke: currentColor; stroke-width: 2; stroke-linecap: round; stroke-linejoin: round; }
</style>
<!-- Thống kê lượt truy cập: GoatCounter (không dùng cookie) – chỉ có ở bản web -->
<script data-goatcounter="https://__GC__.goatcounter.com/count" async src="https://gc.zgo.at/count.js"></script>
<script>
// Hiện số người đã truy cập ngay trên tiêu đề; lỗi hoặc bị chặn thì giữ ẩn
// Số lượt của trang /piano từ đầu (TOTAL.json chỉ tính một khoảng ngắn gần đây)
fetch("https://__GC__.goatcounter.com/counter/%2Fpiano.json")
  .then(r => r.ok ? r.json() : null)
  .then(d => {
    if (!d || d.count == null) return;
    const n = String(d.count).replace(/[^0-9]/g, "");
    if (!n || n === "0") return;
    const el = document.getElementById("visitors");
    el.innerHTML = '<span class="sep"> – </span>' + Number(n).toLocaleString("vi-VN") + " người đã truy cập";
    el.hidden = false;
  })
  .catch(() => {});

// ---- Mức độ sử dụng (sự kiện GoatCounter, không cookie, không thông tin cá nhân) ----
// dung-N-phut : đã luyện thật sự N phút trong một lần mở (tab đang hiện + có thao tác trong 60 giây gần nhất)
// mo-lan-X    : đây là lần mở app thứ mấy trên máy này (cách nhau >= 30 phút mới tính lần mới)
// so-ngay-X   : đã dùng app bao nhiêu ngày khác nhau
// tra-loi-N   : số câu đã trả lời trong một lần mở
// tab-...     : chế độ được dùng (mỗi lần mở chỉ gửi 1 lần cho mỗi tab)
// xong-...    : đã chơi xong một bài Luyện ngón / Bài hát
(function () {
  const sent = new Set();
  function ev(name) {
    if (sent.has(name)) return;
    sent.add(name);
    let tries = 0;
    (function send() {
      const gc = window.goatcounter;
      if (gc && gc.count) gc.count({ path: name, title: name, event: true });
      else if (tries++ < 20) setTimeout(send, 1500);
    })();
  }
  const ls = {
    get(k, d) { try { const v = localStorage.getItem("hp_" + k); return v == null ? d : JSON.parse(v); } catch (e) { return d; } },
    set(k, v) { try { localStorage.setItem("hp_" + k, JSON.stringify(v)); } catch (e) {} },
  };
  const bucket = (n, edges) => { for (const [max, name] of edges) if (n <= max) return name; return edges[edges.length - 1][1]; };

  // Lần mở thứ mấy / số ngày dùng
  const now = Date.now(), today = new Date().toISOString().slice(0, 10);
  if (now - ls.get("lastSeen", 0) > 30 * 60 * 1000) {
    const opens = ls.get("opens", 0) + 1;
    ls.set("opens", opens);
    ev("mo-lan-" + bucket(opens, [[1, "1"], [2, "2"], [5, "3-5"], [10, "6-10"], [20, "11-20"], [Infinity, "tren-20"]]));
  }
  if (ls.get("lastDay", "") !== today) {
    const days = ls.get("days", 0) + 1;
    ls.set("days", days); ls.set("lastDay", today);
    ev("so-ngay-" + bucket(days, [[1, "1"], [2, "2"], [5, "3-5"], [10, "6-10"], [30, "11-30"], [Infinity, "tren-30"]]));
  }
  ls.set("lastSeen", now);

  // Thời gian luyện thật sự
  let lastAct = 0, active = 0, answers = 0;
  const touch = () => { lastAct = Date.now(); ls.set("lastSeen", lastAct); };
  ["pointerdown", "keydown"].forEach(t => document.addEventListener(t, touch, { passive: true }));
  setInterval(() => {
    if (document.visibilityState !== "visible" || Date.now() - lastAct > 60000) return;
    active += 15;
    for (const m of [1, 5, 15, 30, 60]) if (active >= m * 60) ev("dung-" + m + "-phut");
  }, 15000);

  const TABS = { note: "tab-hoc-not", chord: "tab-hop-am", ear: "tab-luyen-nghe", sym: "tab-ky-hieu",
    finger: "tab-luyen-ngon", song: "tab-bai-hat" };
  window.__appTrack = function (type, data) {
    if (type === "answer") {
      touch();
      answers++;
      for (const m of [10, 50, 100, 200]) if (answers >= m) ev("tra-loi-" + m);
    } else if (type === "tab" && TABS[data]) ev(TABS[data]);
    else if (type === "done") { touch(); ev("xong-" + data); } // hoàn thành một bài (vd: xong-song-twinkle)
  };
  ev(TABS.note); // app luôn mở ở tab Học nốt (trước khi đoạn này chạy)
})();
</script>
""".replace("__GC__", GOATCOUNTER)

NOTE_SEMI = {"C": 0, "D": 2, "E": 4, "F": 5, "G": 7, "A": 9, "B": 11}


def midi_of(stem):
    """'A1' -> 33, 'Ds4' -> 63, 'Fs2' -> 42"""
    m = re.fullmatch(r"([A-G])(s?)(-?\d)", stem)
    if not m:
        raise ValueError(f"Tên mẫu không hợp lệ: {stem}")
    letter, sharp, octave = m.groups()
    return 12 * (int(octave) + 1) + NOTE_SEMI[letter] + (1 if sharp else 0)


def b64(path):
    return base64.b64encode(path.read_bytes()).decode("ascii")


def main():
    html = SRC.read_text(encoding="utf-8")

    html = html.replace("__NOTO_MUSIC_WOFF2__", b64(FONT))

    samples = {midi_of(p.stem): b64(p) for p in sorted(PIANO_DIR.glob("*.mp3"))}
    samples = dict(sorted(samples.items()))
    body = ",\n".join(f"  {m}: {json.dumps(data)}" for m, data in samples.items())
    marker = "{/*__PIANO_SAMPLES__*/}"
    if marker not in html:
        raise SystemExit("Không tìm thấy chỗ nhúng mẫu âm thanh trong file nguồn")
    html = html.replace(marker, "{\n" + body + "\n}")

    if "__NOTO_MUSIC_WOFF2__" in html:
        raise SystemExit("Chưa nhúng được font")

    if html.count("/*__LOCAL_CODE__*/") != 1:
        raise SystemExit("Không tìm thấy chỗ gắn mã bản local")
    # Bản local: gắn thêm src/local.js + nhúng các file bài trong my-songs/
    files = sorted(f for f in MY_SONGS.glob("*") if f.suffix.lower() in SCORE_EXT) if MY_SONGS.is_dir() else []
    my = json.dumps([{"name": f.name, "data": b64(f)} for f in files], ensure_ascii=False)
    practice_js = LOCAL_JS.read_text(encoding="utf-8")
    local_js = practice_js.replace("/*__MY_FILES__*/null", my)
    LOCAL.write_text(html.replace("/*__LOCAL_CODE__*/", local_js), encoding="utf-8", newline="\n")
    print(f"{LOCAL.name}: {len(files)} bài trong my-songs/")
    web = html.replace("/*__LOCAL_CODE__*/", practice_js.replace("/*__MY_FILES__*/", ""))
    html = html.replace("/*__LOCAL_CODE__*/", "")
    OUT.write_text(html, encoding="utf-8", newline="\n")
    # Bản web: app nằm ngay ở link gốc của GitHub Pages (link ngắn, không chuyển hướng)
    if html.count("</body>") != 1 or html.count("</head>") != 1:
        raise SystemExit("Không tìm thấy </head> / </body> để gắn phần chỉ có ở bản web")
    web = web.replace("</head>", WEB_HEAD + "</head>").replace("</body>", WEB_ONLY + "</body>")
    INDEX.write_text(web, encoding="utf-8", newline="\n")
    print(f"{OUT.name}: {OUT.stat().st_size / 1024:.0f} KB, {len(samples)} mẫu piano "
          f"(midi {min(samples)}–{max(samples)})")


if __name__ == "__main__":
    main()
