/* ---------- 상태 ---------- */
/* 부스용 공용 기기라서 학생 기록은 저장하지 않아요. (천천히 듣기 설정만 기억) */
let S = freshState();
function freshState(){
  return {view: "home", topic: null, level: null, picked: [], focus: null, idx: 0, results: {}, slow: readSlow(), counted: false, judge: false};
}
function readSlow(){ try { return localStorage.getItem("seon-speak-slow") === "1"; } catch(e){ return false; } }
function saveSlow(){ try { localStorage.setItem("seon-speak-slow", S.slow ? "1" : "0"); } catch(e){} }

let mic = null;            // 녹음 중인 listen() 컨트롤러
let micState = "idle";     // idle | listening
let lastAudio = null;      // 방금 녹음한 내 목소리
let justScored = false;    // 방금 채점됨 → 점수 애니메이션
let cueing = false;        // "이제 네 차례!" 안내 중
const MAX_TRIES = 3;       // 한 문장에 말하기 기회
const PASS_SCORE = 90;     // 이 점수 이상이면 바로 다음 문장으로
const AUTO_NEXT_MS = 3000;
let autoNextT = null;      // 자동으로 다음 문장 넘어가기 타이머

/* 오늘 도전한 사람 수 (이 기기 안에서만 세요. 이름·녹음은 저장하지 않아요) */
const todayKey = () => "seon-count-" + new Date().toISOString().slice(0, 10);
function todayCount(){ try { return +localStorage.getItem(todayKey()) || 0; } catch(e){ return 0; } }
function countChallenger(){
  if (S.counted) return; S.counted = true;
  try { localStorage.setItem(todayKey(), todayCount() + 1); } catch(e){}
}

const app = document.getElementById("app");
const layer = document.getElementById("layer");
const reduceMotion = matchMedia("(prefers-reduced-motion: reduce)").matches;

