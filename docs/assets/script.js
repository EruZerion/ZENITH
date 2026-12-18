/* ============================================================
   ZENITH · Landing Page
   Interaksi: kursor glow, ticker, chat hero animasi, tab bot,
   minigame dadu, reveal, salin perintah.
   ============================================================ */

(function () {
  'use strict';

  const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const $ = (s, r = document) => r.querySelector(s);
  const $$ = (s, r = document) => Array.from(r.querySelectorAll(s));

  /* ---------- 1. Kursor glow ---------- */
  const dot = $('#cursorDot');
  if (dot && !reduceMotion) {
    window.addEventListener('mousemove', (e) => {
      dot.style.opacity = '1';
      dot.style.left = e.clientX + 'px';
      dot.style.top = e.clientY + 'px';
    });
  }

  /* ---------- 2. Ticker angka ---------- */
  function animate(el, to, suffix = '') {
    const dur = 1200;
    const start = performance.now();
    (function step(now) {
      const t = Math.min(1, (now - start) / dur);
      const eased = 1 - Math.pow(1 - t, 3);
      el.textContent = Math.round(to * eased) + suffix;
      if (t < 1) requestAnimationFrame(step);
    })(start);
  }

  const tickers = $$('.ticker');
  if ('IntersectionObserver' in window && !reduceMotion) {
    const io = new IntersectionObserver((entries) => {
      entries.forEach((en) => {
        if (!en.isIntersecting) return;
        animate(en.target, Number(en.target.dataset.to || 0), en.target.dataset.suffix || '');
        io.unobserve(en.target);
      });
    }, { threshold: 0.4 });
    tickers.forEach((t) => io.observe(t));
  } else {
    tickers.forEach((t) => (t.textContent = (t.dataset.to || '0') + (t.dataset.suffix || '')));
  }

  /* ---------- 3. Chat hero beranimasi ---------- */
  const chatEl = $('#heroChat');
  const chatScript = [
    { who: 'user', text: '!hunt daora' },
    { who: 'bot', text: '🐉 <strong>Kushala Daora</strong> · 9:51 · HR +120' },
    { who: 'user', text: '!ai tips belajar laravel' },
    { who: 'bot', text: 'Mulai dari CRUD kecil, lalu relasi database…' },
    { who: 'user', text: '!dadu besar' },
    { who: 'bot', text: '🎲 4 + 6 = 10 · BESAR! <span class="ok">+120 koin</span>' },
  ];

  if (chatEl) {
    let idx = 0;
    const tick = () => {
      const msg = chatScript[idx % chatScript.length];
      const div = document.createElement('div');
      div.className = 'msg ' + msg.who;
      div.innerHTML = msg.text;
      chatEl.appendChild(div);
      while (chatEl.children.length > 5) chatEl.removeChild(chatEl.firstChild);
      idx++;
    };
    if (reduceMotion) {
      chatScript.slice(0, 4).forEach((m) => {
        const div = document.createElement('div');
        div.className = 'msg ' + m.who;
        div.style.opacity = '1';
        div.innerHTML = m.text;
        chatEl.appendChild(div);
      });
    } else {
      tick();
      setInterval(tick, 1700);
    }
  }

  /* ---------- 4. Tab bot ---------- */
  $$('.tab').forEach((tab) => {
    tab.addEventListener('click', () => {
      $$('.tab').forEach((t) => t.classList.toggle('active', t === tab));
      $$('.tab-panel').forEach((p) => p.classList.toggle('active', p.id === 'panel-' + tab.dataset.tab));
    });
  });

  /* ---------- 5. Minigame dadu ---------- */
  const FACES = ['⚀', '⚁', '⚂', '⚃', '⚄', '⚅'];
  const die1 = $('#die1');
  const die2 = $('#die2');
  const rollBtn = $('#rollBtn');
  const resultEl = $('#diceResult');
  const scoreEl = $('#diceScore');
  const triesEl = $('#diceTries');
  let bet = null;
  let score = 0;
  let tries = 0;
  let rolling = false;

  $('#betButtons')?.addEventListener('click', (e) => {
    const btn = e.target.closest('button[data-bet]');
    if (!btn || rolling) return;
    bet = btn.dataset.bet;
    $$('#betButtons button').forEach((b) => b.classList.toggle('active', b === btn));
    rollBtn.disabled = false;
    resultEl.textContent = `Tebakanmu: ${btn.textContent}`;
    resultEl.className = 'dice-result';
  });

  const menang = (a, b) => {
    const total = a + b;
    if (bet === 'kecil') return total <= 6;
    if (bet === 'besar') return total >= 7;
    if (bet === 'genap') return total % 2 === 0;
    if (bet === 'ganjil') return total % 2 === 1;
    return false;
  };

  rollBtn?.addEventListener('click', () => {
    if (!bet || rolling) return;
    rolling = true;
    rollBtn.disabled = true;
    die1.classList.add('rolling');
    die2.classList.add('rolling');
    resultEl.textContent = 'Mengocok…';
    resultEl.className = 'dice-result';

    let frames = 0;
    const spin = setInterval(() => {
      die1.textContent = FACES[Math.floor(Math.random() * 6)];
      die2.textContent = FACES[Math.floor(Math.random() * 6)];
      if (++frames > 10) {
        clearInterval(spin);
        const a = Math.floor(Math.random() * 6) + 1;
        const b = Math.floor(Math.random() * 6) + 1;
        die1.textContent = FACES[a - 1];
        die2.textContent = FACES[b - 1];
        die1.classList.remove('rolling');
        die2.classList.remove('rolling');

        const total = a + b;
        const win = menang(a, b);
        tries++;
        score += win ? 10 : -5;
        if (score < 0) score = 0;

        resultEl.textContent = `${a} + ${b} = ${total} → ${win ? 'MENANG! 🎉' : 'belum beruntung 😿'}`;
        resultEl.className = 'dice-result ' + (win ? 'win' : 'lose');
        scoreEl.textContent = String(score);
        triesEl.textContent = String(tries);
        rolling = false;
        rollBtn.disabled = false;
      }
    }, 80);
  });

  /* ---------- 6. Reveal saat scroll ---------- */
  const targets = $$('.section .tab-panel, .section .bento-item, .section .tech, .flow-node, .faq details, .dice-game');
  if ('IntersectionObserver' in window && !reduceMotion) {
    targets.forEach((el) => el.classList.add('reveal'));
    const io = new IntersectionObserver((entries) => {
      entries.forEach((en) => {
        if (!en.isIntersecting) return;
        en.target.classList.add('in');
        io.unobserve(en.target);
      });
    }, { threshold: 0.12 });
    targets.forEach((el) => io.observe(el));
  }

  /* ---------- 7. Salin perintah clone ---------- */
  $('#copyCmd')?.addEventListener('click', async (e) => {
    const btn = e.currentTarget;
    try {
      await navigator.clipboard.writeText(btn.dataset.cmd);
      btn.textContent = 'Tersalin! ✓';
    } catch (err) {
      btn.textContent = 'Gagal menyalin';
    }
    setTimeout(() => (btn.textContent = 'Salin perintah clone ⧉'), 1800);
  });

  /* ---------- 8. Tahun ---------- */
  const year = $('#year');
  if (year) year.textContent = String(new Date().getFullYear());
})();
