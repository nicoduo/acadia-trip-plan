/* Expediente Pancho — cliente. Vanilla JS, sin build. */
(() => {
  'use strict';

  const AVATARS = ['🙂', '😎', '🥸', '🤠', '🧐', '🤡', '👻', '🐶', '🐱', '🦊', '🐸', '🐙', '🦄', '🍕', '🍺', '🔥', '⚽', '🎸', '🚀', '🌮', '🦖', '👑', '🎩', '💃'];
  const LS = { token: 'pt.token', host: 'pt.host', tab: 'pt.tab' };

  const $app = document.getElementById('app');
  const $toast = document.getElementById('toast');

  const S = {
    view: null,
    token: localStorage.getItem(LS.token) || '',
    hostKey: localStorage.getItem(LS.host) || '',
    tab: localStorage.getItem(LS.tab) || 'game',
    joinMode: 'new',
    avatar: AVATARS[Math.floor(Math.random() * AVATARS.length)],
    drafts: {},
    judgeSel: new Set(),
    judgeQ: null,
    busy: false,
    online: true,
    lastRevealKey: null,
    es: null,
  };

  // URL ?host=KEY guarda la llave y la saca de la barra.
  const params = new URLSearchParams(location.search);
  if (params.get('host')) {
    S.hostKey = params.get('host');
    localStorage.setItem(LS.host, S.hostKey);
    history.replaceState(null, '', location.pathname);
  }

  // ------------------------------------------------------------------ utils
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const groom = () => (S.view && S.view.settings.groomName) || 'Pancho';
  const me = () => S.view && S.view.me;
  const isHost = () => !!(S.view && S.view.isHost);
  const amPancho = () => !!(me() && me().isPancho);

  let toastTimer = null;
  function toast(msg, isErr) {
    $toast.textContent = msg;
    $toast.className = 'toast show' + (isErr ? ' err' : '');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => ($toast.className = 'toast'), 2600);
  }

  function headers() {
    const h = { 'Content-Type': 'application/json' };
    if (S.token) h['X-Player-Token'] = S.token;
    if (S.hostKey) h['X-Host-Key'] = S.hostKey;
    return h;
  }

  async function api(name, body) {
    if (S.busy) return null;
    S.busy = true;
    try {
      const res = await fetch('/api/' + name, { method: 'POST', headers: headers(), body: JSON.stringify(body || {}) });
      const data = await res.json().catch(() => ({ ok: false, error: 'Respuesta inválida.' }));
      if (!res.ok || !data.ok) {
        toast(data.error || 'Algo falló.', true);
        if (res.status === 401 && S.token) {
          // Token inválido (p. ej. el anfitrión borró todo): volver al ingreso.
          S.token = '';
          localStorage.removeItem(LS.token);
          await refresh();
        }
        return null;
      }
      if (data.token) {
        S.token = data.token;
        localStorage.setItem(LS.token, S.token);
      }
      if (data.view) setView(data.view);
      return data;
    } catch (err) {
      toast('Sin conexión. Reintentá.', true);
      return null;
    } finally {
      S.busy = false;
    }
  }

  let refreshSeq = 0;
  async function refresh() {
    const seq = ++refreshSeq;
    const tokenUsed = S.token;
    try {
      const res = await fetch('/api/state', { headers: headers(), cache: 'no-store' });
      if (!res.ok) throw new Error('bad');
      const view = await res.json();
      setOnline(true);
      // Ignorar respuestas viejas: si cambió el token (p. ej. recién entraste) o ya hay un pedido más nuevo.
      if (tokenUsed !== S.token || seq !== refreshSeq) return;
      setView(view);
    } catch (_) {
      setOnline(false);
    }
  }

  function setOnline(v) {
    if (S.online === v) return;
    S.online = v;
    const el = document.querySelector('.offline');
    if (el) el.classList.toggle('show', !v);
  }

  function setView(view) {
    if (S.view && view.version < S.view.version) return;
    const prev = S.view;
    S.view = view;
    if (S.token && !view.me) {
      // Perfil borrado por el anfitrión.
      S.token = '';
      localStorage.removeItem(LS.token);
    }
    // Reset de selección al cambiar de pregunta.
    const qid = view.round ? view.round.question.id : null;
    if (qid !== S.judgeQ) {
      S.judgeQ = qid;
      S.judgeSel = new Set();
    }
    if (view.round && view.round.status === 'reveal') {
      const key = qid + ':reveal';
      if (S.lastRevealKey !== key) {
        S.lastRevealKey = key;
        const mine = me() && view.round.results.some((r) => r.correct && r.players.some((p) => p.id === me().id));
        if (mine && navigator.vibrate) navigator.vibrate([40, 60, 40]);
      }
    }
    if (prev && prev.phase !== view.phase && S.tab !== 'host') S.tab = 'game';
    render();
  }

  // ------------------------------------------------------------- tiempo real
  function connect() {
    if (S.es) S.es.close();
    const url = '/api/events' + (S.token ? '?token=' + encodeURIComponent(S.token) : '');
    const es = new EventSource(url);
    S.es = es;
    es.addEventListener('tick', (e) => {
      setOnline(true);
      const v = Number(e.data);
      if (!S.view || v !== S.view.version) refresh();
    });
    es.onerror = () => setOnline(false);
  }
  setInterval(() => {
    if (document.visibilityState === 'visible') refresh();
  }, 8000);
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') {
      refresh();
      if (!S.es || S.es.readyState === 2) connect();
    }
  });
  window.addEventListener('online', refresh);
  window.addEventListener('focus', refresh);

  // ---------------------------------------------------------------- render
  function render() {
    const active = document.activeElement;
    const keep = active && active.id && (active.tagName === 'INPUT' || active.tagName === 'TEXTAREA')
      ? { id: active.id, start: active.selectionStart, end: active.selectionEnd }
      : null;

    const v = S.view;
    let html = '<div class="offline' + (S.online ? '' : ' show') + '">Sin conexión… reintentando</div>';
    if (!v) {
      html += masthead() + '<div class="folder" data-tab="cargando"><p class="waiting"><span class="spin"></span>Abriendo el expediente…</p></div>';
    } else if (!v.me) {
      html += masthead() + screenJoin();
    } else {
      html += masthead();
      if (S.tab === 'host' && !isHost()) S.tab = 'game';
      if (S.tab === 'game') html += screenGame();
      else if (S.tab === 'scores') html += screenScores();
      else if (S.tab === 'profile') html += screenProfile();
      else if (S.tab === 'host') html += screenHost();
      html += tabbar();
    }
    $app.innerHTML = html;

    if (keep) {
      const el = document.getElementById(keep.id);
      if (el) {
        el.focus({ preventScroll: true });
        try { el.setSelectionRange(keep.start, keep.end); } catch (_) { /* number inputs */ }
      }
    }
  }

  function masthead() {
    const m = me();
    return `<header class="masthead">
      <div class="brand"><span class="kicker">Expediente</span><span class="title">${esc(groom())}</span></div>
      ${m ? `<button class="me" data-act="tab" data-tab="profile"><span class="avatar">${esc(m.avatar)}</span><span class="name">${esc(m.name)}</span></button>` : ''}
    </header>`;
  }

  function phaseStrip() {
    const v = S.view;
    const steps = [['lobby', 'Sala'], ['proposing', 'Preguntas'], ['playing', 'Juego'], ['finished', 'Final']];
    const idx = steps.findIndex((s) => s[0] === v.phase);
    return '<div class="phase-strip">' + steps.map((s, i) => `<span class="${i === idx ? 'on' : i < idx ? 'done' : ''}">${s[1]}</span>`).join('') + '</div>';
  }

  function tabbar() {
    const tabs = [['game', 'Juego'], ['scores', 'Puntos'], ['profile', 'Perfil']];
    if (isHost()) tabs.push(['host', 'Anfitrión']);
    const needsMe = S.view.round && S.view.round.status === 'answering' && !amPancho() && !S.view.round.myAnswer;
    return `<nav class="tabbar"><div class="inner">${tabs
      .map(([k, label]) => `<button data-act="tab" data-tab="${k}" class="${S.tab === k ? 'on' : ''}">${label}${k === 'game' && needsMe && S.tab !== 'game' ? '<span class="dot"></span>' : ''}</button>`)
      .join('')}</div></nav>`;
  }

  function playerRow(p, extra) {
    const m = me();
    return `<div class="player${p.active ? '' : ' off'}">
      <span class="avatar">${esc(p.avatar)}</span>
      <span class="pname">${esc(p.name)}${m && m.id === p.id ? ' <span class="tag mono">vos</span>' : ''}${p.isPancho ? `<span class="tag pancho">${esc(groom())}</span>` : ''}${p.active ? '' : '<span class="tag wait">ausente</span>'}</span>
      ${extra || ''}
    </div>`;
  }

  // ------------------------------------------------------------- pantallas
  function screenJoin() {
    const isNew = S.joinMode === 'new';
    return `<section class="folder" data-tab="ingreso">
      <h2>¿Quién conoce mejor a ${esc(groom())}?</h2>
      <p class="lead">Cada uno responde desde su celu. ${esc(groom())} decide cuál respuesta es la buena. El que más acierta, gana.</p>
      <div class="row">
        <button class="btn sm ${isNew ? 'primary' : 'quiet'}" data-act="joinMode" data-mode="new">Soy nuevo</button>
        <button class="btn sm ${isNew ? 'quiet' : 'primary'}" data-act="joinMode" data-mode="reclaim">Ya tengo perfil</button>
      </div>
      <form data-form="${isNew ? 'join' : 'reclaim'}" class="stack">
        <div class="field">
          <label for="f-name">Tu nombre</label>
          <input id="f-name" name="name" data-draft="name" value="${esc(S.drafts.name || '')}" maxlength="24" autocomplete="nickname" placeholder="Como te dicen" required>
        </div>
        ${isNew ? `<div class="field"><label>Tu avatar</label><div class="avatars">${AVATARS.map((a) => `<button type="button" data-act="avatar" data-avatar="${a}" class="${S.avatar === a ? 'on' : ''}">${a}</button>`).join('')}</div></div>` : ''}
        <div class="field">
          <label for="f-pin">PIN de 4 números</label>
          <input id="f-pin" name="pin" class="pin" data-draft="pin" value="${esc(S.drafts.pin || '')}" inputmode="numeric" pattern="\\d{4}" maxlength="4" placeholder="••••" required>
          <span class="hint">${isNew ? 'Para volver a entrar desde otro celu o si se borra el navegador.' : 'El que pusiste cuando creaste el perfil.'}</span>
        </div>
        <button class="btn stamp-btn" type="submit">${isNew ? 'Entrar al expediente' : 'Recuperar perfil'}</button>
      </form>
    </section>`;
  }

  function screenGame() {
    const v = S.view;
    let html = phaseStrip();
    if (v.phase === 'lobby') html += screenLobby();
    else if (v.phase === 'proposing') html += screenProposing();
    else if (v.phase === 'playing') html += screenPlaying();
    else if (v.phase === 'finished') html += screenFinished();
    return html;
  }

  function screenLobby() {
    const v = S.view;
    return `<section class="folder" data-tab="sala de espera">
      <h2>Ya estás adentro${amPancho() ? ', ' + esc(groom()) : ''}.</h2>
      <p class="lead">${amPancho() ? 'Vos sos el expediente: no respondés, elegís qué respuesta es la buena.' : 'Esperando a que el anfitrión abra la ronda de preguntas.'}</p>
      ${isHost() ? '<button class="btn primary" data-act="phase" data-phase="proposing">Abrir ronda de preguntas</button>' : '<p class="waiting"><span class="spin"></span>El anfitrión todavía no arrancó.</p>'}
      <hr class="rule">
      <p class="ticker">${v.players.length} en la sala</p>
      <div class="players">${v.players.map((p) => playerRow(p)).join('')}</div>
    </section>`;
  }

  function screenProposing() {
    const v = S.view;
    const max = v.settings.maxQuestionsPerPlayer;
    let html = '';
    if (amPancho()) {
      html += `<section class="folder" data-tab="tu rol">
        <h2>Vos sos ${esc(groom())}.</h2>
        <p class="lead">Los demás están escribiendo preguntas sobre vos. Cuando empiece el juego, vas a elegir cuál respuesta es la correcta en cada una.</p>
      </section>`;
    } else {
      const mine = v.myQuestions;
      html += `<section class="folder" data-tab="tus preguntas · ${mine.length}/${max}">
        <h2>Proponé hasta ${max} preguntas.</h2>
        <p class="lead">Cosas sobre ${esc(groom())} que vos sabés y los demás tal vez no. Él va a decir cuál respuesta es la buena.</p>
        ${mine.length ? `<div class="qlist">${mine.map((q) => `<div class="qitem"><div><div class="qtext">${esc(q.text)}</div></div><div class="qactions"><button class="icon-btn" data-act="editQ" data-id="${q.id}" title="Editar">✎</button><button class="icon-btn danger" data-act="delQ" data-id="${q.id}" title="Borrar">✕</button></div></div>`).join('')}</div>` : ''}
        ${mine.length < max ? `<form data-form="addQuestion" class="stack">
          <div class="field"><label for="f-q">Pregunta ${mine.length + 1}</label>
          <textarea id="f-q" name="text" data-draft="q" maxlength="200" placeholder="¿Cuál es el peor peinado que tuvo ${esc(groom())}?" required>${esc(S.drafts.q || '')}</textarea>
          <span class="hint">Mejor si tiene una respuesta corta y discutible.</span></div>
          <button class="btn primary" type="submit">Agregar pregunta</button>
        </form>` : `<p class="empty">Ya mandaste tus ${max}. Podés editarlas hasta que empiece el juego.</p>`}
      </section>`;
    }
    if (isHost()) {
      html += `<section class="folder manila" data-tab="anfitrión">
        <p><b>${v.questionTotal}</b> preguntas en total (base + jugadores).</p>
        <button class="btn stamp-btn" data-act="phase" data-phase="playing">Empezar el juego</button>
      </section>`;
    }
    html += `<section class="folder manila" data-tab="investigadores">
      <div class="players">${v.players.map((p) => playerRow(p, p.isPancho ? '' : `<span class="tag ${p.questionCount >= max ? 'ok' : 'wait'}">${p.questionCount}/${max}</span>`)).join('')}</div>
    </section>`;
    return html;
  }

  function screenPlaying() {
    const v = S.view;
    const r = v.round;
    if (!r) return '<section class="folder" data-tab="juego"><p class="empty">Preparando la siguiente pregunta…</p></section>';
    const head = `<p class="question-meta">Pregunta ${r.index + 1} de ${r.total}${r.question.authorName ? ' · de ' + esc(r.question.authorName) : ' · base'}</p>
      <p class="question">${esc(r.question.text)}</p>`;
    if (r.status === 'answering') return screenAnswering(head);
    if (r.status === 'judging') return screenJudging(head);
    return screenReveal(head);
  }

  function progressBlock() {
    const r = S.view.round;
    const contestants = S.view.players.filter((p) => !p.isPancho && p.active);
    const total = contestants.length;
    const done = contestants.filter((p) => r.answeredIds.includes(p.id)).length;
    return `<div class="progress"><span>${done}/${total}</span><div class="bar"><i style="width:${total ? Math.round((done / total) * 100) : 0}%"></i></div></div>
      <div class="chips">${contestants.map((p) => `<span class="chip ${r.answeredIds.includes(p.id) ? 'ok' : 'dim'}"><span class="avatar">${esc(p.avatar)}</span>${esc(p.name)}</span>`).join('')}</div>`;
  }

  function screenAnswering(head) {
    const r = S.view.round;
    let body = '';
    if (amPancho()) {
      body = `<p class="waiting"><span class="spin"></span>Esperando respuestas…</p>${progressBlock()}
        ${r.answeredIds.length ? '<button class="btn quiet" data-act="closeAnswers">Cerrar respuestas y elegir</button>' : ''}`;
    } else if (me() && !me().active) {
      body = `<p class="empty">El anfitrión te marcó como ausente. Mandá una respuesta y volvés a estar activo.</p>${answerForm(r)}`;
    } else if (r.myAnswer && !S.drafts.editing) {
      body = `<div class="notes"><div class="note">${esc(r.myAnswer)}<span class="count">tuya</span></div></div>
        <button class="btn link" data-act="editAnswer">Cambiar respuesta</button>
        <p class="waiting"><span class="spin"></span>Esperando al resto…</p>${progressBlock()}`;
    } else {
      body = answerForm(r) + progressBlock();
    }
    return `<section class="folder" data-tab="respondé">${head}${body}</section>`;
  }

  function answerForm(r) {
    const draft = S.drafts.a !== undefined ? S.drafts.a : (r.myAnswer || '');
    return `<form data-form="answer" class="stack">
      <div class="field"><label for="f-a">Tu respuesta</label>
      <textarea id="f-a" name="text" data-draft="a" maxlength="200" placeholder="Lo que creés que diría ${esc(groom())}" required>${esc(draft)}</textarea>
      <span class="hint">Corta y clara: si varios ponen lo mismo, se agrupan.</span></div>
      <button class="btn primary" type="submit">${r.myAnswer ? 'Guardar cambio' : 'Enviar respuesta'}</button>
    </form>`;
  }

  function screenJudging(head) {
    const r = S.view.round;
    const canJudge = amPancho() || isHost();
    const notes = r.options
      .map((o) => {
        const sel = S.judgeSel.has(o.key);
        return canJudge
          ? `<button type="button" class="note${sel ? ' selected' : ''}" data-act="toggleSel" data-key="${esc(o.key)}">${esc(o.text)}${o.count > 1 ? `<span class="count">×${o.count}</span>` : ''}${sel ? '<span class="stamp">esa</span>' : ''}</button>`
          : `<div class="note">${esc(o.text)}${o.count > 1 ? `<span class="count">×${o.count}</span>` : ''}</div>`;
      })
      .join('');
    let body;
    if (canJudge) {
      body = `<p class="lead">${amPancho() ? 'Tocá la respuesta correcta. Si hay varias que valen, marcá todas.' : `Estás eligiendo por ${esc(groom())} (modo anfitrión).`}</p>
        <div class="notes">${notes || '<p class="empty">Nadie respondió.</p>'}</div>
        <button class="btn stamp-btn" data-act="judge" ${S.judgeSel.size ? '' : 'disabled'}>Confirmar ${S.judgeSel.size ? '(' + S.judgeSel.size + ')' : ''}</button>
        <div class="row"><button class="btn sm quiet" data-act="judgeNone">Ninguna es correcta</button><button class="btn sm quiet" data-act="reopenAnswers">Reabrir respuestas</button></div>`;
    } else {
      body = `<p class="waiting"><span class="spin"></span>${esc(groom())} está eligiendo…</p>
        <div class="notes">${notes}</div>`;
    }
    return `<section class="folder" data-tab="${canJudge ? 'elegí' : 'veredicto'}">${head}${body}</section>`;
  }

  function screenReveal(head) {
    const v = S.view;
    const r = v.round;
    const m = me();
    const iWon = m && r.results.some((g) => g.correct && g.players.some((p) => p.id === m.id));
    const pts = v.settings.pointsPerHit;
    const notes = r.results
      .map((g) => `<div class="note${g.correct ? ' selected' : ' faded'}">${esc(g.text)}
        <div class="who">${g.players.map((p) => `<span>${esc(p.avatar)} ${esc(p.name)}</span>`).join('')}</div>
        ${g.correct ? '<span class="stamp in">✓ esa</span>' : ''}</div>`)
      .join('');
    const winners = r.results.filter((g) => g.correct).flatMap((g) => g.players);
    const last = r.index + 1 >= r.total;
    let verdict;
    if (!r.chosen.length) verdict = `<p class="lead">${esc(groom())} dice que ninguna. Nadie suma.</p>`;
    else if (!winners.length) verdict = '<p class="lead">Nadie acertó esta.</p>';
    else verdict = `<p class="lead">Suman ${pts}: ${winners.map((p) => esc(p.name)).join(', ')}.</p>`;
    const top = v.players.filter((p) => !p.isPancho).slice(0, 5);
    return `<section class="folder" data-tab="veredicto">${head}
      <div><span class="stamp big in">${r.chosen.length ? 'Resuelto' : 'Sin veredicto'}</span>${iWon ? ` <span class="points-pop">+${pts} para vos</span>` : ''}</div>
      ${verdict}
      <div class="notes">${notes || '<p class="empty">No hubo respuestas.</p>'}</div>
      ${amPancho() || isHost() ? `<button class="btn primary" data-act="next">${last ? 'Ver resultado final' : 'Siguiente pregunta'}</button>` : '<p class="waiting"><span class="spin"></span>Esperando la siguiente…</p>'}
      <hr class="rule">
      <p class="ticker">tabla</p>
      <div class="players">${top.map((p) => playerRow(p, `<span class="pscore">${p.score}</span>`)).join('')}</div>
    </section>`;
  }

  function screenFinished() {
    const v = S.view;
    const ranked = v.players.filter((p) => !p.isPancho);
    const [a, b, c] = ranked;
    const step = (p, cls, place) => (p ? `<div class="step ${cls}"><span class="avatar lg">${esc(p.avatar)}</span><div class="place">${place}</div><div class="pname">${esc(p.name)}</div><div class="pts">${p.score} pts</div></div>` : '<div></div>');
    return `<section class="folder" data-tab="caso cerrado">
      <div><span class="stamp big in">Caso cerrado</span></div>
      <h2>${a ? `${esc(a.name)} conoce mejor a ${esc(groom())}.` : 'Nadie jugó.'}</h2>
      <div class="podium">${step(b, 'second', '2.º')}${step(a, 'first', '1.º')}${step(c, 'third', '3.º')}</div>
      <hr class="rule">
      <div class="players">${ranked.map((p, i) => playerRow(p, `<span class="pscore">${i + 1}.º · ${p.score}</span>`)).join('')}</div>
      ${isHost() ? '<hr class="rule"><button class="btn quiet" data-act="restart">Reiniciar partida (misma gente)</button>' : ''}
    </section>` + historyBlock();
  }

  function historyBlock() {
    const h = S.view.history;
    if (!h.length) return '';
    return `<section class="folder manila history" data-tab="preguntas jugadas">
      ${h.map((it) => `<details><summary>${it.index + 1}. ${esc(it.question.text)}</summary>
        ${it.correct.length ? it.correct.map((c) => `<div class="ans"><b>${esc(c.text)}</b> — ${c.players.map((p) => esc(p.name)).join(', ')}</div>`).join('') : '<div class="ans">Sin respuesta correcta.</div>'}
      </details>`).join('')}
    </section>`;
  }

  function screenScores() {
    const v = S.view;
    const ranked = v.players.filter((p) => !p.isPancho);
    return `<section class="folder" data-tab="tabla de puntos">
      <h2>Puntos</h2>
      <p class="lead">${v.settings.pointsPerHit} por cada respuesta que ${esc(groom())} marca como correcta.</p>
      <div class="players">${ranked.length ? ranked.map((p, i) => playerRow(p, `<span class="pscore">${i + 1}.º · ${p.score}</span>`)).join('') : '<p class="empty">Todavía no hay jugadores.</p>'}</div>
    </section>` + historyBlock();
  }

  function screenProfile() {
    const m = me();
    return `<section class="folder" data-tab="tu perfil">
      <div class="row"><span class="avatar xl">${esc(m.avatar)}</span><div><h2>${esc(m.name)}</h2><p class="question-meta">${m.isPancho ? 'Sos ' + esc(groom()) : m.score + ' puntos'}</p></div></div>
      <form data-form="updateProfile" class="stack">
        <div class="field"><label for="f-pname">Nombre</label><input id="f-pname" name="name" data-draft="pname" value="${esc(S.drafts.pname !== undefined ? S.drafts.pname : m.name)}" maxlength="24"></div>
        <div class="field"><label>Avatar</label><div class="avatars">${AVATARS.map((a) => `<button type="button" data-act="avatarMe" data-avatar="${a}" class="${(S.drafts.pavatar || m.avatar) === a ? 'on' : ''}">${a}</button>`).join('')}</div></div>
        <button class="btn primary" type="submit">Guardar</button>
      </form>
      <hr class="rule">
      <p class="hint" style="color:var(--ink-3);font-size:13px">Tu perfil queda guardado en este celu. Si cambiás de celu o se borra, entrás con tu nombre y tu PIN.</p>
      <button class="btn quiet" data-act="logout">Salir de este celu</button>
      ${isHost() ? '' : `<hr class="rule"><form data-form="hostKey" class="stack"><div class="field"><label for="f-host">¿Sos el anfitrión? Llave</label><input id="f-host" name="key" data-draft="hostkey" value="${esc(S.drafts.hostkey || '')}" autocomplete="off"></div><button class="btn sm quiet" type="submit">Activar panel</button></form>`}
    </section>`;
  }

  function screenHost() {
    const v = S.view;
    const r = v.round;
    const phaseLabel = { lobby: 'Sala de espera', proposing: 'Ronda de preguntas', playing: 'Jugando', finished: 'Terminado' }[v.phase];
    let controls = '';
    if (v.phase === 'lobby') controls = '<button class="btn primary" data-act="phase" data-phase="proposing">Abrir ronda de preguntas</button>';
    if (v.phase === 'proposing') controls = `<button class="btn stamp-btn" data-act="phase" data-phase="playing">Empezar el juego (${v.questionTotal} preguntas)</button><button class="btn sm quiet" data-act="phase" data-phase="lobby">Volver a la sala</button>`;
    if (v.phase === 'playing' && r) {
      controls = `<p class="question-meta">Pregunta ${r.index + 1}/${r.total} · ${{ answering: 'respondiendo', judging: 'eligiendo', reveal: 'veredicto' }[r.status]}</p>
        <div class="row wrap">
          ${r.status === 'answering' ? '<button class="btn sm" data-act="closeAnswers">Cerrar respuestas</button>' : ''}
          ${r.status === 'judging' ? '<button class="btn sm" data-act="reopenAnswers">Reabrir respuestas</button>' : ''}
          ${r.status === 'reveal' ? '<button class="btn sm primary" data-act="next">Siguiente</button>' : ''}
          <button class="btn sm quiet" data-act="skip">Saltar pregunta</button>
          <button class="btn sm danger" data-act="phase" data-phase="finished">Terminar juego</button>
        </div>`;
    }
    if (v.phase === 'finished') controls = '<button class="btn primary" data-act="restart">Reiniciar partida (misma gente y preguntas)</button>';

    const played = new Set(v.history.map((h) => h.question.id));
    const nowId = r ? r.question.id : null;
    const qs = v.questions || [];
    const qitem = (q) => `<div class="qitem${q.base ? ' base' : ''}${played.has(q.id) ? ' played' : ''}${q.id === nowId ? ' now' : ''}">
      <div><div class="qtext">${esc(q.text)}</div><div class="qby">${q.base ? 'base' : 'de ' + esc(q.authorName || '¿?')}${q.id === nowId ? ' · en juego' : played.has(q.id) ? ' · jugada' : ''}</div></div>
      <div class="qactions">
        <button class="icon-btn" data-act="moveQ" data-id="${q.id}" data-dir="up" title="Subir">↑</button>
        <button class="icon-btn" data-act="moveQ" data-id="${q.id}" data-dir="down" title="Bajar">↓</button>
        <button class="icon-btn" data-act="editQ" data-id="${q.id}" title="Editar">✎</button>
        <button class="icon-btn danger" data-act="delQ" data-id="${q.id}" title="Borrar">✕</button>
      </div></div>`;

    const link = location.origin + location.pathname;
    return `<section class="folder manila" data-tab="panel del anfitrión">
      <h2>${phaseLabel}</h2>
      <div class="stack">${controls}</div>
    </section>
    <section class="folder" data-tab="quién es ${esc(groom())}">
      <p class="lead">Elegí qué jugador es ${esc(groom())}. Desde su celu va a marcar las respuestas correctas.</p>
      <div class="players">${v.players.map((p) => playerRow(p, `<button class="btn sm ${p.isPancho ? 'primary' : 'quiet'}" data-act="setPancho" data-id="${p.id}">${p.isPancho ? 'Es ' + esc(groom()) : 'Hacer ' + esc(groom())}</button>`)).join('') || '<p class="empty">Todavía no entró nadie.</p>'}</div>
    </section>
    <section class="folder" data-tab="jugadores">
      <p class="lead">Marcá "ausente" a quien se fue, así la ronda no lo espera.</p>
      <div class="players">${v.players.map((p) => playerRow(p, `<button class="btn sm quiet" data-act="setActive" data-id="${p.id}" data-active="${p.active ? '0' : '1'}">${p.active ? 'Ausente' : 'Volvió'}</button><button class="icon-btn danger" data-act="removePlayer" data-id="${p.id}" title="Sacar">✕</button>`)).join('') || '<p class="empty">Todavía no entró nadie.</p>'}</div>
    </section>
    <section class="folder" data-tab="preguntas · ${qs.length}">
      <form data-form="addBase" class="stack">
        <div class="field"><label for="f-bq">Nueva pregunta base</label><textarea id="f-bq" name="text" data-draft="bq" maxlength="200" placeholder="¿Cuál es la comida que ${esc(groom())} no comería ni por plata?">${esc(S.drafts.bq || '')}</textarea></div>
        <button class="btn sm primary" type="submit">Agregar base</button>
      </form>
      <p class="hint" style="color:var(--ink-3);font-size:13px">Las base se juegan primero, en este orden; las de los jugadores después, mezcladas.</p>
      <div class="qlist">${qs.map(qitem).join('') || '<p class="empty">Sin preguntas.</p>'}</div>
    </section>
    <section class="folder manila" data-tab="compartir">
      <dl class="kv"><dt>Jugadores</dt><dd><a href="${esc(link)}">${esc(link)}</a></dd><dt>Anfitrión</dt><dd>${esc(link)}?host=…</dd></dl>
      <div class="row"><button class="btn sm quiet" data-act="share">Compartir link</button><button class="btn sm quiet" data-act="copy" data-text="${esc(link)}">Copiar</button></div>
    </section>
    <section class="folder" data-tab="zona peligrosa">
      <button class="btn danger" data-act="wipe">Borrar todo (jugadores, preguntas, puntos)</button>
    </section>`;
  }

  // ---------------------------------------------------------------- eventos
  $app.addEventListener('input', (e) => {
    const k = e.target.getAttribute('data-draft');
    if (k) S.drafts[k] = e.target.value;
  });

  $app.addEventListener('submit', async (e) => {
    const form = e.target;
    const kind = form.getAttribute('data-form');
    if (!kind) return;
    e.preventDefault();
    const data = Object.fromEntries(new FormData(form).entries());
    if (kind === 'join') {
      const r = await api('join', { name: data.name, pin: data.pin, avatar: S.avatar });
      if (r) {
        S.drafts = {};
        connect();
        toast('¡Adentro!');
      }
    } else if (kind === 'reclaim') {
      const r = await api('reclaim', { name: data.name, pin: data.pin });
      if (r) {
        S.drafts = {};
        connect();
        toast('Perfil recuperado.');
      }
    } else if (kind === 'addQuestion') {
      if (await api('addQuestion', { text: data.text })) {
        delete S.drafts.q;
        toast('Pregunta guardada.');
        render();
      }
    } else if (kind === 'addBase') {
      if (await api('addQuestion', { text: data.text, asHost: true })) {
        delete S.drafts.bq;
        toast('Pregunta base agregada.');
        render();
      }
    } else if (kind === 'answer') {
      if (await api('answer', { text: data.text })) {
        delete S.drafts.a;
        delete S.drafts.editing;
        toast('Respuesta enviada.');
        render();
      }
    } else if (kind === 'updateProfile') {
      if (await api('updateProfile', { name: data.name, avatar: S.drafts.pavatar })) {
        delete S.drafts.pname;
        delete S.drafts.pavatar;
        toast('Perfil guardado.');
        render();
      }
    } else if (kind === 'hostKey') {
      S.hostKey = (data.key || '').trim();
      localStorage.setItem(LS.host, S.hostKey);
      delete S.drafts.hostkey;
      await refresh();
      if (isHost()) {
        S.tab = 'host';
        toast('Panel de anfitrión activado.');
        render();
      } else toast('Llave incorrecta.', true);
    }
  });

  $app.addEventListener('click', async (e) => {
    const btn = e.target.closest('[data-act]');
    if (!btn) return;
    const act = btn.getAttribute('data-act');
    const id = btn.getAttribute('data-id');
    switch (act) {
      case 'tab':
        S.tab = btn.getAttribute('data-tab');
        localStorage.setItem(LS.tab, S.tab);
        render();
        break;
      case 'joinMode':
        S.joinMode = btn.getAttribute('data-mode');
        render();
        break;
      case 'avatar':
        S.avatar = btn.getAttribute('data-avatar');
        render();
        break;
      case 'avatarMe':
        S.drafts.pavatar = btn.getAttribute('data-avatar');
        render();
        break;
      case 'editAnswer':
        S.drafts.editing = true;
        render();
        break;
      case 'toggleSel': {
        const k = btn.getAttribute('data-key');
        if (S.judgeSel.has(k)) S.judgeSel.delete(k);
        else S.judgeSel.add(k);
        render();
        break;
      }
      case 'judge':
        if (await api('judge', { keys: [...S.judgeSel] })) S.judgeSel = new Set();
        break;
      case 'judgeNone':
        if (confirm('¿Ninguna respuesta es correcta? Nadie suma puntos en esta pregunta.')) await api('judge', { keys: [] });
        break;
      case 'closeAnswers':
        if (confirm('¿Cerrar respuestas? Los que no respondieron quedan afuera en esta pregunta.')) await api('closeAnswers');
        break;
      case 'reopenAnswers':
        await api('reopenAnswers');
        break;
      case 'next':
        await api('next');
        break;
      case 'skip':
        if (confirm('¿Saltar esta pregunta? No suma puntos.')) await api('skip');
        break;
      case 'phase': {
        const phase = btn.getAttribute('data-phase');
        if (phase === 'playing' && !confirm('¿Empezar el juego? Ya no se podrán proponer preguntas.')) return;
        if (phase === 'finished' && !confirm('¿Terminar el juego ahora?')) return;
        await api('setPhase', { phase });
        break;
      }
      case 'restart':
        if (confirm('¿Reiniciar la partida? Se borran los puntos; quedan jugadores y preguntas.')) await api('restart');
        break;
      case 'wipe': {
        const word = prompt('Esto borra jugadores, preguntas y puntos. Escribí BORRAR para confirmar.');
        if (word === 'BORRAR') {
          if (await api('wipe', { confirm: 'BORRAR' })) {
            S.token = '';
            localStorage.removeItem(LS.token);
            toast('Expediente vacío.');
            await refresh();
          }
        }
        break;
      }
      case 'setPancho':
        await api('setPancho', { playerId: id });
        break;
      case 'setActive':
        await api('setActive', { playerId: id, active: btn.getAttribute('data-active') === '1' });
        break;
      case 'removePlayer':
        if (confirm('¿Sacar a este jugador? Sus preguntas pasan a ser base.')) await api('removePlayer', { playerId: id });
        break;
      case 'editQ': {
        const list = (S.view.questions || []).concat(S.view.myQuestions);
        const q = list.find((x) => x.id === id);
        const text = prompt('Editar pregunta:', q ? q.text : '');
        if (text && text.trim()) await api('editQuestion', { id, text });
        break;
      }
      case 'delQ':
        if (confirm('¿Borrar esta pregunta?')) await api('deleteQuestion', { id });
        break;
      case 'moveQ':
        await api('moveQuestion', { id, dir: btn.getAttribute('data-dir') });
        break;
      case 'logout':
        if (confirm('¿Salir de este celu? Podés volver con tu nombre y PIN.')) {
          S.token = '';
          localStorage.removeItem(LS.token);
          S.drafts = {};
          connect();
          await refresh();
        }
        break;
      case 'share': {
        const url = location.origin + location.pathname;
        if (navigator.share) navigator.share({ title: 'Expediente ' + groom(), text: '¿Quién conoce mejor a ' + groom() + '? Entrá y jugá.', url }).catch(() => {});
        else copy(url);
        break;
      }
      case 'copy':
        copy(btn.getAttribute('data-text'));
        break;
      default:
        break;
    }
  });

  function copy(text) {
    if (navigator.clipboard) navigator.clipboard.writeText(text).then(() => toast('Copiado.')).catch(() => prompt('Copiá el link:', text));
    else prompt('Copiá el link:', text);
  }

  // ------------------------------------------------------------------ boot
  render();
  refresh().then(connect);
})();
