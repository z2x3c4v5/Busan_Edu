/* ---------- 듣기 (TTS) ---------- */
const hasTTS = "speechSynthesis" in window;
function enVoice(){
  const vs = hasTTS ? speechSynthesis.getVoices() : [];
  return vs.find(v => /^en[-_]US/i.test(v.lang) && /Google|Samantha|Aria|Jenny|Natural/i.test(v.name))
      || vs.find(v => /^en[-_]US/i.test(v.lang)) || vs.find(v => /^en/i.test(v.lang)) || null;
}
if (hasTTS){ speechSynthesis.getVoices(); speechSynthesis.onvoiceschanged = () => speechSynthesis.getVoices(); }

/* 한국어 고유명사는 영어 음성이 읽기 쉬운 철자로 바꿔 읽어요 */
const spokenForm = text => String(text).replace(LEX_RX, m => lexOf(m).say);

/* 크롬(특히 크롬북)에서 듣기가 가끔 안 되는 문제를 막아요:
   1) cancel() 직후 바로 speak() 하면 소리가 씹힘 → 잠깐 쉬었다가 말하기
   2) 말하는 문장 객체가 메모리에서 치워지면 끝 신호(onend)가 안 옴 → 참조를 붙잡아 두기
   3) 일시정지 상태로 굳어 있음 → resume()
   4) 온라인 목소리(Google)가 응답이 없음 → 2초 안에 시작 안 하면 기기 내장 목소리로 다시
   5) 끝 신호가 끝내 안 오면 예상 시간이 지난 뒤 끝난 것으로 처리 (듣고 따라 말하기가 멈추지 않게) */
let ttsOwner = null, ttsToken = 0, ttsKeep = [], ttsTimers = [], lastCancel = 0, preferLocal = false;
const localVoice = () => {
  const vs = hasTTS ? speechSynthesis.getVoices() : [];
  return vs.find(v => v.localService && /^en[-_]US/i.test(v.lang)) || vs.find(v => v.localService && /^en/i.test(v.lang)) || null;
};
if (hasTTS){ try { speechSynthesis.cancel(); } catch (e) {} }
function stopSpeak(){
  ttsToken++;
  ttsTimers.forEach(clearTimeout); ttsTimers = [];
  /* 말하는 중일 때만 멈춰요 (쉬고 있을 때 cancel()을 부르면 바로 다음 말이 씹힐 수 있어요) */
  if (hasTTS && (speechSynthesis.speaking || speechSynthesis.pending)){ try { speechSynthesis.cancel(); } catch (e) {} lastCancel = Date.now(); }
  ttsKeep = [];
  if (ttsOwner){ ttsOwner.classList.remove("playing"); ttsOwner = null; }
}
/* onDone: 끝까지 다 읽었을 때만 불려요 (중간에 멈추면 안 불려요) */
function speak(text, btn, slow, onDone, retry = false){
  if (!hasTTS){ onDone && onDone(); return; }
  const same = !retry && btn && ttsOwner === btn;
  stopSpeak(); if (same) return;
  const busy = Date.now() - lastCancel < 200;            // 같은 버튼을 다시 누르면 멈춤
  const token = ttsToken;
  ttsOwner = btn || null; btn && btn.classList.add("playing");
  const chunks = spokenForm(text).match(/[^.!?]+[.!?]*\s*/g) || [text];
  let started = false, finished = false;
  const finish = () => {
    if (finished || token !== ttsToken) return;
    finished = true;
    ttsTimers.forEach(clearTimeout); ttsTimers = []; ttsKeep = [];
    if (ttsOwner === btn){ btn && btn.classList.remove("playing"); ttsOwner = null; }
    onDone && onDone();
  };
  const go = () => {
    if (token !== ttsToken) return;
    try { speechSynthesis.resume(); } catch (e) {}
    if (retry) preferLocal = true;      // 한 번 실패한 온라인 목소리는 이후로 안 써요
    const v = preferLocal ? (localVoice() || enVoice()) : enVoice();
    ttsKeep = chunks.map((t, i) => {
      const u = new SpeechSynthesisUtterance(t.trim());
      u.lang = "en-US"; if (v) try { u.voice = v; } catch (e) {}
      u.rate = slow ? 0.7 : 0.92;
      u.onstart = () => { started = true; };
      if (i === chunks.length - 1) u.onend = finish;
      u.onerror = e => {
        if (token !== ttsToken || e.error === "interrupted" || e.error === "canceled") return;
        if (!started && !retry){ ttsToken++; speak(text, btn, slow, onDone, true); }
        else finish();
      };
      return u;
    });
    ttsKeep.forEach(u => speechSynthesis.speak(u));
    /* 2초 안에 소리가 시작되지 않으면 기기 내장 목소리로 한 번 더 */
    ttsTimers.push(setTimeout(() => {
      if (token !== ttsToken || started || finished) return;
      if (!retry){ speak(text, btn, slow, onDone, true); }
      else { try { speechSynthesis.cancel(); lastCancel = Date.now(); } catch (e) {} finish(); }
    }, 2000));
    /* 끝 신호가 안 와도 예상 시간이 지나면 끝으로 처리 */
    const words = String(text).split(/\s+/).length;
    ttsTimers.push(setTimeout(() => {
      if (token !== ttsToken || finished) return;
      try { speechSynthesis.cancel(); lastCancel = Date.now(); } catch (e) {}
      finish();
    }, 2500 + words * (slow ? 1000 : 700) + 2500));
  };
  /* 방금 다른 말을 멈췄으면 크롬이 소리를 씹지 않도록 잠깐 쉬었다가 */
  if (busy) ttsTimers.push(setTimeout(go, 150)); else go();
}

