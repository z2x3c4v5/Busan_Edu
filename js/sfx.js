/* ---------- 효과음 (모션그래픽 느낌) ----------
   파일 없이 Web Audio로 그때그때 만들어요.
   녹음 중에는 절대 소리를 내지 않아요 (AI가 효과음을 말소리로 착각하지 않게). */
const SFX = (() => {
  let ac = null, master = null, noiseBuf = null;
  let on = true;
  try { on = localStorage.getItem("seon-sfx") !== "0"; } catch (e) {}
  let blocked = () => false;          // app.js가 "지금 녹음 중?"을 알려 줘요

  function ctx(){
    if (!ac){
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return null;
      ac = new AC();
      master = ac.createGain(); master.gain.value = .55;
      const comp = ac.createDynamicsCompressor();
      master.connect(comp).connect(ac.destination);
      noiseBuf = ac.createBuffer(1, ac.sampleRate, ac.sampleRate);
      const d = noiseBuf.getChannelData(0);
      for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    }
    if (ac.state === "suspended") ac.resume();
    return ac;
  }
  const ok = () => on && !blocked() && ctx();

  /* 기본 재료: 음 하나 */
  function tone(f, {t = 0, dur = .12, type = "sine", vol = .25, slide = 0, attack = .005} = {}){
    const now = ac.currentTime + t, o = ac.createOscillator(), g = ac.createGain();
    o.type = type; o.frequency.setValueAtTime(f, now);
    if (slide) o.frequency.exponentialRampToValueAtTime(Math.max(30, f * slide), now + dur);
    g.gain.setValueAtTime(.0001, now);
    g.gain.exponentialRampToValueAtTime(vol, now + attack);
    g.gain.exponentialRampToValueAtTime(.0001, now + dur);
    o.connect(g).connect(master); o.start(now); o.stop(now + dur + .02);
  }
  /* 기본 재료: 바람 소리(노이즈) */
  function noise({t = 0, dur = .4, vol = .2, from = 400, to = 4000, q = 1.2, type = "bandpass"} = {}){
    const now = ac.currentTime + t, s = ac.createBufferSource(), f = ac.createBiquadFilter(), g = ac.createGain();
    s.buffer = noiseBuf; s.loop = true;
    f.type = type; f.Q.value = q;
    f.frequency.setValueAtTime(from, now); f.frequency.exponentialRampToValueAtTime(to, now + dur);
    g.gain.setValueAtTime(.0001, now);
    g.gain.exponentialRampToValueAtTime(vol, now + dur * .35);
    g.gain.exponentialRampToValueAtTime(.0001, now + dur);
    s.connect(f).connect(g).connect(master); s.start(now); s.stop(now + dur + .02);
  }

  const P = {
    /* 화면이 슬라이드로 넘어갈 때: 휙~ + 반짝 */
    whoosh(){ noise({dur: .45, vol: .22, from: 300, to: 5000, q: .9}); tone(1320, {t: .22, dur: .25, vol: .06, type: "sine"}); tone(1980, {t: .28, dur: .25, vol: .04}); },
    /* 뒤로 갈 때: 반대 방향 휙 */
    back(){ noise({dur: .35, vol: .18, from: 4000, to: 350, q: .9}); },
    /* 버튼 누를 때: 뽁 */
    pop(){ tone(520, {dur: .09, vol: .22, type: "sine", slide: 2.2}); },
    /* 문장 고를 때: 띠링 (위로) */
    select(n = 0){ const b = 660 * Math.pow(1.12246, n * 2); tone(b, {dur: .1, vol: .2, type: "triangle"}); tone(b * 1.5, {t: .07, dur: .16, vol: .16, type: "triangle"}); },
    /* 문장 뺄 때: 띠룽 (아래로) */
    deselect(){ tone(700, {dur: .14, vol: .15, type: "triangle", slide: .6}); },
    /* 더 못 고를 때: 뿌우 */
    nope(){ tone(180, {dur: .18, vol: .18, type: "square"}); tone(150, {t: .12, dur: .2, vol: .15, type: "square"}); },
    /* 룰렛 똑딱 */
    tick(i = 0){ tone(660 + (i % 4) * 110, {dur: .05, vol: .14, type: "triangle"}); noise({dur: .03, vol: .05, from: 3000, to: 3000, q: 4}); },
    /* 당첨! 펑 + 팡파레 */
    boom(){
      tone(140, {dur: .5, vol: .45, type: "sine", slide: .3, attack: .002});
      noise({dur: .6, vol: .35, from: 2500, to: 200, q: .6, type: "lowpass"});
      [523, 659, 784, 1047].forEach((f, i) => tone(f, {t: .12 + i * .1, dur: .3, vol: .16, type: "triangle"}));
      tone(1568, {t: .55, dur: .6, vol: .1, type: "sine"});
      sparkle(.5);
    },
    /* 고르기 끝! 짧은 팡파레 */
    fanfare(){ [523, 659, 784, 1047].forEach((f, i) => tone(f, {t: i * .09, dur: .26, vol: .17, type: "triangle"})); sparkle(.35); },
    /* "이제 네 차례!" 띵동 (녹음 시작 전에 끝나요) */
    cue(){ tone(880, {dur: .18, vol: .2}); tone(1320, {t: .14, dur: .28, vol: .18}); },
    /* 점수 올라갈 때 */
    rise(){ tone(300, {dur: .8, vol: .07, type: "sawtooth", slide: 3.5, attack: .05}); noise({dur: .8, vol: .06, from: 500, to: 6000, q: 2}); },
    /* 별 하나씩: 딩 딩 딩 */
    star(i = 0){ const f = [988, 1319, 1760][i] || 1760; tone(f, {dur: .35, vol: .18, type: "sine"}); tone(f * 2, {dur: .2, vol: .05}); },
    /* 결과 화면 */
    win(){ P.boom(); },
    /* 대기 화면 깨울 때 */
    wake(){ tone(392, {dur: .15, vol: .15}); tone(523, {t: .1, dur: .15, vol: .15}); tone(784, {t: .2, dur: .3, vol: .15}); }
  };
  function sparkle(t0 = 0){ for (let i = 0; i < 6; i++) tone(1800 + Math.random() * 1600, {t: t0 + i * .06, dur: .14, vol: .05}); }

  function play(name, ...a){ if (!ok() || !P[name]) return; try { P[name](...a); } catch (e) {} }
  return {
    play,
    get on(){ return on; },
    toggle(){ on = !on; try { localStorage.setItem("seon-sfx", on ? "1" : "0"); } catch (e) {} if (on) play("pop"); return on; },
    setBlocker(fn){ blocked = fn; }
  };
})();
