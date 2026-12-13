/* Lyrebird — your listening: time, words, time saved by listening faster, streaks and what you listen to */
'use strict';

function goalRing(size) {
  const k = todayKey(), m = minsOn(k), g = S.prefs.goalMin;
  const f = clamp(m / g, 0, 1), r = size / 2 - 7, c = 2 * Math.PI * r;
  return `<svg class="ring" viewBox="0 0 ${size} ${size}" width="${size}" height="${size}" aria-hidden="true"><circle class="ring-bg" cx="${size / 2}" cy="${size / 2}" r="${r}"/><circle class="ring-fg" cx="${size / 2}" cy="${size / 2}" r="${r}" stroke-dasharray="${(f * c).toFixed(1)} ${c.toFixed(1)}" transform="rotate(-90 ${size / 2} ${size / 2})"/></svg>`;
}
function minsChart(days) {
  const t = todayKey(), keys = [];
  for (let k = days - 1; k >= 0; k--) keys.push(addDays(t, -k));
  const vals = keys.map(minsOn), g = S.prefs.goalMin;
  const top = Math.max(g * 1.25, ...vals, 10);
  const W = 320, H = 130, bw = W / days;
  const gy = H - g / top * H;
  return `<svg class="chart" viewBox="0 0 ${W} ${H + 22}" role="img" aria-label="Minutes listened over the last ${days} days">
    <line class="goal-line" x1="0" x2="${W}" y1="${gy.toFixed(1)}" y2="${gy.toFixed(1)}"/>
    ${vals.map((v, k) => { const h = Math.max(v > 0 ? 3 : 0, v / top * H); return `<rect class="bar${v >= g ? ' met' : ''}${keys[k] === t ? ' today' : ''}" x="${(k * bw + bw * 0.18).toFixed(1)}" y="${(H - h).toFixed(1)}" width="${(bw * 0.64).toFixed(1)}" height="${h.toFixed(1)}" rx="3"><title>${fmtDay(keys[k])}: ${Math.round(v)} min</title></rect>`; }).join('')}
    ${keys.map((k, n) => (n % 2 === (days - 1) % 2 ? `<text class="ax" x="${(n * bw + bw / 2).toFixed(1)}" y="${H + 16}" text-anchor="middle">${WD[fromKey(k).getDay()].slice(0, 2)}</text>` : '')).join('')}
  </svg>`;
}
function monthGrid() {
  const t = todayKey(), start = addDays(t, -34);
  const first = fromKey(start).getDay();
  const cells = [];
  for (let k = 0; k < (first + 6) % 7; k++) cells.push('<i class="blank"></i>');
  for (let k = 0; k < 35; k++) { const d = addDays(start, k), m = minsOn(d); cells.push(`<i class="${m >= S.prefs.goalMin ? 'l3' : m >= S.prefs.goalMin / 2 ? 'l2' : m > 0 ? 'l1' : ''}${d === t ? ' today' : ''}" title="${fmtDay(d)}: ${Math.round(m)} min"></i>`); }
  return `<div class="month" aria-hidden="true">${['M', 'T', 'W', 'T', 'F', 'S', 'S'].map(d => `<b>${d}</b>`).join('')}${cells.join('')}</div>`;
}
VIEWS.stats = {
  title: 'Listening',
  render() {
    const days = Object.values(S.days);
    const ms = sum(days.map(d => d.ms)), words = sum(days.map(d => d.w)), m1 = sum(days.map(d => d.m1 || 0));
    const saved = Math.max(0, m1 - ms);
    const avgX = ms > 60000 ? m1 / ms : 0;
    const fin = S.lib.filter(x => x.finished).length;
    const k = todayKey(), m = minsOn(k), g = S.prefs.goalMin, n = streak();
    const voices = Object.entries(S.vu).sort((a, b) => b[1] - a[1]).slice(0, 3).map(([uri, t]) => { const v = findVoice(uri); return v ? `<li><span class="avatar sm" style="--h:${hashStr(v.name) % 360}">${esc(v.name.slice(0, 1))}</span><b>${esc(v.name)}</b><small>${esc(langLabel(v.lang))} · ${fmtDur(t)}</small></li>` : ''; }).filter(Boolean);
    return `${pageHead('Listening', ms ? `${fmtDur(ms)} so far` : 'Your listening, day by day')}
      <section class="card today"><div class="today-ring">${goalRing(84)}<span class="tr-n num">${m >= g ? icon('check') : Math.round(m)}</span></div>
        <div class="today-txt"><b>${m >= g ? 'Today’s goal reached' : `${Math.max(1, Math.ceil(g - m))} min to go today`}</b><small>${Math.round(m)} of ${g} minutes listened today</small>
        <span class="streak${n ? ' on' : ''}">${icon('flame', 'sm')}${n ? `${plural(n, 'day')} in a row` : 'Reach your goal to start a streak'}</span></div></section>
      <div class="kpis">
        <div class="kpi"><b class="num">${fmtDur(ms).replace('under a minute', '0 min')}</b><small>listened</small></div>
        <div class="kpi"><b class="num">${fmtK(words)}</b><small>words heard</small></div>
        <div class="kpi"><b class="num">${saved >= 60000 ? fmtDur(saved) : '0 min'}</b><small>saved by going faster than 1×</small></div>
        <div class="kpi"><b class="num">${avgX ? fmtX(avgX) : '–'}</b><small>average speed</small></div>
        <div class="kpi"><b class="num">${fin}</b><small>finished</small></div>
        <div class="kpi"><b class="num">${bestStreak()}</b><small>best streak (days)</small></div>
      </div>
      <section class="card"><div class="row-head"><h3>Last two weeks</h3><small class="muted">Minutes a day · goal ${g} min</small></div>${minsChart(14)}</section>
      <section class="card"><div class="row-head"><h3>Five weeks</h3><small class="muted">Darker: closer to your goal</small></div>${monthGrid()}</section>
      ${voices.length ? `<section class="card"><h3>Voices you listen to</h3><ul class="voice-stats">${voices.join('')}</ul></section>` : ''}
      <section class="card"><h3>Daily goal</h3><div class="stepper" role="group" aria-label="Daily goal"><button type="button" class="icon-btn" data-act="goal" data-d="-5" aria-label="Less">${icon('minus')}</button><output class="num">${g} min a day</output><button type="button" class="icon-btn" data-act="goal" data-d="5" aria-label="More">${icon('plus')}</button></div>
        <p class="hint">Time counts while a voice is reading to you. A day runs from 4 am.</p></section>`;
  },
  act: {
    goal: a => { S.prefs.goalMin = clamp(S.prefs.goalMin + +a.dataset.d, 5, 240); save(); render(); },
  },
};
