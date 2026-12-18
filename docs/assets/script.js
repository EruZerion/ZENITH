/* ============================================================
   ZENITH · Landing (neubrutalist)
   Interaksi: ticker angka, chat hero beranimasi, tab bot,
   minigame dadu, salin perintah.
   ============================================================ */

(function () {
  'use strict';

  const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const $ = (s, r = document) => r.querySelector(s);
  const $$ = (s, r = document) => Array.from(r.querySelectorAll(s));

  /* ---------- 1. Ticker angka ---------- */
  function animate(el, to, suffix = '') {
    const dur = 1000;
    const start = performance.now();
    (function step(now) {
      const t = Math.min(1, (now - start) / dur);
      const eased = 1 - Math.pow(1 - t, 3);
      el.textContent = Math.round(to * eased) + suffix;
      if (t < 1) requestAnimationFrame(step);
    })(start);
  }
  $$('.ticker').forEach((el) => animate(el, Number(el.dataset.to || 0), el.dataset.suffix || ''));

  /* ---------- 2. Chat hero beranimasi ---------- */
  const chatEl = $('#heroChat');
  const script = [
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
      const m = script[idx % script.length];
      const div = document.createElement('div');
      div.className = 'msg ' + m.who;
      div.innerHTML = m.text;
      chatEl.appendChild(div);
      while (chatEl.children.length > 5) chatEl.removeChild(chatEl.firstChild);
      idx++;
    };
    if (reduceMotion) {
      script.slice(0, 4).forEach((m) => {
        const div = document.createElement('div');
        div.className = 'msg ' + m.who;
        div.style.opacity = '1';
        div.style.transform = 'none';
        div.innerHTML = m.text;
        chatEl.appendChild(div);
      });
    } else {
      tick();
      setInterval(tick, 1700);
    }
  }

  /* ---------- 3. Tab bot ---------- */
  $$('.tab').forEach((tab) => {
    tab.addEventListener('click', () => {
      $$('.tab').forEach((t) => t.classList.toggle('active', t === tab));
      $$('.panel-card').forEach((p) => p.classList.toggle('active', p.id === 'panel-' + tab.dataset.tab));
    });
  });

  /* ---------- 4. Minigame dadu ---------- */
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
    resultEl.textContent = 'TEBAKAN: ' + btn.textContent.replace(/\s+/g, ' ').trim().toUpperCase();
    resultEl.className = 'arcade-result';
  });

  const menang = (total) => {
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
    resultEl.textContent = 'MENGGOCOK…';
    resultEl.className = 'arcade-result';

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
        const win = menang(total);
        tries++;
        score = Math.max(0, score + (win ? 10 : -5));

        resultEl.textContent = `${a} + ${b} = ${total} → ${win ? 'MENANG! 🎉' : 'BELUM BERUNTUNG 😿'}`;
        resultEl.className = 'arcade-result ' + (win ? 'win' : 'lose');
        scoreEl.textContent = String(score);
        triesEl.textContent = String(tries);
        rolling = false;
        rollBtn.disabled = false;
      }
    }, 80);
  });

  /* ---------- 5. Salin perintah clone ---------- */
  $('#copyCmd')?.addEventListener('click', async (e) => {
    const btn = e.currentTarget;
    try {
      await navigator.clipboard.writeText(btn.dataset.cmd);
      btn.textContent = 'TERSALIN! ✓';
    } catch (err) {
      btn.textContent = 'GAGAL MENYALIN';
    }
    setTimeout(() => (btn.textContent = 'SALIN PERINTAH CLONE ⧉'), 1800);
  });

  /* ---------- 6. Tahun ---------- */
  const year = $('#year');
  if (year) year.textContent = String(new Date().getFullYear());
})();
