/* ---------- 상장 ----------
   결과 화면(크롬북)과 QR로 여는 휴대폰 화면(cert.html)이 같은 그림을 그려요.
   서버가 없어서 상장 내용은 QR 주소(#...) 안에 담아요. 이름·녹음은 담지 않아요. */
const CERT_W = 1080, CERT_H = 1500;

/* 상장 내용 → 주소 조각 */
function certEncode(c){
  const p = c.items.map(x => `${x.i}.${x.score}.${x.stars}`).join("_");
  return `v=1&t=${c.topic}&l=${c.level}&p=${p}&d=${c.date}&n=${c.no}&c=${c.complete ? 1 : 0}`;
}
/* 주소 조각 → 상장 내용 (잘못된 주소면 null) */
function certDecode(hash){
  try {
    const q = new URLSearchParams(String(hash).replace(/^#/, ""));
    const topic = q.get("t"), level = q.get("l");
    if (!TOPICS[topic] || !LEVELS[level]) return null;
    const all = sentencesOf(topic, level);
    const items = (q.get("p") || "").split("_").filter(Boolean).map(s => {
      const [i, score, stars] = s.split(".").map(Number);
      return all[i] ? {i, score: Math.max(-1, Math.min(100, score | 0)), stars: Math.max(0, Math.min(3, stars | 0))} : null;
    }).filter(Boolean).slice(0, 5);
    if (!items.length) return null;
    const d = /^\d{8}$/.test(q.get("d")) ? q.get("d") : "";
    return {topic, level, items, date: d, no: Math.max(0, +q.get("n") | 0), complete: q.get("c") === "1"};
  } catch (e) { return null; }
}
function certAverage(c){
  const done = c.items.filter(x => x.score >= 0);
  return done.length ? Math.round(done.reduce((a, x) => a + x.score, 0) / c.items.length) : 0;
}

/* 그림 재료 불러오기 (한 번만) */
const certImgCache = {};
function certImg(src){
  if (!certImgCache[src]) certImgCache[src] = new Promise(res => {
    const im = new Image(); im.onload = () => res(im); im.onerror = () => res(null); im.src = src;
  });
  return certImgCache[src];
}
/* 구글 웹폰트는 글자 묶음별로 나눠 받아서, 상장에 쓰는 글자를 미리 다 불러 둬요 */
async function certReady(c, name = ""){
  const T = TOPICS[c.topic], L = LEVELS[c.level];
  const ko = `상장도전호이름평균정확도년월일0123456789-() 위사람은부산교육한마당「션이와함께!부산을말하다」에서${T.label}${L.label}영어말하기미션개를모두멋지게완수하였기에이상장을드립니다씩씩하게도전하였기에완료!${name}`;
  try {
    await Promise.all([
      document.fonts.load('400 80px "Do Hyeon"', ko),
      document.fonts.load('400 30px "Gowun Dodum"', ko),
      document.fonts.load('800 30px "Nunito"', "Aa0%"), document.fonts.load('900 30px "Nunito"', "Aa0%")
    ]);
  } catch (e) {}
  return {seon: await certImg(IMG.please)};
}

const CF = {
  title: '400 132px "Do Hyeon", sans-serif',
  disp: s => `400 ${s}px "Do Hyeon", sans-serif`,
  ko: s => `400 ${s}px "Gowun Dodum", "Apple SD Gothic Neo", "Malgun Gothic", sans-serif`,
  en: (s, w = 800) => `${w} ${s}px "Nunito", "Segoe UI", sans-serif`
};

function wrapLines(ctx, text, maxW){
  const words = String(text).split(/(\s+)/), lines = []; let line = "";
  for (const w of words){
    const t = line + w;
    if (ctx.measureText(t).width > maxW && line.trim()){ lines.push(line.trim()); line = w.trimStart(); }
    else line = t;
  }
  if (line.trim()) lines.push(line.trim());
  return lines;
}
/* 두 줄로 나눌 때 두 줄 길이가 비슷하도록 */
function balance2(ctx, text, maxW){
  const w = String(text).split(" ");
  let best = null;
  for (let k = 1; k < w.length; k++){
    const a = w.slice(0, k).join(" "), b = w.slice(k).join(" ");
    const m = Math.max(ctx.measureText(a).width, ctx.measureText(b).width);
    if (m <= maxW && (!best || m < best.m)) best = {m, lines: [a, b]};
  }
  return best ? best.lines : null;
}
/* 한글 문장: 띄어쓰기(일반 공백)에서만 줄을 바꿔요. NBSP로 묶은 말은 안 끊겨요 */
function wrapWords(ctx, text, maxW){
  const out = []; let line = "";
  for (const w of String(text).split(" ")){
    const t = line ? line + " " + w : w;
    if (ctx.measureText(t).width > maxW && line){ out.push(line); line = w; } else line = t;
  }
  if (line) out.push(line);
  return out;
}
/* 한글 문장은 글자 단위로도 줄바꿈 */
function wrapKo(ctx, text, maxW){
  const out = []; let line = "";
  for (const ch of String(text)){
    if (ctx.measureText(line + ch).width > maxW && line){ out.push(line); line = ch === " " ? "" : ch; }
    else line += ch;
  }
  if (line) out.push(line);
  return out;
}
function roundRect(ctx, x, y, w, h, r){
  ctx.beginPath(); ctx.moveTo(x + r, y); ctx.arcTo(x + w, y, x + w, y + h, r); ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r); ctx.arcTo(x, y, x + w, y, r); ctx.closePath();
}
function starPath(ctx, cx, cy, r){
  ctx.beginPath();
  for (let i = 0; i < 10; i++){
    const a = -Math.PI / 2 + i * Math.PI / 5, rr = i % 2 ? r * .45 : r;
    ctx.lineTo(cx + Math.cos(a) * rr, cy + Math.sin(a) * rr);
  }
  ctx.closePath();
}
function drawStars(ctx, x, y, n, r, gap){
  for (let i = 0; i < 3; i++){
    starPath(ctx, x + i * gap, y, r);
    ctx.fillStyle = i < n ? "#f4b400" : "#e4e0d2"; ctx.fill();
  }
}
const fmtDate = d => d ? `${d.slice(0, 4)}년 ${+d.slice(4, 6)}월 ${+d.slice(6, 8)}일` : "";

/* 상장 그리기. opt.stamp=false면 도장 찍기 전 모습 */
async function drawCert(canvas, c, opt = {}){
  const {name = "", stamp = true, scale = 1} = opt;
  const R = await certReady(c, name);
  canvas.width = CERT_W * scale; canvas.height = CERT_H * scale;
  const ctx = canvas.getContext("2d");
  ctx.setTransform(scale, 0, 0, scale, 0, 0);
  const T = TOPICS[c.topic], L = LEVELS[c.level], all = sentencesOf(c.topic, c.level);
  const navy = "#1d2759", gold = "#b8913f", tc = T.color, ink = "#1b2040", ink2 = "#565d82";
  const W = CERT_W, H = CERT_H;

  /* 종이 */
  const bg = ctx.createLinearGradient(0, 0, 0, H);
  bg.addColorStop(0, "#fffdf6"); bg.addColorStop(1, "#fbf3df");
  ctx.fillStyle = bg; ctx.fillRect(0, 0, W, H);
  /* 은은한 물결 무늬 (부산 바다) */
  ctx.save(); ctx.globalAlpha = .06; ctx.strokeStyle = navy; ctx.lineWidth = 3;
  for (let y = 360; y < H - 200; y += 46){
    ctx.beginPath();
    for (let x = 0; x <= W; x += 20) ctx.lineTo(x, y + Math.sin(x / 60 + y) * 8);
    ctx.stroke();
  }
  ctx.restore();

  /* 테두리: 남색 굵은 선 + 금색 이중선 + 모서리 장식 */
  ctx.fillStyle = navy; ctx.fillRect(0, 0, W, 26); ctx.fillRect(0, H - 26, W, 26); ctx.fillRect(0, 0, 26, H); ctx.fillRect(W - 26, 0, 26, H);
  ctx.strokeStyle = gold; ctx.lineWidth = 6; ctx.strokeRect(46, 46, W - 92, H - 92);
  ctx.lineWidth = 2; ctx.strokeRect(60, 60, W - 120, H - 120);
  for (const [x, y] of [[60, 60], [W - 60, 60], [60, H - 60], [W - 60, H - 60]]){
    ctx.save(); ctx.translate(x, y); ctx.rotate(Math.PI / 4);
    ctx.fillStyle = gold; ctx.fillRect(-16, -16, 32, 32);
    ctx.fillStyle = "#fffdf6"; ctx.fillRect(-8, -8, 16, 16);
    ctx.restore();
  }

  /* 맨 위 리본: 2026 부산교육한마당 */
  ctx.textAlign = "center"; ctx.textBaseline = "middle";
  const rb = "2026 부산교육한마당";
  ctx.font = CF.disp(38); const rw = ctx.measureText(rb).width + 90;
  ctx.fillStyle = tc; roundRect(ctx, W / 2 - rw / 2, 96, rw, 64, 32); ctx.fill();
  ctx.fillStyle = "#fff"; ctx.fillText(rb, W / 2, 130);

  /* 제목 */
  ctx.fillStyle = navy; ctx.font = CF.title;
  ctx.save(); if (ctx.letterSpacing !== undefined) ctx.letterSpacing = "40px";
  ctx.fillText(c.complete ? "상 장" : "도 전 상", W / 2 + (ctx.letterSpacing !== undefined ? 20 : 0), 262);
  ctx.restore();
  ctx.font = CF.en(30, 900); ctx.fillStyle = gold;
  ctx.fillText(c.topic === BONUS_TOPIC ? "★  BONUS MISSION · 2026 BUSAN  ★" : "★  2026 BUSAN SPEAKING CHALLENGE  ★", W / 2, 352);

  /* 번호 · 이름 (한 줄) */
  ctx.textAlign = "left"; ctx.font = CF.ko(28); ctx.fillStyle = ink2;
  ctx.fillText(`제 ${c.date ? c.date.slice(0, 4) + "-" + c.date.slice(4) : "2026"}-${String(c.no || 1).padStart(3, "0")} 호`, 110, 440);
  ctx.textAlign = "right"; ctx.font = CF.disp(46); ctx.fillStyle = ink;
  const nm = name.trim();
  if (nm) ctx.fillText(`이름  ${nm}`, W - 110, 440);
  else {
    ctx.fillText("이름", W - 400, 440);
    ctx.strokeStyle = "#c9c2ab"; ctx.lineWidth = 2; ctx.beginPath(); ctx.moveTo(W - 380, 462); ctx.lineTo(W - 110, 462); ctx.stroke();
  }

  /* 본문: 띄어쓰기 단위로만 줄을 바꾸고, 2줄 안에 들어가도록 글자 크기를 맞춰요 */
  const NB = "\u00a0", title = `「션이와${NB}함께!${NB}부산을${NB}말하다」에서`;
  const body = c.complete
    ? `위 사람은 ${title} ${T.label}(${L.label}) 영어 말하기 미션을 모두 완수하였기에 이 상장을 드립니다.`
    : `위 사람은 ${title} ${T.label}(${L.label}) 영어 말하기에 씩씩하게 도전하였기에 이 상장을 드립니다.`;
  ctx.textAlign = "center"; ctx.fillStyle = ink;
  let bfs = 36, bl;
  for (; bfs >= 28; bfs -= 2){ ctx.font = CF.ko(bfs); bl = wrapWords(ctx, body, 880); if (bl.length <= 2) break; }
  const blh = Math.round(bfs * 1.55);
  bl.forEach((ln, i) => ctx.fillText(ln, W / 2, 545 + i * blh));
  let y = 545 + bl.length * blh;

  /* 미션 목록: 점수 대신 CLEAR 표시. 한 문장이 한두 줄에 들어가게 글자 크기를 맞춰요 */
  const BANNER_Y = 1080, maxBox = BANNER_Y - 60 - y, textW = W - 200 - 90 - 150;
  /* 1) 모든 문장이 한 줄에 들어가는 가장 큰 글자 → 2) 안 되면 두 줄을 비슷한 길이로 나눠요 (한 단어만 덩그러니 넘어가지 않게) */
  let fs, rows, rowsH, lh;
  const measure = (size, two) => {
    ctx.font = CF.en(size, 800); lh = Math.round(size * 1.3);
    rows = c.items.map(x => {
      const t = all[x.i].en;
      return {x, lines: ctx.measureText(t).width <= textW ? [t] : two ? balance2(ctx, t, textW) : null};
    });
    if (rows.some(r => !r.lines)) return false;
    rowsH = rows.reduce((a, r) => a + Math.max(r.lines.length * lh, 56) + 20, 0) + 40;
    return rowsH <= maxBox;
  };
  for (fs = 32; fs >= 24 && !measure(fs, false); fs -= 2);
  if (fs < 24) for (fs = 30; fs >= 20 && !measure(fs, true); fs -= 2);
  if (fs < 20){ fs = 20; ctx.font = CF.en(fs, 800); lh = 26;
    rows = c.items.map(x => ({x, lines: wrapLines(ctx, all[x.i].en, textW)}));
    rowsH = rows.reduce((a, r) => a + Math.max(r.lines.length * lh, 56) + 20, 0) + 40; }
  const boxY = y + Math.max(0, (maxBox - rowsH) / 2);
  ctx.fillStyle = "rgba(255,255,255,.85)"; roundRect(ctx, 100, boxY, W - 200, rowsH, 24); ctx.fill();
  ctx.strokeStyle = tc; ctx.lineWidth = 3; ctx.stroke();
  let ry = boxY + 30;
  rows.forEach((r, k) => {
    const h = Math.max(r.lines.length * lh, 56), ty = ry + (h - r.lines.length * lh) / 2, mid = ry + h / 2;
    ctx.fillStyle = tc; ctx.beginPath(); ctx.arc(152, mid, 21, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = "#fff"; ctx.textAlign = "center"; ctx.font = CF.en(24, 900); ctx.fillText(k + 1, 152, mid + 1);
    ctx.textAlign = "left"; ctx.fillStyle = ink; ctx.font = CF.en(fs, 800);
    r.lines.forEach((ln, j) => ctx.fillText(ln, 190, ty + lh / 2 + j * lh));
    /* 오른쪽: CLEAR 배지 */
    const done = r.x.score >= 0, bx = W - 125 - 124;
    ctx.fillStyle = done ? "#1f8a4c" : "#e4e0d2"; roundRect(ctx, bx, mid - 21, 124, 42, 21); ctx.fill();
    ctx.fillStyle = done ? "#fff" : "#9a947f"; ctx.textAlign = "center"; ctx.font = CF.en(20, 900);
    ctx.fillText(done ? "✓ CLEAR" : "—", bx + 62, mid + 1);
    ry += h + 20;
  });

  /* 평균 점수 대신: MISSION CLEAR 리본 */
  const bt = c.complete ? "MISSION CLEAR" : "NICE CHALLENGE";
  ctx.font = CF.en(60, 900); const bw = ctx.measureText(bt).width + 200, bx0 = W / 2 - bw / 2, by0 = BANNER_Y - 10, bh = 96;
  ctx.fillStyle = navy;   /* 리본 꼬리 */
  for (const sgn of [-1, 1]){
    const ex = sgn < 0 ? bx0 + 10 : bx0 + bw - 10;
    ctx.beginPath(); ctx.moveTo(ex, by0 + 18); ctx.lineTo(ex + sgn * 70, by0 + 18); ctx.lineTo(ex + sgn * 46, by0 + 18 + bh / 2); ctx.lineTo(ex + sgn * 70, by0 + 18 + bh); ctx.lineTo(ex, by0 + 18 + bh); ctx.closePath(); ctx.fill();
  }
  ctx.fillStyle = tc; roundRect(ctx, bx0, by0, bw, bh, 14); ctx.fill();
  ctx.strokeStyle = "rgba(255,255,255,.7)"; ctx.lineWidth = 3; roundRect(ctx, bx0 + 8, by0 + 8, bw - 16, bh - 16, 10); ctx.stroke();
  ctx.fillStyle = "#fff"; ctx.textAlign = "center"; ctx.fillText(bt, W / 2, by0 + bh / 2 + 3);
  ctx.fillStyle = "#f4b400";
  starPath(ctx, bx0 + 50, by0 + bh / 2, 18); ctx.fill(); starPath(ctx, bx0 + bw - 50, by0 + bh / 2, 18); ctx.fill();

  /* 날짜 · 수여 */
  ctx.textAlign = "center";
  ctx.font = CF.ko(32); ctx.fillStyle = ink; ctx.fillText(fmtDate(c.date), W / 2, H - 290);
  ctx.font = CF.disp(42); ctx.fillStyle = navy; ctx.fillText("션이와 함께! 부산을 말하다", W / 2, H - 225);
  ctx.font = CF.en(18, 800); ctx.fillStyle = gold; ctx.fillText("BUSAN GLOBAL PASSPORT · SPEAKING CHALLENGE", W / 2, H - 182);

  /* 션이 */
  if (R.seon) ctx.drawImage(R.seon, 84, H - 84 - 210, 210 * 345 / 388, 210);

  /* 도장 */
  if (stamp){
    ctx.save(); ctx.translate(W - 190, H - 200); ctx.rotate(-.22);
    ctx.globalAlpha = .9; ctx.strokeStyle = "#d4252f"; ctx.fillStyle = "#d4252f";
    ctx.lineWidth = 8; ctx.beginPath(); ctx.arc(0, 0, 100, 0, Math.PI * 2); ctx.stroke();
    ctx.lineWidth = 3; ctx.beginPath(); ctx.arc(0, 0, 86, 0, Math.PI * 2); ctx.stroke();
    ctx.textAlign = "center"; ctx.font = CF.en(22, 900); ctx.fillText(c.complete ? "MISSION" : "GREAT", 0, -46);
    ctx.font = CF.disp(56); ctx.fillText(c.complete ? "완료!" : "도전!", 0, 6);
    ctx.font = CF.en(22, 900); ctx.fillText(c.complete ? "COMPLETE" : "TRY", 0, 56);
    ctx.restore();
  }
  return canvas;
}