/* ---------- 말하기 (음성 인식 + 녹음) ---------- */
const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
const hasSTT = !!SR;
const isAndroid = /Android/i.test(navigator.userAgent);
/* 안드로이드 크롬은 음성 인식과 녹음을 동시에 하면 마이크가 충돌하는 경우가 많아서 녹음(다시 듣기)을 꺼 둬요 */
let recorderOK = !isAndroid && "MediaRecorder" in window && !!navigator.mediaDevices?.getUserMedia;

/* listen(handlers) → {stop(), done: Promise<{candidates, audioUrl, error}>}
   handlers.onText(text)  : 말하는 동안 인식된 글자
   handlers.onLevel(0~1)  : 마이크 소리 크기 (녹음이 켜져 있을 때만) */
function listen(handlers = {}){
  let rec, stream, mr, chunks = [], ac, raf, silenceT, maxT, stopped = false;
  const segs = [];          // 확정된 구간: [후보1, 후보2, ...]
  let interim = "", error = null;
  const snapshots = [];     // 말하는 도중의 인식 결과도 채점 후보로 써요 (중간 결과가 더 정확할 때가 있어요)

  let resolveDone;
  const done = new Promise(r => resolveDone = r);

  const cleanupAudio = () => {
    cancelAnimationFrame(raf);
    try { ac && ac.close(); } catch(e){}
    stream && stream.getTracks().forEach(t => t.stop());
  };

  const finish = async () => {
    clearTimeout(silenceT); clearTimeout(maxT);
    let audioUrl = null;
    if (mr && mr.state !== "inactive"){
      await new Promise(r => { mr.onstop = r; mr.stop(); });
    }
    if (chunks.length) audioUrl = URL.createObjectURL(new Blob(chunks, {type: mr.mimeType || "audio/webm"}));
    cleanupAudio();
    const finals = segs.filter(Boolean);
    let candidates = [];
    if (finals.length){
      const K = Math.max(...finals.map(s => s.length));
      for (let k = 0; k < K; k++) candidates.push(finals.map(s => s[k] ?? s[0]).join(" "));
      if (interim) candidates = candidates.map(c => c + " " + interim);
    } else if (interim) candidates = [interim];
    candidates.push(...snapshots.slice(-4));
    resolveDone({candidates, audioUrl, error});
  };

  const stop = () => {
    if (stopped) return; stopped = true;
    try { rec.stop(); } catch(e){ finish(); }
  };

  const startRecognition = () => {
    rec = new SR();
    rec.lang = "en-US";
    rec.continuous = true;
    rec.interimResults = true;
    rec.maxAlternatives = 5;
    rec.onresult = e => {
      interim = "";
      for (let i = e.resultIndex; i < e.results.length; i++){
        const r = e.results[i];
        if (r.isFinal) segs[i] = Array.from(r).map(a => a.transcript.trim());
        else interim += r[0].transcript;
      }
      const full = (segs.filter(Boolean).map(s => s[0]).join(" ") + " " + interim).trim();
      if (full && snapshots[snapshots.length - 1] !== full) snapshots.push(full);
      handlers.onText && handlers.onText(full);
      clearTimeout(silenceT);
      silenceT = setTimeout(stop, 1800);     // 말이 1.8초 멈추면 자동 종료
    };
    rec.onerror = e => { error = e.error; };
    rec.onend = finish;
    rec.start();
    maxT = setTimeout(stop, 20000);          // 최대 20초
    silenceT = setTimeout(stop, 7000);       // 7초 동안 아무 말이 없으면 종료
  };

  (async () => {
    if (recorderOK){
      try {
        stream = await navigator.mediaDevices.getUserMedia({audio: {echoCancellation: true, noiseSuppression: true}});
        mr = new MediaRecorder(stream);
        mr.ondataavailable = e => e.data.size && chunks.push(e.data);
        mr.start();
        if (handlers.onLevel){
          ac = new (window.AudioContext || window.webkitAudioContext)();
          const an = ac.createAnalyser(); an.fftSize = 512;
          ac.createMediaStreamSource(stream).connect(an);
          const buf = new Uint8Array(an.fftSize);
          const tick = () => {
            an.getByteTimeDomainData(buf);
            let sum = 0; for (const b of buf){ const x = (b - 128) / 128; sum += x * x; }
            handlers.onLevel(Math.min(1, Math.sqrt(sum / buf.length) * 4));
            raf = requestAnimationFrame(tick);
          };
          tick();
        }
      } catch(e){
        if (e && (e.name === "NotAllowedError" || e.name === "SecurityError")){ error = "not-allowed"; resolveDone({candidates: [], audioUrl: null, error}); return; }
        recorderOK = false; stream = null; mr = null;
      }
    }
    if (stopped){ finish(); return; }
    try { startRecognition(); }
    catch(e){ error = "start-failed"; finish(); }
  })();

  return {stop, done};
}
