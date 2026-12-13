/* Lyrebird — illustrations: an Australian lyrebird whose tail is a lyre, ferns, books and a feather.
   Drawn in Patrick's palette (forest green, marigold, dusty rose, blush, cream); colours come from the theme. */
'use strict';

const ART = (() => {
  // A fern frond: a curving stem with leaflets that shrink towards the tip.
  function fern(x, y, len, ang, cls = 'a-fern', bend = 0.35) {
    const rad = ang * Math.PI / 180;
    const ex = x + Math.cos(rad) * len, ey = y + Math.sin(rad) * len;
    const nx = -Math.sin(rad), ny = Math.cos(rad);
    const cx = (x + ex) / 2 + nx * len * bend * 0.5, cy = (y + ey) / 2 + ny * len * bend * 0.5;
    const pt = t => [(1 - t) * (1 - t) * x + 2 * (1 - t) * t * cx + t * t * ex, (1 - t) * (1 - t) * y + 2 * (1 - t) * t * cy + t * t * ey];
    let leaves = '';
    const n = Math.max(6, Math.round(len / 9));
    for (let k = 1; k < n; k++) {
      const t = k / n, [px, py] = pt(t), [qx, qy] = pt(Math.min(1, t + 0.02));
      const dx = qx - px, dy = qy - py, d = Math.hypot(dx, dy) || 1;
      const ux = dx / d, uy = dy / d, l = (1 - t * 0.8) * len * 0.2;
      for (const s of [1, -1]) leaves += `<path d="M${px.toFixed(1)} ${py.toFixed(1)} q${((ux * 0.4 - uy * s) * l * 0.6).toFixed(1)} ${((uy * 0.4 + ux * s) * l * 0.6).toFixed(1)} ${((ux * 0.5 - uy * s) * l).toFixed(1)} ${((uy * 0.5 + ux * s) * l).toFixed(1)}"/>`;
    }
    return `<g class="${cls}"><path d="M${x} ${y} Q${cx.toFixed(1)} ${cy.toFixed(1)} ${ex.toFixed(1)} ${ey.toFixed(1)}"/>${leaves}</g>`;
  }
  // The lyrebird, perched and singing, facing right. Its two lyre feathers curl up behind it, with fine strings between.
  function bird(tx = 0, ty = 0, s = 1, waves = true) {
    return `<g transform="translate(${tx} ${ty}) scale(${s})">
      <g class="a-strings"><path d="M84 124 Q60 90 50 46"/><path d="M85 123 Q70 86 63 40"/><path d="M86 122 Q80 84 77 37"/><path d="M87 121 Q90 86 91 42"/></g>
      <path class="a-tail" d="M84 125 C60 118 38 94 41 63 C43 44 37 31 25 30"/><path class="a-band" d="M84 125 C60 118 38 94 41 63 C43 44 37 31 25 30"/>
      <path class="a-tail" d="M88 121 C79 97 82 72 96 54 C106 41 105 30 116 24"/><path class="a-band" d="M88 121 C79 97 82 72 96 54 C106 41 105 30 116 24"/>
      <path class="a-leg" d="M108 136 l-4 22 M119 135 l2 23 M98 159 h11 M116 159 h11"/>
      <ellipse class="a-body" cx="112" cy="118" rx="31" ry="21" transform="rotate(-20 112 118)"/>
      <path class="a-chest" d="M131 101 C142 112 140 128 126 137 C134 124 135 112 131 101 Z"/>
      <circle class="a-body" cx="138" cy="90" r="13"/>
      <path class="a-wing" d="M90 114 C102 100 126 102 135 117 C122 128 102 130 90 114 Z"/>
      <path class="a-beak" d="M149 86 L164 91 L149 96 Z"/>
      <circle class="a-eye" cx="142" cy="87" r="3"/><circle class="a-pupil" cx="142.8" cy="87" r="1.6"/>
      ${waves ? '<g class="a-waves"><path d="M170 82 q7 9 0 18"/><path d="M178 75 q12 16 0 32"/></g>' : ''}
    </g>`;
  }
  const svg = (w, h, body, cls = '') => `<svg class="art ${cls}" viewBox="0 0 ${w} ${h}" aria-hidden="true" focusable="false">${body}</svg>`;
  return {
    bird: () => svg(200, 170, bird(0, 0, 1)),
    hero: () => svg(240, 200, `<circle class="a-sun" cx="168" cy="54" r="34"/>${fern(4, 196, 120, -62)}${fern(236, 198, 110, -118, 'a-fern2')}${fern(40, 200, 80, -80, 'a-fern2')}
      <path class="a-branch" d="M30 168 Q120 150 214 164"/>${bird(28, 14, 1)}`, 'hero'),
    small: () => svg(200, 170, bird(0, 0, 1), 'small'),
    endMark: () => svg(160, 40, `${fern(80, 30, 60, -170, 'a-fern', 0.2)}${fern(80, 30, 60, -10, 'a-fern', -0.2)}<circle class="a-dot" cx="80" cy="30" r="4"/>`, 'endmark'),
    empty(kind) {
      if (kind === 'notes') {
        return svg(220, 170, `<rect class="a-card" x="70" y="36" width="104" height="112" rx="12" transform="rotate(6 122 92)"/>
          <path class="a-line" d="M88 70 h60 M86 88 h66 M84 106 h48" transform="rotate(6 122 92)"/>
          <path class="a-feather" d="M52 150 C40 100 70 46 118 26 C104 62 92 104 60 146 Z"/><path class="a-quill" d="M50 160 C64 118 86 70 116 30"/>
          <path class="a-quill thin" d="M70 118 l-14 -6 M80 96 l-14 -8 M92 74 l-12 -10 M66 128 l16 -2 M76 106 l18 -4 M88 84 l18 -6"/>`, 'empty-art');
      }
      if (kind === 'library') {
        return svg(240, 190, `${fern(8, 188, 100, -66, 'a-fern2')}${fern(232, 188, 96, -114, 'a-fern2')}
          <rect class="a-book b1" x="58" y="150" width="128" height="22" rx="5"/><rect class="a-book b2" x="66" y="128" width="112" height="22" rx="5"/><rect class="a-book b3" x="52" y="106" width="124" height="22" rx="5"/>
          <path class="a-spine" d="M72 150 v22 M80 128 v22 M66 106 v22"/>${bird(36, -40, 0.82)}`, 'empty-art');
      }
      return svg(220, 180, `${fern(10, 178, 100, -64, 'a-fern2')}${fern(210, 178, 96, -116, 'a-fern2')}<path class="a-branch" d="M20 150 Q110 134 200 146"/>${bird(14, -4, 0.92, false)}`, 'empty-art');
    },
  };
})();
