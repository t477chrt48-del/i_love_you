/* Love Heart — сердце из признаний в любви на разных языках.
   Чистый JS без библиотек: обложка с подарком, затем сцена с сердцем на <canvas>. */
(() => {
  "use strict";

  /* ── Настройки ──────────────────────────────────────────────────────── */
  const CONFIG = {
    // Фразы «Я тебя люблю» на разных языках. Можно менять и дополнять.
    phrases: [
      "I love you",
      "Səni sevirəm",
      "Te amo",
      "Je t'aime",
      "Ich liebe dich",
      "Ti amo",
      "Ik hou van jou",
      "Eu te amo",
      "愛してる",
      "사랑해",
      "Të dua",
      "Te iubesc",
      "Kocham cię",
      "Jag älskar dig",
      "Miluji tě",
      "Σ' αγαπώ",
      "Anh yêu em",
      "Aku cinta kamu",
      "Я тебя люблю",
      "我愛你",
      "मैं तुमसे प्यार करता हूँ",
      "ฉันรักเธอ",
      "أحبك",
      "Seni seviyorum",
      "Я тебе кохаю",
      "Я цябе кахаю",
      "Би чамд хайртай",
      "Volim te",
    ],
    bright: [255, 72, 92], // цвет слов (RGB)
    deep: [255, 45, 80], // цвет свечения и ореола (RGB)
    rows: 24, // сколько строк слов укладывается по высоте сердца
    revealSeconds: 9, // за сколько секунд слова проявляются
    beatSeconds: 1.5, // период сердцебиения
    seed: 20260214,
    fontStack:
      '"Segoe UI", "SF Pro Display", "Helvetica Neue", "Noto Sans", "Nirmala UI", "Leelawadee UI", "Thonburi", "Yu Gothic UI", "Hiragino Sans", "Malgun Gothic", "Microsoft YaHei", "PingFang SC", "Geeza Pro", "Tahoma", Arial, sans-serif',
  };

  /* ── Геометрия сердца ───────────────────────────────────────────────── */

  // Классическая параметрическая кривая сердца, приведённая к высоте 2
  // (координаты экранные: y растёт вниз, начало координат — в центре сердца).
  function makeHeartShape(samples) {
    const raw = [];
    let maxX = 0;
    let minY = Infinity;
    let maxY = -Infinity;

    for (let i = 0; i < samples; i++) {
      const t = (i / samples) * Math.PI * 2;
      const s = Math.sin(t);
      const x = 16 * s * s * s;
      const y =
        13 * Math.cos(t) -
        5 * Math.cos(2 * t) -
        2 * Math.cos(3 * t) -
        Math.cos(4 * t);
      raw.push([x, y]);
      maxX = Math.max(maxX, Math.abs(x));
      minY = Math.min(minY, y);
      maxY = Math.max(maxY, y);
    }

    const midY = (maxY + minY) / 2;
    const k = 2 / (maxY - minY);
    const pts = raw.map(([x, y]) => [x * k, -(y - midY) * k]);
    return { pts, aspect: maxX * k }; // aspect = ширина / высота
  }

  const HEART = makeHeartShape(720);

  // Горизонтальные отрезки сердца на высоте y (y в единицах от -1 до 1).
  function spansAt(pts, y) {
    const xs = [];
    for (let i = 0; i < pts.length; i++) {
      const a = pts[i];
      const b = pts[(i + 1) % pts.length];
      if ((a[1] <= y) !== (b[1] <= y)) {
        xs.push(a[0] + ((y - a[1]) * (b[0] - a[0])) / (b[1] - a[1]));
      }
    }
    xs.sort((m, n) => m - n);
    const spans = [];
    for (let i = 0; i + 1 < xs.length; i += 2) {
      spans.push([xs[i], xs[i + 1]]);
    }
    return spans;
  }

  /* ── Вспомогательные функции ────────────────────────────────────────── */

  function mulberry32(seed) {
    let a = seed >>> 0;
    return () => {
      a = (a + 0x6d2b79f5) | 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
  const smooth = (v) => {
    const t = clamp(v, 0, 1);
    return t * t * (3 - 2 * t);
  };
  const easeOut = (v) => 1 - Math.pow(1 - clamp(v, 0, 1), 3);

  // Двойной удар сердца: phase от 0 до 1.
  function thump(phase) {
    const a = Math.exp(-Math.pow((phase - 0.06) / 0.05, 2));
    const b = 0.5 * Math.exp(-Math.pow((phase - 0.27) / 0.075, 2));
    return Math.min(1, a + b);
  }

  /* ── DOM и состояние ────────────────────────────────────────────────── */

  const canvas = document.getElementById("heartCanvas");
  const button = document.getElementById("heartButton");
  const hint = document.getElementById("hint");
  const cover = document.getElementById("cover");
  const scene = document.getElementById("scene");
  const openGiftBtn = document.getElementById("openGift");
  const backButton = document.getElementById("backButton");
  if (!canvas || !button || !cover || !scene || !openGiftBtn) return;

  const ctx = canvas.getContext("2d");
  const motionQuery = window.matchMedia("(prefers-reduced-motion: reduce)");
  const reduced = () => motionQuery.matches;

  let W = 0;
  let H = 0;
  let dpr = 1;
  let fs = 16; // базовый размер шрифта
  let cx = 0;
  let cy = 0;
  let heartH = 100;
  let haloR = 100;
  let words = [];
  let layoutCount = 0;

  let opened = false; // подарок открыт, сцена с сердцем активна
  let opening = false; // идёт короткая анимация открытия крышки
  let heartStarted = false; // пользователь нажал в сцене — сердце начало собираться
  let rafId = 0;
  let running = false;
  let startMs = 0; // старт сборки сердца: задаётся в момент нажатия в сцене
  let lastMs = 0;
  let pausedAt = 0;
  let beatBoost = 0;
  let ringList = [];
  let openTimers = [];

  /* ── Раскладка слов по сердцу ───────────────────────────────────────── */

  function setup() {
    W = window.innerWidth;
    H = window.innerHeight;
    dpr = Math.min(window.devicePixelRatio || 1, 2);

    canvas.width = Math.round(W * dpr);
    canvas.height = Math.round(H * dpr);

    layoutCount++;
    const rng = mulberry32(CONFIG.seed + layoutCount * 7919);

    // Мобильная раскладка: на портретном телефоне сердце шире и выше,
    // в альбомной ориентации — вписано в невысокий экран.
    const portraitPhone = W < 720 && H >= W;
    const shortLandscape = H < 540 && W > H;
    let maxH, maxW, cyRatio;
    if (shortLandscape) {
      maxW = W * 0.82;
      maxH = H * 0.84;
      cyRatio = 0.5;
    } else if (portraitPhone) {
      maxW = W * 0.95;
      maxH = H * 0.64;
      cyRatio = 0.455;
    } else {
      maxW = W * 0.88;
      maxH = H * 0.82;
      cyRatio = 0.47;
    }
    heartH = Math.min(maxH, maxW / HEART.aspect);
    cx = W / 2;
    cy = H * cyRatio;

    // На маленьких экранах уменьшаем число строк, чтобы шрифт не стал слишком мелким.
    let rows = CONFIG.rows;
    fs = clamp(heartH / rows / 1.55, 8.5, 30);
    const fitRows = Math.floor(heartH / (fs * 1.55));
    if (fitRows < rows) {
      rows = Math.max(8, fitRows);
      fs = clamp(heartH / rows / 1.55, 8.5, 30);
    }

    // Ширину фраз меряем один раз в единицах размера шрифта.
    ctx.font = `700 100px ${CONFIG.fontStack}`;
    const widths = new Map();
    for (const p of CONFIG.phrases) {
      widths.set(p, ctx.measureText(p).width / 100);
    }

    const halfH = heartH / 2; // единица координат сердца в пикселях
    const edgePad = fs * 0.42;
    const gapBase = fs * 0.62;

    let bag = [];
    let prev = "";
    const pick = () => {
      if (!bag.length) {
        bag = CONFIG.phrases.slice();
        for (let i = bag.length - 1; i > 0; i--) {
          const j = Math.floor(rng() * (i + 1));
          const tmp = bag[i];
          bag[i] = bag[j];
          bag[j] = tmp;
        }
      }
      let p = bag.pop();
      if (p === prev && bag.length) {
        const q = bag.pop();
        bag.push(p);
        p = q;
      }
      prev = p;
      return p;
    };

    // Спрайты: каждая фраза один раз рисуется на маленьком canvas вместе
    // со своим свечением. Дальше слова просто штампуются на главный холст —
    // это быстро и одинаково работает во всех браузерах (без ctx.filter).
    const spriteMap = new Map();
    const glowPad = fs * 0.9;
    const lineH = fs * 1.5;
    const spriteScale = Math.max(1, dpr);
    const makeSprite = (text) => {
      const cssW = Math.ceil(widths.get(text) * fs) + glowPad * 2;
      const cssH = Math.ceil(lineH) + glowPad * 2;
      const sc = document.createElement("canvas");
      sc.width = Math.max(1, Math.round(cssW * spriteScale));
      sc.height = Math.max(1, Math.round(cssH * spriteScale));
      const g = sc.getContext("2d");
      g.scale(spriteScale, spriteScale);
      g.font = `700 ${fs}px ${CONFIG.fontStack}`;
      g.textAlign = "left";
      g.textBaseline = "middle";
      g.fillStyle = `rgb(${BRIGHT})`;
      g.shadowColor = `rgba(${DEEP},0.85)`;
      g.shadowBlur = fs * 0.55;
      g.fillText(text, glowPad, glowPad + lineH / 2);
      return { canvas: sc, w: cssW, h: cssH, pad: glowPad, textY: glowPad + lineH / 2 };
    };
    const getSprite = (text) => {
      let sp = spriteMap.get(text);
      if (!sp) {
        sp = makeSprite(text);
        spriteMap.set(text, sp);
      }
      return sp;
    };

    words = [];

    for (let row = 0; row < rows; row++) {
      const yUnit = -1 + ((row + 0.5) / rows) * 2;
      const y = cy + yUnit * halfH;
      const rowFromBottom = (rows - 1 - row) / (rows - 1);

      for (const [ua, ub] of spansAt(HEART.pts, clamp(yUnit, -0.999, 0.999))) {
        const left = cx + ua * halfH + edgePad;
        const right = cx + ub * halfH - edgePad;
        const spanW = right - left;
        if (spanW < fs * 1.25) continue;

        const picked = [];
        let used = 0;
        let tries = 0;
        while (picked.length < 40) {
          const text = pick();
          const w = widths.get(text) * fs;
          const extra = picked.length ? gapBase : 0;
          if (used + extra + w > spanW) {
            // Для узкой строки пробуем подобрать фразу покороче.
            if (picked.length === 0 && ++tries < 14) continue;
            break;
          }
          picked.push({ text, w });
          used += extra + w;
        }
        if (!picked.length) continue;

        const wordsW = picked.reduce((s, item) => s + item.w, 0);
        const gaps = picked.length - 1;
        const gap = gaps > 0 ? Math.min(gapBase * 1.9, (spanW - wordsW) / gaps) : 0;
        const total = wordsW + gap * gaps;
        let x = left + (spanW - total) / 2;

        for (const item of picked) {
          words.push({
            text: item.text,
            sprite: getSprite(item.text),
            x,
            y,
            appear:
              0.25 + (rowFromBottom * 0.5 + rng() * 0.5) * CONFIG.revealSeconds,
            speedA: 0.55 + rng() * 0.75,
            speedB: 0.4 + rng() * 0.8,
            phaseA: rng() * Math.PI * 2,
            phaseB: rng() * Math.PI * 2,
          });
          x += item.w + gap;
        }
      }
    }

    haloR = heartH * 0.62;
  }

  /* ── Отрисовка ──────────────────────────────────────────────────────── */

  const BRIGHT = CONFIG.bright.join(",");
  const DEEP = CONFIG.deep.join(",");

  function render(t, nowMs) {
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, W, H);

    const still = reduced();

    // Масштаб: плавное появление + сердцебиение + отклик на нажатие.
    const intro = still ? 1 : easeOut(t / 2.2);
    const phase = (t % CONFIG.beatSeconds) / CONFIG.beatSeconds;
    const beat = still ? 0 : thump(phase);
    const scale =
      (0.92 + 0.08 * intro) * (1 + 0.022 * beat + 0.07 * beatBoost);

    // Ореол позади сердца.
    const glowAlpha = still
      ? 0.07
      : 0.055 + 0.05 * beat + 0.09 * Math.min(1, beatBoost);
    const halo = ctx.createRadialGradient(cx, cy, 0, cx, cy, haloR * scale);
    halo.addColorStop(0, `rgba(${DEEP},${glowAlpha.toFixed(3)})`);
    halo.addColorStop(0.55, `rgba(${DEEP},${(glowAlpha * 0.35).toFixed(3)})`);
    halo.addColorStop(1, `rgba(${DEEP},0)`);
    ctx.fillStyle = halo;
    ctx.fillRect(0, 0, W, H);

    // Круги-волны после нажатия.
    if (!still && ringList.length) {
      const nowS = nowMs / 1000;
      ringList = ringList.filter((r) => nowS - r.t0 < 1.0);
      for (const r of ringList) {
        const p = (nowS - r.t0) / 1.0;
        ctx.beginPath();
        ctx.arc(cx, cy, heartH * (0.18 + 0.55 * easeOut(p)), 0, Math.PI * 2);
        ctx.strokeStyle = `rgba(${BRIGHT},${(0.28 * Math.pow(1 - p, 2)).toFixed(3)})`;
        ctx.lineWidth = 1.2 + 1.6 * (1 - p);
        ctx.stroke();
      }
    }

    // Слова: готовые спрайты (фраза + свечение) складываются аддитивно.
    // Никаких canvas-фильтров и рисования холста на себя — без белых артефактов.
    ctx.globalCompositeOperation = "lighter";
    for (const w of words) {
      let shown = 1;
      if (!still) {
        shown = smooth((t - w.appear) / 0.8);
        if (shown <= 0) continue;
      }

      // Мерцание: слова то разгораются, то притухают.
      const n =
        0.5 +
        0.3 * Math.sin(t * w.speedA + w.phaseA) +
        0.2 * Math.sin(t * 1.6 * w.speedB + w.phaseB);
      const wave = still ? 1 : smooth((n - 0.12) / 0.6);
      const level = 0.34 + 0.66 * wave;

      const sp = w.sprite;
      if (!sp) continue;
      ctx.globalAlpha = shown * level;
      ctx.drawImage(
        sp.canvas,
        cx + (w.x - cx) * scale - sp.pad * scale,
        cy + (w.y - cy) * scale - sp.textY * scale,
        sp.w * scale,
        sp.h * scale
      );
    }
    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = "source-over";
  }

  /* ── Цикл анимации ──────────────────────────────────────────────────── */

  function loop(now) {
    if (!running) return;
    const dt = lastMs ? Math.min(0.05, (now - lastMs) / 1000) : 0;
    lastMs = now;
    beatBoost *= Math.exp(-dt * 4.2);
    if (beatBoost < 0.001) beatBoost = 0;

    render((now - startMs) / 1000, now);
    rafId = requestAnimationFrame(loop);
  }

  function play() {
    if (running || reduced() || !opened || !heartStarted) return;
    running = true;
    const now = performance.now();
    if (!startMs) startMs = now;
    if (pausedAt) {
      startMs += now - pausedAt;
      pausedAt = 0;
    }
    lastMs = now;
    rafId = requestAnimationFrame(loop);
  }

  function stop() {
    if (!running) return;
    running = false;
    pausedAt = performance.now();
    cancelAnimationFrame(rafId);
  }

  function applyMotionPreference() {
    if (reduced()) {
      stop();
      beatBoost = 0;
      ringList = [];
      if (opened && heartStarted) render(60, performance.now());
    } else if (opened && heartStarted) {
      play();
    }
  }

  /* ── Обложка: открыть подарок / вернуться ───────────────────────────── */

  // Первое нажатие в сцене: запускаем сборку сердца и сердцебиение.
  function beginHeart() {
    if (heartStarted) return;
    heartStarted = true;
    scene.classList.remove("is-waiting");
    button.setAttribute("aria-label", "Заставить сердце биться сильнее");
    startMs = 0;
    lastMs = 0;
    pausedAt = 0;
    beatBoost = 0;
    ringList = [];
    if (hint) hint.classList.remove("is-hidden");
    setup(); // свежая раскладка слов на каждое открытие
    if (reduced()) render(60, performance.now());
    else play();
  }

  function openGiftPage() {
    if (opened || opening) return;
    opening = true;
    cover.classList.add("is-opening");

    // Крышка подпрыгивает, обложка растворяется — сцена ждёт нажатия.
    const lead = reduced() ? 0 : 620;
    openTimers.push(
      window.setTimeout(() => {
        opening = false;
        opened = true;
        heartStarted = false;
        cover.classList.add("is-leaving");
        cover.setAttribute("aria-hidden", "true");
        scene.classList.add("is-visible", "is-waiting");
        scene.setAttribute("aria-hidden", "false");
        if (hint) hint.classList.add("is-hidden");
        button.setAttribute("aria-label", "Нажми, чтобы сердце забилось");
        // Пока ничего не собирается: держим холст пустым.
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        ctx.clearRect(0, 0, W, H);
        button.focus({ preventScroll: true });
      }, lead)
    );
  }

  function closeGift() {
    if (!opened) return;
    openTimers.forEach((id) => window.clearTimeout(id));
    openTimers = [];
    opened = false;
    opening = false;
    heartStarted = false;
    stop();
    startMs = 0;
    lastMs = 0;
    pausedAt = 0;
    beatBoost = 0;
    ringList = [];
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, W, H);
    scene.classList.remove("is-visible", "is-waiting");
    scene.setAttribute("aria-hidden", "true");
    if (hint) hint.classList.add("is-hidden");
    button.setAttribute("aria-label", "Нажми, чтобы сердце забилось");
    cover.classList.remove("is-opening", "is-leaving");
    cover.removeAttribute("aria-hidden");
    if (openGiftBtn) openGiftBtn.focus({ preventScroll: true });
  }

  /* ── События ────────────────────────────────────────────────────────── */

  // Первое нажатие запускает сердце, следующие — усиливают сердцебиение.
  function trigger() {
    if (!opened || opening) return;
    if (!heartStarted) {
      beginHeart();
      return;
    }
    if (hint) hint.classList.add("is-hidden");
    if (reduced()) return;
    beatBoost = Math.min(1.4, beatBoost + 1);
    ringList.push({ t0: performance.now() / 1000 });
    play();
  }

  openGiftBtn.addEventListener("click", (e) => {
    e.stopPropagation(); // этот клик открывает подарок, но не запускает сердце
    openGiftPage();
  });
  if (backButton) backButton.addEventListener("click", closeGift);
  button.addEventListener("click", trigger);

  // После открытия подарка первый клик в любом месте страницы запускает сердце.
  document.addEventListener("click", () => {
    if (!opened || opening || heartStarted) return;
    trigger();
  });

  // Долгое нажатие на телефоне не должно открывать контекстное меню.
  [openGiftBtn, button, backButton].forEach((el) => {
    if (el) el.addEventListener("contextmenu", (e) => e.preventDefault());
  });

  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape") {
      if (opened) closeGift();
      return;
    }
    if (e.key !== " " && e.key !== "Enter") return;

    if (!opened) {
      if (opening || document.activeElement === openGiftBtn) return; // кнопка сработает сама
      e.preventDefault();
      openGiftPage();
      return;
    }
    if (opening) return;
    if (document.activeElement === button || document.activeElement === backButton) return;
    e.preventDefault();
    trigger();
  });

  document.addEventListener("visibilitychange", () => {
    if (document.hidden) stop();
    else if (opened && heartStarted && !reduced()) play();
  });

  // Пересчёт при повороте экрана и смене видимой области на мобильных.
  let resizeTimer = 0;
  function scheduleResize() {
    clearTimeout(resizeTimer);
    resizeTimer = setTimeout(() => {
      setup();
      if (opened && heartStarted && reduced()) render(60, performance.now());
    }, 140);
  }
  window.addEventListener("resize", scheduleResize);
  window.addEventListener("orientationchange", scheduleResize);
  if (window.visualViewport) {
    window.visualViewport.addEventListener("resize", scheduleResize);
  }

  if (motionQuery.addEventListener) {
    motionQuery.addEventListener("change", applyMotionPreference);
  } else if (motionQuery.addListener) {
    motionQuery.addListener(applyMotionPreference);
  }

  /* ── Старт: показываем обложку, сердце ждёт нажатия ─────────────────── */

  setup();

  if (document.fonts && document.fonts.ready) {
    document.fonts.ready.then(() => {
      setup();
      if (opened && heartStarted && reduced()) render(60, performance.now());
    });
  }
})();