/* ---------- 도우미 ---------- */
const esc = s => String(s).replace(/[&<>"']/g, ch => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[ch]));
/* 고유명사 위에 발음 표시 (ruby) */
const deco = text => String(text).split(LEX_RX).length === 1 ? esc(text) :
  String(text).replace(LEX_RX, m => `\u0000${m}\u0001`).split(/(\u0000[^\u0001]*\u0001)/).map(seg => {
    if (!seg.startsWith("\u0000")) return esc(seg);
    const m = seg.slice(1, -1), x = lexOf(m);
    return x.plain ? esc(m) : `<ruby>${esc(m)}<rt>${esc(x.say.toLowerCase())}</rt></ruby>`;
  }).join("");

const SPK = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 9v6h4l5 5V4L7 9H3zm13.5 3A4.5 4.5 0 0 0 14 8v8a4.5 4.5 0 0 0 2.5-4zM14 3.2v2.1a7 7 0 0 1 0 13.4v2.1a9 9 0 0 0 0-17.6z"/></svg>';
const MIC = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 14a3 3 0 0 0 3-3V5a3 3 0 0 0-6 0v6a3 3 0 0 0 3 3zm5-3a5 5 0 0 1-10 0H5a7 7 0 0 0 6 6.92V21h2v-3.08A7 7 0 0 0 19 11h-2z"/></svg>';
const sayBtn = (text, label = "듣기", cls = "say") => `<button class="${cls}" data-act="say" data-text="${esc(text)}">${SPK}<span>${label}</span></button>`;
const starHTML = (n, pop) => `<span class="stars ${pop ? "pop" : ""}" aria-label="별 ${n}개">${[0,1,2].map(i => `<i class="${i < n ? "on" : ""}" style="--i:${i}">★</i>`).join("")}</span>`;

const topic = () => TOPICS[S.topic];
const allSentences = () => sentencesOf(S.topic, S.level);
const pickedSentences = () => S.picked.map(id => allSentences().find(s => s.id === id)).filter(Boolean);

/* 사진 */
function photoImg(key, cls = ""){
  const p = PHOTOS[key];
  if (!p) return `<span class="ph-empty ${cls}"></span>`;
  return `<img class="${cls}" src="${p.src}" alt="${esc(p.ko)}" loading="lazy" decoding="async">`;
}
function photoFigure(key, cls = ""){
  const p = PHOTOS[key];
  if (!p) return "";
  return `<figure class="photo ${cls}" data-key="${key}">
    <div class="kb">${photoImg(key)}</div>
    <figcaption><b>${esc(p.ko)}</b><small>사진: ${esc(p.author)} · ${esc(p.license)} · Wikimedia Commons</small></figcaption>
  </figure>`;
}

function seon(img, en, ko, extra = "", compact = false){
  return `<section class="seon-row in ${compact ? "compact" : ""}">
    <img class="seon-bob" src="${img}" alt="션이">
    <div class="bubble">
      ${extra}
      <div class="en">${deco(en)}</div>
      <div class="ko">${esc(ko)}</div>
      ${compact ? "" : sayBtn(en)}
    </div>
  </section>`;
}

function steps(){
  const order = ["home", "level", "pick", "practice", "result"];
  const cur = order.indexOf(S.view);
  const labels = ["주제", "난이도", "문장", "말하기", "결과"];
  return `<ol class="steps">${labels.map((l, i) => `<li class="${i < cur ? "done" : i === cur ? "cur" : ""}"><b>${i < cur ? "✓" : i + 1}</b><span>${l}</span></li>`).join("")}</ol>`;
}

function crumbs(){
  const parts = [];
  if (S.topic) parts.push(`<span style="--tc:${topic().color}">${topic().label}</span>`);
  if (S.level) parts.push(`<span>${LEVELS[S.level].label}</span>`);
  return parts.length ? `<div class="crumbs in">${parts.join("<b>›</b>")}</div>` : "";
}

/* ---------- 화면 ---------- */
const GREET_EN = "Hi! I'm Sean from Busan. Let's speak English and share Busan with the world!";
/* 처음 화면이 열리면 션이가 먼저 영어로 인사해요 (브라우저는 화면을 한 번 눌러야 소리를 내 줘서, 누른 직후에 불러요) */
function greet(delay = 350){
  clearTimeout(greet.t);
  greet.t = setTimeout(() => {
    if (S.view !== "home" || attractOn) return;
    const b = app.querySelector(".seon-row .say");
    app.querySelector(".seon-row")?.classList.add("greeting");
    speak(GREET_EN, b, false, () => app.querySelector(".seon-row")?.classList.remove("greeting"));
  }, delay);
}
function viewHome(){
  return `
  ${seon(IMG.hello, GREET_EN,
    "안녕! 나는 부산 친구 션이야. 영어로 부산을 소개하고, 내 발음을 AI에게 들려줘 보자!",
    `<span class="eyebrow">Speaking Challenge</span>`)}
  <h2 class="sec-title in">어떤 주제로 말해 볼까요?</h2>
  <section class="topics">${MAIN_TOPICS.map((k, i) => {
    const T = TOPICS[k];
    return `<button class="tcard in" data-act="topic" data-v="${k}" style="--tc:${T.color};--d:${i}">
      <span class="tphoto">${photoImg(T.cover)}</span>
      <img class="tseon" src="${T.img}" alt="">
      <span class="ttext"><span class="en-sub">${T.en}</span>
      <b>${T.label}</b>
      <small>${T.blurb}</small></span>
    </button>`;
  }).join("")}</section>
  ${diceBtn("spin", "랜덤으로 할래요!", "뭐가 나올지 몰라요")}
  <p class="bonus-teaser in">🎁 상장을 받으면 <b>보너스 미션 · 부산 축제</b>에 도전할 수 있어요!</p>
  <p class="fineprint in">🎤 목소리는 말한 내용을 알아듣는 데만 쓰이고 저장되지 않아요.${todayCount() ? ` · 오늘 이 기기에서 <b>${todayCount()}명</b>이 도전했어요!` : ""}</p>
  ${envNotice()}`;
}

const diceBtn = (act, title, sub) => `<div class="dice-row in" style="--d:3"><button class="dice-btn" data-act="${act}" id="spinBtn"><span class="dice">🎲</span><span><b>${title}</b><small>${sub}</small></span></button></div>`;

function viewLevel(){
  const T = topic();
  return `
  ${crumbs()}
  ${seon(T.img, T.bubble[0], T.bubble[1], S.topic === BONUS_TOPIC ? `<span class="eyebrow">🎁 Bonus Mission</span>` : "")}
  <h2 class="sec-title in">${S.topic === BONUS_TOPIC ? "보너스 미션! " : ""}난이도를 골라 주세요</h2>
  <section class="levels">${LEVEL_ORDER.map((k, i) => {
    const L = LEVELS[k], ex = T.levels[k][0];
    return `<button class="lcard in" data-act="level" data-v="${k}" style="--d:${i}">
      <span class="lphoto">${photoImg(ex[2])}</span>
      <span class="lbody">
        <span class="lstars">${L.stars}</span>
        <b>${L.label}</b><span class="en-sub">${L.en}</span>
        <small>${L.desc}</small>
        <span class="sample">예) ${deco(ex[0])}</span>
      </span>
    </button>`;
  }).join("")}</section>
  ${diceBtn("spin-level", "난이도도 랜덤으로!", "션이가 골라 줄게요")}
  <div class="nav"><button class="btn ghost" data-act="go" data-v="home">← 주제 다시 고르기</button></div>`;
}

function viewPick(){
  const list = allSentences();
  if (!S.focus || !list.some(s => s.id === S.focus)) S.focus = list[0].id;
  const f = list.find(s => s.id === S.focus);
  return `
  ${seon(topic().img, `Pick up to ${MAX_PICK} sentences!`, `말하고 싶은 문장을 ${MAX_PICK}개까지 골라요. 고민되면 🎲 랜덤!`, "", true)}
  <div class="pickbar in">
    <span class="count" id="count">${countHTML()}</span>
    <button class="dice-btn sm" data-act="random" id="spinBtn"><span class="dice">🎲</span><b>랜덤으로 ${MAX_PICK}문장!</b></button>
  </div>
  <div class="pick-grid">
    <section class="plist">${list.map((s, i) => {
      const pos = S.picked.indexOf(s.id);
      return `<div class="pitem in ${pos >= 0 ? "sel" : ""} ${s.id === S.focus ? "focus" : ""}" data-id="${s.id}" style="--d:${i}">
        <button class="pcheck" data-act="pick" data-v="${s.id}" aria-pressed="${pos >= 0}" aria-label="문장 ${i + 1} 고르기">${pos >= 0 ? pos + 1 : ""}</button>
        <span class="pthumb" data-act="pick" data-v="${s.id}">${photoImg(s.photo)}</span>
        <div class="ptext" data-act="pick" data-v="${s.id}">
          <div class="en">${deco(s.en)}</div>
          <div class="ko">${esc(s.ko)}</div>
        </div>
        ${sayBtn(s.en)}
      </div>`;
    }).join("")}</section>
    <aside class="preview-pane in">
      <div id="preview">${previewHTML(f)}</div>
      <button class="btn big start-wide" data-act="start" ${S.picked.length ? "" : "disabled"}>${startLabel()}</button>
    </aside>
  </div>
  <div class="nav pick-nav">
    <button class="btn ghost" data-act="go" data-v="level">← 난이도</button>
    <button class="btn big start-narrow" data-act="start" ${S.picked.length ? "" : "disabled"}>${startLabel()}</button>
  </div>`;
}
const countHTML = () => `${[...Array(MAX_PICK)].map((_, i) => `<i class="${i < S.picked.length ? "on" : ""}"></i>`).join("")}<b>${S.picked.length}</b> / ${MAX_PICK} 선택`;
const startLabel = () => S.picked.length ? `${S.picked.length}문장 말하기 시작 →` : "문장을 골라 주세요";
function previewHTML(s){
  return `${photoFigure(s.photo, "big swap")}
    <div class="pv-text">
      <div class="en">${deco(s.en)}</div>
      <div class="ko">${esc(s.ko)}</div>
    </div>`;
}

function viewPractice(){
  const list = pickedSentences(), s = list[S.idx], r = S.results[s.id];
  const tips = [...new Set((s.en.match(LEX_RX) || []).map(m => lexOf(m)).filter(x => !x.plain).map(x => x.w))]
    .map(w => { const x = lexOf(w); return `<span class="tip"><b>${esc(x.w)}</b> ${esc(x.ko)} · <i>${esc(x.say.toLowerCase())}</i></span>`; }).join("");
  return `
  <nav class="dots in" aria-label="진행">${list.map((x, i) => {
    const rr = S.results[x.id];
    return `<button data-act="jump" data-v="${i}" class="${i === S.idx ? "cur" : ""} ${rr ? "done" : ""}" aria-label="${i + 1}번 문장">${rr ? "★".repeat(rr.stars) : i + 1}</button>`;
  }).join("")}</nav>
  <section class="stage in" style="--tc:${topic().color}">
    <div class="stage-main">
      <div class="stage-photo">${photoFigure(s.photo, "side")}</div>
      <div class="stage-text">
        <span class="eyebrow">문장 ${S.idx + 1} / ${list.length} · ${LEVELS[S.level].label}</span>
        <p class="target ${r && justScored ? "reveal" : ""}" id="target">${r ? resultWords(r.last.words) : deco(s.en)}</p>
        <p class="ko">${esc(s.ko)}</p>
        ${tips ? `<div class="tips"><small>발음 힌트</small>${tips}</div>` : ""}
        <div class="listen-row">
          <button class="btn go" data-act="listen-go" ${micState !== "idle" || outOfTries(s) ? "disabled" : ""}>${SPK}<span>듣고 따라 말하기</span></button>
          <button class="btn ghost sm" data-act="say" data-text="${esc(s.en)}">듣기만</button>
          <button class="slowtgl ${S.slow ? "on" : ""}" data-act="slow">🐢 천천히 ${S.slow ? "켜짐" : "꺼짐"}</button>
        </div>
      </div>
    </div>
    <div class="stage-act">
      <div class="mic-area ${cueing ? "cue" : micState}">
        <img class="seon-mic ${micState === "listening" ? "listening" : ""}" src="${r && r.stars >= 2 && micState === "idle" ? IMG.please : IMG.study}" alt="">
        <button class="mic" data-act="mic" ${hasSTT && !outOfTries(s) ? "" : "disabled"} aria-label="${micState === "listening" ? "녹음 멈추기" : "녹음 시작"}">
          <span class="wave w1"></span><span class="wave w2"></span><span class="wave w3"></span>
          <span class="ring" id="lvl"></span>${MIC}
        </button>
        <div class="mic-text">
          <div class="mic-label" id="micLabel">${micLabel()}</div>
          ${triesHTML(s)}
          <div class="live" id="live"></div>
          <div class="keyhint">스페이스바: 녹음 시작/멈춤</div>
        </div>
      </div>
      <div id="result">${r ? resultCard(r) : judgeHTML()}</div>
    </div>
  </section>
  <div class="nav">
    ${S.idx > 0 ? `<button class="btn ghost" data-act="jump" data-v="${S.idx - 1}">← 이전 문장</button>` : `<button class="btn ghost" data-act="go" data-v="pick">← 문장 다시 고르기</button>`}
    <button class="btn ghost" data-act="${S.idx === list.length - 1 ? "finish" : "jump"}" data-v="${S.idx + 1}">${S.idx === list.length - 1 ? "결과 보기 🏆" : "다음 문장 →"}</button>
  </div>
  ${envNotice()}`;
}

const triesOf = s => (S.results[s.id] ? S.results[s.id].tries : 0);
const outOfTries = s => triesOf(s) >= MAX_TRIES;
function triesHTML(s){
  const left = MAX_TRIES - triesOf(s);
  return `<span class="tries" aria-label="남은 기회 ${left}번">${[...Array(MAX_TRIES)].map((_, i) => `<i class="${i < left ? "on" : ""}">🎤</i>`).join("")}<small>남은 기회 ${left}번</small></span>`;
}
function clearAutoNext(){ clearTimeout(autoNextT); autoNextT = null; }
function nextOrFinish(){
  clearAutoNext();
  if (S.view !== "practice") return;
  if (S.idx < S.picked.length - 1){ cancelMic(); SFX.play("whoosh"); S.judge = false; S.idx++; render(true); window.scrollTo(0, 0); }
  else go("result");
}

/* 선생님 판정: 인식이 안 될 때 선생님이 직접 별을 줘요 */
function judgeHTML(){
  return `<div class="judge ${S.judge ? "open" : ""}">
    <button class="linkbtn" data-act="judge-toggle">👩‍🏫 선생님 판정</button>
    <span class="jbtns">${[1, 2, 3].map(n => `<button class="jbtn" data-act="judge" data-v="${n}">${"★".repeat(n)}</button>`).join("")}</span>
  </div>`;
}

function micLabel(){
  if (!hasSTT) return "이 브라우저는 음성 인식을 지원하지 않아요";
  if (cueing) return "이제 네 차례! 🎤";
  if (micState === "listening") return "듣고 있어요… 다 말하면 버튼을 눌러요";
  const s = pickedSentences()[S.idx], r = S.results[s.id];
  if (outOfTries(s)) return "기회 3번을 다 썼어요!";
  if (r && r.last.score >= PASS_SCORE) return "통과! 한 번 더 해도 좋아요";
  return r ? "한 번 더 해 볼까요?" : "버튼을 누르고 말해 보세요";
}

function resultWords(words){
  /* 단어를 누르면 그 단어를 들려줘요 */
  return words.map((w, i) => `<span class="w ${w.status}" style="--i:${i}" data-act="say" data-text="${esc(w.text.replace(/[.,!?]/g, ""))}" role="button" tabindex="0">${deco(w.text)}</span>`).join(" ");
}

function resultCard(r){
  const x = r.last;
  const msg = x.stars === 3 ? ["Excellent!", "완벽해요! AI가 다 알아들었어요!"]
            : x.stars === 2 ? ["Great job!", "아주 잘했어요! 주황색 단어를 눌러 들어 보세요."]
            : ["Good try!", r.tries >= MAX_TRIES ? "끝까지 도전한 것 최고! 단어를 눌러 들어 보세요." : "끝까지 말한 것 최고! 단어를 눌러 들어 보고 한 번 더 해 볼까요?"];
  const p0 = justScored && !reduceMotion ? 0 : x.score;
  const list = pickedSentences(), last = S.idx === list.length - 1;
  const auto = justScored && (x.score >= PASS_SCORE || r.tries >= MAX_TRIES);
  const autoMsg = x.score >= PASS_SCORE ? `🎉 ${PASS_SCORE}점 이상 통과!` : "기회 3번을 다 썼어요";
  return `<div class="rcard s${x.stars} ${justScored ? "fresh" : ""}">
    ${auto ? `<div class="autonext" style="--ms:${AUTO_NEXT_MS}ms"><b>${autoMsg}</b> ${last ? "결과 화면" : "다음 문장"}으로 넘어가요… <i></i></div>` : ""}
    <div class="score" id="scoreRing" data-score="${x.score}" style="--p:${p0}"><span><b id="scoreNum">${p0}</b><small>%</small></span></div>
    <div class="rbody">
      ${starHTML(x.stars, justScored)}
      <div class="rmsg"><b>${msg[0]}</b> ${msg[1]}</div>
      ${x.teacher ? `<div class="heard"><small>선생님 판정</small>👩‍🏫 선생님이 들어 주셨어요</div>`
        : `<div class="heard"><small>AI가 알아들은 말</small>${x.heard ? esc(x.heard) : "<i>(알아들은 말이 없어요)</i>"}</div>`}
      <div class="ractions">
        <button class="btn sm" data-act="${last ? "finish" : "jump"}" data-v="${S.idx + 1}">${last ? "결과 보기 🏆" : "다음 문장 →"}</button>
        ${lastAudio && r.audio ? `<button class="btn ghost sm" data-act="myvoice">▶ 내 목소리</button>` : ""}
        ${r.tries > 1 ? `<span class="best">최고 ${r.best}% · ${r.tries}번 도전</span>` : ""}
      </div>
    </div>
  </div>`;
}

/* 결과 = 상장. 상장 내용은 QR 주소에 담겨서 휴대폰에서 그대로 다시 그려져요 */
function certOf(){
  const list = pickedSentences(), d = new Date();
  return {
    topic: S.topic, level: S.level,
    items: list.map(s => { const r = S.results[s.id]; return {i: +s.id.split("-").pop(), score: r ? r.best : -1, stars: r ? r.stars : 0}; }),
    date: `${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, "0")}${String(d.getDate()).padStart(2, "0")}`,
    no: todayCount() || 1,
    complete: list.length > 0 && list.every(s => S.results[s.id])
  };
}
function certURL(c){ return new URL("cert.html#" + certEncode(c), location.href).href; }
function qrSVG(text){
  try { const q = qrcode(0, "M"); q.addData(text); q.make(); return q.createSvgTag({cellSize: 6, margin: 2, scalable: true, alt: "상장 저장 QR 코드"}); }
  catch (e) { return ""; }
}

function viewResult(){
  const list = pickedSentences(), c = certOf();
  const canMore = allSentences().some(s => !S.picked.includes(s.id));
  const bonus = S.topic === BONUS_TOPIC;
  return `
  <section class="mission in" style="--tc:${topic().color}">
    <div class="cert-wrap" id="certWrap"><canvas id="certCanvas" class="cert-canvas" width="1080" height="1500" aria-label="상장"></canvas><i class="cert-shine"></i></div>
    <aside class="mission-side">
      <div class="mc-title"><small>${bonus ? "BONUS " : ""}${c.complete ? "MISSION CLEAR" : "NICE CHALLENGE"}</small><b>${bonus ? (c.complete ? "보너스 미션 클리어! 🏅" : "보너스 도전 완료! 👏") : c.complete ? "미션 클리어! 🎉" : "도전 완료! 👏"}</b>
        <span>${esc(topic().label)} · ${esc(LEVELS[S.level].label)} · ${list.length}문장</span></div>
      <div class="clear-chips">${list.map((x, i) => `<span class="chip ${S.results[x.id] ? "ok" : ""}" style="--i:${i}">${S.results[x.id] ? "✓" : "·"} 미션 ${i + 1}</span>`).join("")}</div>
      <div class="qr-card">
        <div class="qr">${qrSVG(certURL(c))}</div>
        <div class="qr-text"><b>📱 QR을 찍어 보세요!</b><span>휴대폰 카메라로 찍으면 <b>상장 이미지</b>를 바로 저장할 수 있어요. 이름도 넣을 수 있어요.</span></div>
      </div>
      ${bonus ? "" : `<button class="bonus-btn" data-act="bonus" style="--bc:${TOPICS[BONUS_TOPIC].color}">
        <span class="gift">🎁</span><span><small>BONUS MISSION</small><b>보너스 미션: ${TOPICS[BONUS_TOPIC].label}도 해볼래?</b></span><span class="arr">→</span></button>`}
      <div class="side-btns">
        ${canMore ? `<button class="btn ghost" data-act="more">🎲 랜덤으로 한 문장 더</button>` : ""}
        <button class="btn" data-act="restart">처음으로 (다음 친구)</button>
      </div>
    </aside>
  </section>
  <h3 class="sub-title in">문장별 결과 <small>단어를 누르면 들려줘요</small></h3>
  <section class="rlist">${list.map((s, i) => {
    const r = S.results[s.id];
    return `<div class="ritem in" style="--d:${i + 2}">
      <span class="rthumb">${photoImg(s.photo)}</span>
      <div class="en">${r ? resultWords(r.last.words) : deco(s.en)}</div>
      ${r ? `<span class="rclear">✓ CLEAR</span>` : `<button class="btn ghost sm" data-act="jump" data-v="${i}">도전</button>`}
    </div>`;
  }).join("")}</section>`;
}

/* 상장이 나타나고 → 도장이 쾅! */
let certJob = 0;
async function paintCert(){
  const cv = document.getElementById("certCanvas"), wrap = document.getElementById("certWrap");
  if (!cv) return;
  const my = ++certJob, c = certOf();
  await drawCert(cv, c, {stamp: reduceMotion});
  if (my !== certJob) return;
  wrap.classList.add("show");
  if (reduceMotion){ wrap.classList.add("stamped"); return; }
  setTimeout(async () => {
    if (my !== certJob || !document.body.contains(cv)) return;
    await drawCert(cv, c, {stamp: true});
    wrap.classList.add("stamped");
    SFX.play("boom"); burst(wrap); confetti();
  }, 1300);
}

function envNotice(){
  const notes = [];
  if (!window.isSecureContext) notes.push("마이크는 https 주소에서만 쓸 수 있어요. GitHub Pages 주소로 열어 주세요.");
  if (!hasSTT) notes.push("이 브라우저는 음성 인식을 지원하지 않아요. <b>Chrome</b>(또는 Edge, iPad Safari)으로 열어 주세요.");
  if (!hasTTS) notes.push("이 기기에서는 영어 듣기를 지원하지 않아요.");
  return notes.map(n => `<div class="note">${n}</div>`).join("");
}

/* ---------- 렌더링 ---------- */
function render(animate = false){
  stopSpeak();
  app.classList.toggle("enter", animate && !reduceMotion);
  app.innerHTML = S.view === "home" ? viewHome()
    : S.view === "level" ? viewLevel()
    : S.view === "pick" ? viewPick()
    : S.view === "practice" ? viewPractice()
    : viewResult();
  document.getElementById("homeBtn").hidden = S.view === "home";
  document.getElementById("steps").innerHTML = steps();
  afterRender();
}
function afterRender(){
  /* 주제를 고르면 션이가 그 주제 말풍선(Let's ...)을 바로 영어로 말해요 */
  if (S.view === "level"){
    const T = topic();
    clearTimeout(greet.t);
    greet.t = setTimeout(() => {
      if (S.view !== "level" || topic() !== T) return;
      const row = app.querySelector(".seon-row"), b = row?.querySelector(".say");
      row?.classList.add("greeting");
      speak(T.bubble[0], b, false, () => row?.classList.remove("greeting"));
    }, reduceMotion ? 100 : 450);
  }
  if (S.view === "practice" && justScored){
    const ring = document.getElementById("scoreRing"), num = document.getElementById("scoreNum");
    if (ring) countUp(+ring.dataset.score, v => { num.textContent = v; ring.style.setProperty("--p", v); });
    const r = S.results[pickedSentences()[S.idx].id];
    if (r){ SFX.play("rise"); for (let i = 0; i < r.last.stars; i++) setTimeout(() => SFX.play("star", i), 500 + i * 180); }
    if (r && r.last.stars === 3){ confetti(); setTimeout(() => SFX.play("fanfare"), 1100); }
    justScored = false;
  }
  if (S.view === "result"){
    paintCert();
    const el = document.getElementById("avgNum");
    if (el){ const v = +el.dataset.score; countUp(v, x => el.textContent = x + "%"); SFX.play("rise"); }
  }
}
const ORDER = ["home", "level", "pick", "practice", "result"];
function go(view){ cancelMic(); SFX.play(ORDER.indexOf(view) < ORDER.indexOf(S.view) ? "back" : "whoosh"); S.view = view; render(true); window.scrollTo({top: 0, behavior: reduceMotion ? "auto" : "smooth"}); }

function countUp(target, set){
  if (reduceMotion){ set(target); return; }
  const t0 = performance.now(), dur = 900;
  const step = now => {
    const k = Math.min(1, (now - t0) / dur), e = 1 - Math.pow(1 - k, 3);
    set(Math.round(target * e));
    if (k < 1) requestAnimationFrame(step);
  };
  requestAnimationFrame(step);
}

function confetti(){
  if (reduceMotion) return;
  const box = document.createElement("div");
  box.className = "confetti";
  const colors = ["#e1252f", "#f4c430", "#2f6fd1", "#6a4bb0", "#1f8a4c", "#d9532b"];
  for (let i = 0; i < 60; i++){
    const p = document.createElement("i");
    p.style.cssText = `--x:${Math.random() * 100}vw;--dx:${(Math.random() - .5) * 30}vw;--r:${Math.random() * 720 - 360}deg;--t:${1.6 + Math.random() * 1.4}s;--dl:${Math.random() * .3}s;background:${colors[i % colors.length]}`;
    box.appendChild(p);
  }
  document.body.appendChild(box);
  setTimeout(() => box.remove(), 3500);
}

/* ---------- 랜덤 주제 룰렛 ---------- */
let spinning = false;
SFX.setBlocker(() => micState === "listening");
function burst(el){
  if (reduceMotion) return;
  const r = el.getBoundingClientRect(), cx = r.left + r.width / 2, cy = r.top + r.height / 2;
  const box = document.createElement("div"); box.className = "burst";
  const colors = ["#e1252f", "#f4c430", "#2f6fd1", "#6a4bb0", "#1f8a4c", "#d9532b"];
  const emo = ["🎉", "✨", "⭐", "🎊", "💥"];
  for (let i = 0; i < 46; i++){
    const p = document.createElement("i"), a = Math.random() * Math.PI * 2, d = 120 + Math.random() * 260;
    if (i % 5 === 0){ p.textContent = emo[i / 5 % emo.length]; p.className = "e"; } else p.style.background = colors[i % colors.length];
    p.style.cssText += `;left:${cx}px;top:${cy}px;--dx:${Math.cos(a) * d}px;--dy:${Math.sin(a) * d}px;--r:${Math.random() * 720 - 360}deg;--t:${.8 + Math.random() * .6}s`;
    box.appendChild(p);
  }
  const ring = document.createElement("b"); ring.className = "ring"; ring.style.cssText = `left:${cx}px;top:${cy}px`; box.appendChild(ring);
  document.body.appendChild(box);
  setTimeout(() => box.remove(), 1700);
}
/* 카드 사이를 점점 느려지며 돌다가 하나에 멈춰요 */
function roulette(items, win, rounds, onHop, done){
  if (reduceMotion){ done(); return; }
  const steps = items.length * rounds + win + 1;
  let i = 0;
  const hop = () => {
    items.forEach(c => c.classList.remove("hot"));
    items[i % items.length].classList.add("hot");
    SFX.play("tick", i); onHop && onHop(items[i % items.length]);
    i++;
    if (i >= steps){ setTimeout(done, 220); return; }
    const k = i / steps;
    setTimeout(hop, 65 + 360 * k * k * k);
  };
  hop();
}
const keepInView = el => { const r = el.getBoundingClientRect(); if (r.top < 70 || r.bottom > innerHeight) el.scrollIntoView({block: "center", behavior: reduceMotion ? "auto" : "smooth"}); };

/* 주제·난이도: 하나 뽑고 펑! 그리고 다음 화면으로 */
function spinOne(btn, cardSel, labelOf, apply){
  if (spinning) return;
  const cards = [...app.querySelectorAll(cardSel)]; if (!cards.length) return;
  spinning = true; btn.disabled = true; btn.classList.add("rolling"); stopSpeak();
  const view = S.view, win = Math.floor(Math.random() * cards.length), v = cards[win].dataset.v;
  roulette(cards, win, 3, null, () => {
    btn.classList.remove("rolling");
    cards.forEach(c => c.classList.remove("hot"));
    cards[win].classList.add("winner");
    keepInView(cards[win]);
    cards[0].parentElement.classList.add("decided");
    SFX.play("boom"); burst(cards[win]); confetti();
    btn.innerHTML = `<span class="dice">🎉</span><span><b>${labelOf(v)} 당첨!</b><small>잠시 후 시작해요</small></span>`;
    btn.classList.add("won");
    setTimeout(() => { spinning = false; if (S.view === view) apply(v); }, reduceMotion ? 600 : 1800);
  });
}
const spinTopic = btn => spinOne(btn, ".tcard", v => TOPICS[v].label, v => { S.topic = v; S.level = null; S.picked = []; S.results = {}; S.focus = null; go("level"); });
const spinLevel = btn => spinOne(btn, ".lcard", v => LEVELS[v].label, v => { S.level = v; S.picked = []; S.results = {}; S.focus = null; go("pick"); });

/* 문장: 룰렛을 3번 돌려서 한 문장씩 콕콕 골라요 */
function spinSentences(btn){
  if (spinning) return;
  const all = [...app.querySelectorAll(".pitem")]; if (!all.length) return;
  spinning = true; btn.disabled = true; btn.classList.add("rolling"); stopSpeak();
  S.picked = []; refreshPick();
  if (innerWidth <= 820) app.querySelector(".plist").scrollIntoView({block: "start", behavior: reduceMotion ? "auto" : "smooth"});
  const order = all.map((_, i) => i).sort(() => Math.random() - 0.5).slice(0, Math.min(MAX_PICK, all.length));
  const round = n => {
    if (S.view !== "pick"){ spinning = false; return; }
    if (n >= order.length){
      btn.classList.remove("rolling"); btn.disabled = false; spinning = false;
      all.forEach(c => c.classList.remove("hot"));
      SFX.play("fanfare"); confetti();
      const st = app.querySelector(".start-wide:not([hidden])") || app.querySelector(".start-narrow");
      app.querySelectorAll('[data-act="start"]').forEach(b => { b.classList.remove("ready"); void b.offsetWidth; b.classList.add("ready"); });
      if (st && st.offsetParent){ burst(st); keepInView(st); }
      toast(`🎲 ${order.length}문장 골랐어요! 시작을 눌러요`);
      return;
    }
    // 이미 뽑힌 문장은 건너뛰고 남은 문장들 사이에서 돌아요
    const left = all.filter((_, i) => !order.slice(0, n).includes(i));
    const target = all[order[n]], win = left.indexOf(target);
    roulette(left, win, n === 0 ? 2 : 1, null, () => {
      target.classList.remove("hot");
      S.picked.push(target.dataset.id); setFocus(target.dataset.id); refreshPick();
      target.classList.remove("lucky"); void target.offsetWidth; target.classList.add("lucky");
      SFX.play("select", n); burst(target);
      setTimeout(() => round(n + 1), reduceMotion ? 50 : 420);
    });
  };
  round(0);
}

function toast(msg){
  const t = document.createElement("div");
  t.className = "toast"; t.textContent = msg;
  layer.appendChild(t);
  setTimeout(() => t.remove(), 2200);
}

/* 문장 고르기 화면은 다시 그리지 않고 필요한 부분만 바꿔요 (애니메이션이 끊기지 않게) */
function refreshPick(){
  app.querySelectorAll(".pitem").forEach(el => {
    const id = el.dataset.id, pos = S.picked.indexOf(id);
    el.classList.toggle("sel", pos >= 0);
    el.classList.toggle("focus", id === S.focus);
    const c = el.querySelector(".pcheck");
    c.textContent = pos >= 0 ? pos + 1 : "";
    c.setAttribute("aria-pressed", pos >= 0);
  });
  document.getElementById("count").innerHTML = countHTML();
  app.querySelectorAll('[data-act="start"]').forEach(b => { b.disabled = !S.picked.length; b.textContent = startLabel(); });
}
function setFocus(id){
  if (S.focus === id) return;
  S.focus = id;
  const s = allSentences().find(x => x.id === id);
  const pv = document.getElementById("preview");
  if (pv && s){ pv.innerHTML = previewHTML(s); }
}

/* ---------- 녹음 & 채점 ---------- */
function cancelMic(){
  clearAutoNext();
  if (mic){ const m = mic; mic = null; m.stop(); }
  micState = "idle"; cueing = false;
}

async function startMic(){
  stopSpeak(); cueing = false;
  const s = pickedSentences()[S.idx];
  micState = "listening";
  render();
  const live = document.getElementById("live"), lvl = document.getElementById("lvl");
  const ctl = listen({
    onText: t => { if (live) live.textContent = t; },
    onLevel: v => { if (lvl) lvl.style.setProperty("--lv", v.toFixed(2)); }
  });
  mic = ctl;
  const out = await ctl.done;
  if (mic !== ctl) return;     // 화면을 떠나 취소됨
  mic = null;

  const fail = msg => { micState = "idle"; S.judge = true; render(); toast(msg); };
  if (out.error === "not-allowed" || out.error === "service-not-allowed")
    return fail("마이크 권한이 필요해요. 주소창의 🔒 아이콘에서 마이크를 허용해 주세요.");
  if (out.error === "audio-capture" && recorderOK){
    recorderOK = false;               // 녹음과 인식이 충돌 → 녹음 끄고 다시
    return fail("마이크 설정을 바꿨어요. 한 번 더 눌러 주세요!");
  }
  if (out.error === "network") return fail("인터넷 연결이 필요해요. (음성 인식은 온라인에서만 돼요)");
  if (!out.candidates.length){
    if (out.audioUrl) URL.revokeObjectURL(out.audioUrl);
    return fail("소리가 잘 안 들렸어요. 마이크 가까이에서 크게 말해 볼까요?");
  }
  const x = scoreSpeech(s.en, out.candidates);
  if (lastAudio) URL.revokeObjectURL(lastAudio);
  lastAudio = out.audioUrl;
  micState = "idle";
  saveResult(s, x, !!out.audioUrl);
  document.getElementById("result")?.scrollIntoView({block: "nearest", behavior: reduceMotion ? "auto" : "smooth"});
}

function saveResult(s, x, audio){
  const prev = S.results[s.id];
  const best = Math.max(x.score, prev ? prev.best : 0);
  S.results[s.id] = {last: x, best, stars: Math.max(x.stars, prev ? prev.stars : 0), tries: (prev ? prev.tries : 0) + 1, audio};
  S.judge = false;
  countChallenger();
  justScored = true;
  render();
  clearAutoNext();
  if (x.score >= PASS_SCORE || S.results[s.id].tries >= MAX_TRIES) autoNextT = setTimeout(nextOrFinish, AUTO_NEXT_MS);
}

/* 듣기가 끝나면 "이제 네 차례!" 하고 바로 녹음을 시작해요 */
function listenThenSpeak(btn){
  const s = pickedSentences()[S.idx], id = s.id;
  speak(s.en, btn, S.slow, () => {
    if (S.view !== "practice" || micState !== "idle" || pickedSentences()[S.idx]?.id !== id) return;
    cueing = true; render(); SFX.play("cue");
    setTimeout(() => { if (cueing && S.view === "practice") startMic(); }, 700);
  });
}

function toggleMic(){
  if (S.view !== "practice" || !hasSTT) return;
  if (micState !== "listening" && outOfTries(pickedSentences()[S.idx])) return;
  clearAutoNext();
  if (micState === "listening"){ mic && mic.stop(); }
  else if (!cueing) startMic();
}

/* ---------- 이벤트 ---------- */
document.addEventListener("click", e => {
  const t = e.target.closest("[data-act]"); if (!t || t.disabled) return;
  const act = t.dataset.act, v = t.dataset.v;
  if (!spinning && ["topic", "level", "start", "more", "finish", "restart", "judge-toggle", "judge", "slow", "myvoice"].includes(act)) SFX.play("pop");
  if (act === "say"){
    if (micState === "listening") return;
    if (autoNextT && S.view === "practice"){ clearAutoNext(); app.querySelector(".autonext")?.remove(); }
    speak(t.dataset.text, t, S.slow);
    const item = t.closest(".pitem"); if (item){ setFocus(item.dataset.id); refreshPick(); }
  }
  else if (act === "spin"){ spinTopic(t); }
  else if (act === "bonus"){ SFX.play("fanfare"); S.topic = BONUS_TOPIC; S.level = null; S.picked = []; S.results = {}; S.focus = null; S.idx = 0; go("level"); }
  else if (act === "spin-level"){ spinLevel(t); }
  else if (act === "topic"){ if (spinning) return;  S.topic = v; S.level = null; S.picked = []; S.results = {}; S.focus = null; go("level"); }
  else if (act === "level"){ if (spinning) return; S.level = v; S.picked = []; S.results = {}; S.focus = null; go("pick"); }
  else if (act === "go"){ go(v); }
  else if (act === "pick"){
    if (spinning) return;
    const i = S.picked.indexOf(v);
    setFocus(v);
    if (i >= 0){ S.picked.splice(i, 1); SFX.play("deselect"); }
    else if (S.picked.length >= MAX_PICK){
      SFX.play("nope");
      toast(`문장은 ${MAX_PICK}개까지 고를 수 있어요. 다른 문장을 먼저 빼 주세요.`);
      const c = document.getElementById("count"); c.classList.remove("shake"); void c.offsetWidth; c.classList.add("shake");
      refreshPick(); return;
    }
    else { S.picked.push(v); SFX.play("select", S.picked.length - 1); }
    refreshPick();
  }
  else if (act === "random"){ spinSentences(t); }
  else if (act === "slow"){
    S.slow = !S.slow; saveSlow();
    app.querySelectorAll(".slowtgl").forEach(b => { b.classList.toggle("on", S.slow); b.textContent = b.textContent.replace(/켜짐|꺼짐/, S.slow ? "켜짐" : "꺼짐"); });
  }
  else if (act === "start"){ if (spinning) return; S.idx = 0; S.results = {}; go("practice"); }
  else if (act === "more"){
    const rest = allSentences().filter(s => !S.picked.includes(s.id));
    // 같은 주제·같은 난이도에서 아직 안 한 문장 중 하나를 랜덤으로
    if (rest.length && !t.disabled){
      t.disabled = true; SFX.play("boom"); burst(t);
      S.picked.push(rest[Math.floor(Math.random() * rest.length)].id); S.idx = S.picked.length - 1;
      setTimeout(() => { go("practice"); toast("🎲 랜덤 문장 도전!"); }, reduceMotion ? 0 : 350);
    }
  }
  else if (act === "listen-go"){ if (micState === "idle" && !cueing && !outOfTries(pickedSentences()[S.idx])){ clearAutoNext(); listenThenSpeak(t); } }
  else if (act === "judge-toggle"){ S.judge = !S.judge; t.closest(".judge").classList.toggle("open", S.judge); }
  else if (act === "judge"){
    cancelMic(); cueing = false;
    const n = +v, s = pickedSentences()[S.idx];
    saveResult(s, {score: [0, 60, 85, 100][n], stars: n, teacher: true, heard: "",
      words: s.en.split(/\s+/).map(w => ({text: w, status: "ok"}))}, false);
  }
  else if (act === "jump"){ cancelMic(); SFX.play(+v < S.idx ? "back" : "whoosh"); cueing = false; S.judge = false; S.idx = Math.max(0, Math.min(+v, S.picked.length - 1)); S.view = "practice"; render(true); window.scrollTo(0, 0); }
  else if (act === "finish"){ go("result"); }
  else if (act === "mic"){ toggleMic(); }
  else if (act === "myvoice"){ clearAutoNext(); app.querySelector(".autonext")?.remove(); if (lastAudio){ stopSpeak(); new Audio(lastAudio).play(); } }
  else if (act === "restart"){ resetAll(); }
});
document.getElementById("homeBtn").addEventListener("click", () => {
  if (S.view === "home") return;
  if (confirm("처음 화면으로 돌아갈까요? 지금까지 기록은 지워져요.")) resetAll();
});
/* 효과음 켜기/끄기 (왼쪽 아래) */
const sfxBtn = document.getElementById("sfxBtn");
function paintSfx(){ sfxBtn.textContent = SFX.on ? "🔊" : "🔇"; sfxBtn.setAttribute("aria-label", SFX.on ? "효과음 끄기" : "효과음 켜기"); sfxBtn.classList.toggle("off", !SFX.on); }
sfxBtn.addEventListener("click", () => { SFX.toggle(); paintSfx(); });
paintSfx();

/* 마우스를 올리면 그 문장의 사진 미리 보기 */
app.addEventListener("pointerover", e => {
  if (S.view !== "pick" || e.pointerType !== "mouse") return;
  const it = e.target.closest(".pitem"); if (it){ setFocus(it.dataset.id); refreshPick(); }
});

function resetAll(){
  cancelMic();
  if (lastAudio){ URL.revokeObjectURL(lastAudio); lastAudio = null; }
  S = freshState(); spinning = false;
  layer.innerHTML = ""; SFX.play("back");
  render(true); window.scrollTo(0, 0);
  if (!attractOn) greet(500);
}

/* ---------- 키보드: 선생님용 단축키 ---------- */
document.addEventListener("keydown", e => {
  if (attractOn){ hideAttract(); e.preventDefault(); return; }
  if (e.code === "Space" && S.view === "practice"){
    e.preventDefault(); if (!e.repeat) toggleMic();
  } else if (e.key === "Escape" && S.view !== "home"){
    resetAll();
  } else if ((e.key === "Enter" || e.key === " ") && e.target.matches?.(".w[data-act]")){
    e.preventDefault(); e.target.click();
  }
});

/* ---------- 부스용: 아무도 안 쓰면 처음 화면 → 사람을 부르는 대기 화면 ---------- */
const IDLE_MS = 90000;
let idleT, attractOn = false, attractT;
const attract = document.getElementById("attract");
function bump(){
  clearTimeout(idleT);
  idleT = setTimeout(() => {
    if (micState !== "idle" || cueing){ bump(); return; }
    showAttract();
    if (S.view !== "home") resetAll();
  }, IDLE_MS);
}
function showAttract(){
  if (attractOn) return;
  attractOn = true; stopSpeak();
  const keys = Object.keys(PHOTOS).sort(() => Math.random() - 0.5);
  const n = todayCount();
  attract.innerHTML = `
    <div class="att-photos">${keys.map((k, i) => `<div class="att-ph ${i === 0 ? "on" : ""}"><img src="${PHOTOS[k].src}" alt=""><span>${esc(PHOTOS[k].ko)}</span></div>`).join("")}</div>
    <div class="att-card">
      <img class="seon-bob" src="${IMG.hello}" alt="션이">
      <div>
        <b class="att-en">Try me! 🎤</b>
        <span class="att-ko">영어로 부산을 말해 봐요!</span>
        <span class="att-sub">명소 · 음식 · 축제 — 1분이면 OK</span>
        ${n ? `<span class="att-count">오늘 <b>${n}명</b>이 도전했어요!</span>` : ""}
        <span class="att-tap">화면을 눌러 시작하세요</span>
      </div>
    </div>`;
  attract.hidden = false;
  let i = 0;
  const phs = attract.querySelectorAll(".att-ph");
  attractT = setInterval(() => { phs[i].classList.remove("on"); i = (i + 1) % phs.length; phs[i].classList.add("on"); }, 4500);
}
function hideAttract(){
  SFX.play("wake");
  attractOn = false; clearInterval(attractT);
  attract.hidden = true; attract.innerHTML = "";
  bump();
  greet(450);
}
/* 대기 화면을 누른 첫 터치는 화면을 깨우기만 해요 (뒤에 있는 버튼이 눌리지 않게) */
attract.addEventListener("pointerdown", e => { e.preventDefault(); e.stopPropagation(); hideAttract(); });
["pointerdown", "keydown", "touchstart"].forEach(ev => document.addEventListener(ev, () => { if (!attractOn) bump(); }, {passive: true}));
bump();

render(true);
/* 맨 처음 켜면 '화면을 눌러 시작' 대기 화면부터 → 누르면 션이가 인사 */
showAttract();
