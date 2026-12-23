/** Inline SVG artwork: four spot colours, drawn for this game. Every function returns markup for a trusted innerHTML. */
import type { TrackId, TrackPath } from '../types';

const INK = '#17213a', RED = '#c8381f', MUST = '#d9a227', CREAM = '#efe4cc';

// Letterforms: Dela Gothic One outlines (OFL), so the lockup renders before the webfont arrives.
const SMALL = 'M8 -17.2Q14.8 -27.4 19.3 -36.2Q23.8 -45 28 -56.6Q42.2 -48.4 61 -43.8Q79.8 -39.2 96 -39.2Q112.6 -39.2 119.4 -42.1Q126.2 -45 126.2 -48.4Q126.2 -60.6 89 -60.6Q48.2 -60.6 29.8 -69.1Q11.4 -77.6 11.4 -96.6Q11.4 -123.6 33.8 -136.4Q56.2 -149.2 92 -149.2Q112.8 -149.2 134.7 -143.9Q156.6 -138.6 174.2 -129.4Q168.4 -116.2 162 -97.2Q160.8 -93.2 160 -91.2Q149.8 -99.4 129.2 -104.9Q108.6 -110.4 92.8 -110.4Q73.8 -110.4 67.2 -107.9Q60.6 -105.4 60.6 -100.6Q60.6 -95.8 69.7 -92.9Q78.8 -90 96 -90Q138.4 -90 157.6 -80.3Q176.8 -70.6 176.8 -50.6Q176.8 -22.6 156.4 -10.3Q136 2 94.6 2Q72.4 2 49.4 -2.9Q26.4 -7.8 8 -17.2ZM379.8 -145.2L395.4 0L343.6 0L340.4 -103.6L320.4 0L268 0L247.6 -102.8L244.6 0L192.8 0L208.4 -145.2L276.4 -145.2L293.8 -50.6L309 -145.2ZM537.6 0Q533.8 -11.4 527.4 -28.6L463.6 -28.6L453.6 0L403.4 0L459.4 -145.2L533 -145.2L589.4 0ZM516 -59.8Q508.4 -80.8 500.4 -101.8L495.6 -114.8Q488.6 -96.6 475 -59.8ZM644.8 -40.4Q702.8 -40.8 740.8 -42.4Q738.2 -32.2 737.6 -22.8Q737 -13.4 737 0L596 0Q597.6 -38.8 597.6 -72.6Q597.6 -106.4 596 -145.2L644.8 -145.2ZM801.6 -40.4Q859.6 -40.8 897.6 -42.4Q895 -32.2 894.4 -22.8Q893.8 -13.4 893.8 0L752.8 0Q754.4 -38.8 754.4 -72.6Q754.4 -106.4 752.8 -145.2L801.6 -145.2Z';
const H = 'M175.6 -145.2Q174.2 -111.4 174.2 -72.6Q174.2 -33.8 175.6 0L128.6 0L128.6 -54.4L55 -54.4L55 0L8 0Q9.6 -38.8 9.6 -72.6Q9.6 -106.4 8 -145.2L55 -145.2L55 -90.8L128.6 -90.8L128.6 -145.2Z';
const URS = 'M126.4 -145.4L176 -145.4L176 -65.8Q175.6 -36.4 155.9 -17.2Q136.2 2 89.6 2Q42.4 2 25 -16.3Q7.6 -34.6 8 -64.4L8 -145.4L57.6 -145.4L57.6 -67.6Q57.6 -58.8 58.9 -53.3Q60.2 -47.8 67.3 -43Q74.4 -38.2 90.2 -38.2Q107.4 -38.2 115.4 -43.1Q123.4 -48 124.9 -54Q126.4 -60 126.4 -69.4ZM352.6 -96.8Q352.6 -79.4 344.1 -67.4Q335.6 -55.4 315 -50Q317.4 -46.8 318.4 -45L350.8 0L296.4 0Q287.6 -16.4 268.6 -46.4L239.2 -46.4L239.2 0L192 0Q193.6 -38.8 193.6 -72.6Q193.6 -106.4 192 -145.2L239.2 -145.2L239.2 -145L280.2 -145Q320.6 -145 336.6 -132Q352.6 -119 352.6 -96.8ZM239.2 -106.6L239.2 -83.8L266.2 -83.8Q283.2 -83.8 291.9 -84.9Q300.6 -86 304 -88.4Q307.4 -90.8 307.4 -95.4Q307.4 -99.8 304.2 -102.2Q301 -104.6 292.2 -105.6Q283.4 -106.6 266.2 -106.6ZM368.6 -17.2Q375.4 -27.4 379.9 -36.2Q384.4 -45 388.6 -56.6Q402.8 -48.4 421.6 -43.8Q440.4 -39.2 456.6 -39.2Q473.2 -39.2 480 -42.1Q486.8 -45 486.8 -48.4Q486.8 -60.6 449.6 -60.6Q408.8 -60.6 390.4 -69.1Q372 -77.6 372 -96.6Q372 -123.6 394.4 -136.4Q416.8 -149.2 452.6 -149.2Q473.4 -149.2 495.3 -143.9Q517.2 -138.6 534.8 -129.4Q529 -116.2 522.6 -97.2Q521.4 -93.2 520.6 -91.2Q510.4 -99.4 489.8 -104.9Q469.2 -110.4 453.4 -110.4Q434.4 -110.4 427.8 -107.9Q421.2 -105.4 421.2 -100.6Q421.2 -95.8 430.3 -92.9Q439.4 -90 456.6 -90Q499 -90 518.2 -80.3Q537.4 -70.6 537.4 -50.6Q537.4 -22.6 517 -10.3Q496.6 2 455.2 2Q433 2 410 -2.9Q387 -7.8 368.6 -17.2Z';

let uid = 0;

/** Bedside alarm clock face standing in for the O. Centre 0,0, dial radius 62. */
const alarmO = (h: number, m: number) => {
  const ha = ((h % 12) + m / 60) * 30, ma = m * 6;
  const ticks = Array.from({ length: 12 }, (_, i) => `<path d="M0 -${i % 3 ? 51 : 47}V-57" transform="rotate(${i * 30})" stroke="${INK}" stroke-width="${i % 3 ? 4 : 7}"/>`).join('');
  return `<g class="bells"><path d="M-58 -58A27 27 0 0 1 -14 -80ZM58 -58A27 27 0 0 0 14 -80Z" fill="${INK}"/><path d="M-7 -92H7V-76H-7Z" fill="${INK}"/></g>
  <path d="M-46 60L-62 82M46 60L62 82" stroke="${INK}" stroke-width="13" stroke-linecap="round"/>
  <circle r="74" fill="${INK}"/><circle r="61" fill="${CREAM}"/>${ticks}
  <path d="M0 0L-1 -58A58 58 0 0 1 ${(58 * Math.sin((40 * Math.PI) / 180)).toFixed(1)} ${(-58 * Math.cos((40 * Math.PI) / 180)).toFixed(1)}Z" fill="${MUST}" opacity=".9"/>
  <path d="M0 8V-30" stroke="${INK}" stroke-width="12" stroke-linecap="round" transform="rotate(${ha})"/>
  <path d="M0 10V-46" stroke="${RED}" stroke-width="8" stroke-linecap="round" transform="rotate(${ma})"/><circle r="8" fill="${INK}"/>`;
};

/** Die-cut sticker lockup. */
export const logo = (h = 1, m = 20) => {
  const letters = `<path d="${SMALL}" transform="translate(28 180)"/><path d="${H}" transform="translate(24 358)"/><path d="${URS}" transform="translate(386 358)"/>`;
  return `<svg class="logo" viewBox="0 0 962 408" role="img" aria-label="Small Hours">
  <g fill="${CREAM}" stroke="${CREAM}" stroke-width="42" stroke-linejoin="round">${letters}<circle cx="300" cy="286" r="80"/><path d="M242 228L286 196H314L358 228ZM240 366H360V330H240Z"/><path d="M60 80H900V340H60Z" stroke="none"/></g>
  <g fill="${MUST}" transform="translate(7 6)" class="logo-plate">${letters}</g>
  <path d="${SMALL}" transform="translate(28 180)" fill="${INK}"/>
  <g fill="${RED}"><path d="${H}" transform="translate(24 358)"/><path d="${URS}" transform="translate(386 358)"/></g>
  <g transform="translate(299 286)">${alarmO(h, m)}</g></svg>`;
};

/** Halftone fade: rows of dots growing downward. */
const halftone = (x: number, y: number, w: number, rows: number, step: number, r0: number, r1: number, fill: string) => {
  let d = '';
  for (let j = 0; j < rows; j++) {
    const r = r0 + ((r1 - r0) * j) / Math.max(1, rows - 1);
    if (r < 0.25) continue;
    for (let i = 0; i <= w / step; i++) {
      const cx = x + i * step + (j % 2 ? step / 2 : 0), cy = y + (j * step) / 2;
      d += `M${(cx - r).toFixed(1)} ${cy.toFixed(1)}a${r.toFixed(2)} ${r.toFixed(2)} 0 1 0 ${(2 * r).toFixed(2)} 0a${r.toFixed(2)} ${r.toFixed(2)} 0 1 0 ${(-2 * r).toFixed(2)} 0`;
    }
  }
  return `<path d="${d}" fill="${fill}"/>`;
};

/** Little tin racer that drives across every label. */
const racer = (x: number, y: number, body: string, dark: string, s = 1) => `<g transform="translate(${x} ${y}) scale(${s})">
  <path d="M-30 -5C-30 -13 -20 -17 -8 -17L-4 -23H4L6 -17C18 -17 29 -12 32 -5Z" fill="${body}"/><circle cx="-1" cy="-24" r="4.6" fill="${body}"/>
  <circle cx="-17" cy="-6" r="7.4" fill="${dark}"/><circle cx="18" cy="-6" r="7.4" fill="${dark}"/><circle cx="-17" cy="-6" r="2.6" fill="${body}"/><circle cx="18" cy="-6" r="2.6" fill="${body}"/></g>`;

const tapeRoad = (y: number, fill: string) => `<path d="M-10 ${y}H330V${y + 5}H-10Z" fill="${fill}"/><path d="M-10 ${y + 22}H330V${y + 28}H-10Z" fill="${fill}"/>`;

const workbench = () => `
  <rect width="320" height="300" fill="${MUST}"/>
  ${halftone(0, 0, 330, 20, 11, 3.6, 0, INK)}
  <path d="M130 84L206 120L236 226H-20Z" fill="${CREAM}"/>
  ${halftone(-4, 172, 236, 10, 9, 0, 2.6, MUST)}
  <g stroke="${INK}" stroke-width="9" stroke-linecap="round" fill="none"><path d="M270 222L296 142L196 58"/></g>
  <circle cx="296" cy="142" r="10" fill="${INK}"/><circle cx="296" cy="142" r="3.6" fill="${MUST}"/>
  <path d="M242 226C242 212 252 206 270 206S298 212 298 226Z" fill="${INK}"/>
  <g transform="translate(194 60) rotate(27)"><path d="M-15 -16H15L20 -2L44 44H-44L-20 -2Z" fill="${INK}"/><path d="M-37 44H37A37 13 0 0 1 -37 44Z" fill="${RED}"/><path d="M-11 4L-27 38" stroke="${CREAM}" stroke-width="4" stroke-linecap="round"/><circle cy="-18" r="9" fill="${INK}"/></g>
  <g transform="translate(2.4 -1.8)" fill="${RED}"><path d="M22 226V210C22 203 28 201 38 201H64C92 200 94 180 116 180C140 180 146 199 170 201L206 204V226Z"/></g>
  <path d="M22 226V210C22 203 28 201 38 201H64C92 200 94 180 116 180C140 180 146 199 170 201L206 204V226Z" fill="none" stroke="${INK}" stroke-width="3.4" stroke-linejoin="round"/>
  <path d="M30 218H198" stroke="${CREAM}" stroke-width="2.5"/>
  <path d="M47 201C50 190 42 186 42 174A15 15 0 0 1 72 174C72 186 64 190 67 201Z" fill="${INK}"/><path d="M50 170A8 8 0 0 1 57 164" stroke="${CREAM}" stroke-width="2.6" fill="none" stroke-linecap="round"/>
  <path d="M158 201C164 184 160 172 146 158C156 148 178 148 184 162C190 178 184 188 196 203Z" fill="${INK}"/>
  <path d="M104 196L132 142L144 148L122 198Z" fill="${INK}"/><circle cx="125" cy="172" r="5" fill="${MUST}"/>
  <path d="M100 188C84 172 76 158 80 142C85 122 112 124 112 141C112 154 96 155 95 144" fill="none" stroke="${INK}" stroke-width="10" stroke-linecap="round"/><path d="M100 188C84 172 76 158 80 142C85 122 112 124 112 141C112 154 96 155 95 144" fill="none" stroke="${CREAM}" stroke-width="5.4" stroke-linecap="round"/>
  <path d="M0 226H320V300H0Z" fill="${INK}"/>${tapeRoad(250, CREAM)}${racer(232, 272, RED, CREAM, 1.15)}
  <path d="M120 263H176M94 263H108" stroke="${MUST}" stroke-width="3" stroke-linecap="round"/>`;

const star = (x: number, y: number, r: number) => `<path d="M${x} ${y - r}Q${x} ${y} ${x + r} ${y}Q${x} ${y} ${x} ${y + r}Q${x} ${y} ${x - r} ${y}Q${x} ${y} ${x} ${y - r}Z" fill="${CREAM}"/>`;

const kitchen = () => {
  let check = '';
  for (let i = 0; i < 17; i++) for (let j = 0; j < 2; j++) if ((i + j) % 2 === 0) check += `M${i * 20 - 6} ${226 + j * 10}h20v10h-20z`;
  return `
  <rect width="320" height="300" fill="${INK}"/>
  <circle cx="190" cy="108" r="88" fill="${CREAM}"/>
  <g fill="${MUST}" opacity=".55"><circle cx="232" cy="70" r="13"/><circle cx="152" cy="58" r="8"/><circle cx="246" cy="112" r="7"/><circle cx="214" cy="42" r="5"/><circle cx="172" cy="88" r="5"/></g>
  <g clip-path="url(#moon)">${halftone(98, 96, 190, 19, 9.4, 0, 3.3, MUST)}</g>
  <clipPath id="moon"><circle cx="190" cy="108" r="88"/></clipPath>
  ${star(46, 58, 13)}${star(84, 118, 7)}${star(294, 40, 8)}${star(28, 146, 6)}${star(298, 170, 9)}${star(96, 30, 5)}
  <path d="M216 136C198 118 230 104 214 84C202 68 226 58 216 40" fill="none" stroke="${INK}" stroke-width="5.5" stroke-linecap="round"/><path d="M238 122C226 108 246 98 236 82" fill="none" stroke="${INK}" stroke-width="5.5" stroke-linecap="round"/>
  <g transform="translate(2 -1.6)" fill="${RED}"><path d="M60 176C60 144 88 132 116 132S172 144 172 176C172 204 156 220 146 226H86C76 220 60 204 60 176Z"/><path d="M164 186C190 184 186 158 206 140L224 144C214 168 214 206 162 212Z"/></g>
  <path d="M66 160C28 142 12 196 72 206" fill="none" stroke="${RED}" stroke-width="12" stroke-linecap="round"/>
  <path d="M84 136C90 120 142 120 148 136Z" fill="${MUST}"/><circle cx="116" cy="117" r="8.5" fill="${MUST}"/>
  <path d="M62 170C80 178 152 178 170 170V188C152 197 80 197 62 188Z" fill="${CREAM}"/>
  <g fill="${INK}">${[78, 97, 116, 135, 154].map((x, i) => `<circle cx="${x}" cy="${[181, 184, 185, 184, 181][i]}" r="4.6"/>`).join('')}</g>
  <path d="M74 158C78 150 84 146 92 143" stroke="${CREAM}" stroke-width="5" stroke-linecap="round" fill="none"/>
  <path d="M0 226H320V300H0Z" fill="${CREAM}"/><path d="${check}" fill="${RED}"/><path d="M0 246H320V300H0Z" fill="${MUST}"/>${tapeRoad(253, CREAM)}${racer(226, 275, INK, CREAM, 1.15)}
  <path d="M114 266H170M88 266H102" stroke="${INK}" stroke-width="3" stroke-linecap="round"/>`;
};

const study = () => {
  const cx = 104, cy = 226; let rays = '';
  for (let i = 0; i < 13; i++) {
    const a = (-180 + i * 15) * (Math.PI / 180), b = a + 0.13, R = 420;
    rays += `M${cx} ${cy}L${(cx + R * Math.cos(a)).toFixed(1)} ${(cy + R * Math.sin(a)).toFixed(1)}L${(cx + R * Math.cos(b)).toFixed(1)} ${(cy + R * Math.sin(b)).toFixed(1)}Z`;
  }
  return `
  <rect width="320" height="300" fill="${RED}"/><path d="${rays}" fill="${MUST}"/>
  <circle cx="${cx}" cy="${cy}" r="96" fill="${CREAM}"/><circle cx="${cx + 1.6}" cy="${cy - 1.4}" r="80" fill="${MUST}"/>
  <g transform="translate(0 0)">${halftone(24, 168, 152, 13, 9, 0, 3, RED)}</g>
  <g transform="translate(-4 226) scale(1.14) translate(0 -238)"><path d="M118 238V227Q118 220 126 220H226Q234 220 234 227V238Z" fill="${INK}"/><path d="M132 220C132 208 146 206 151 198H202C206 206 220 208 220 220Z" fill="${INK}"/>
  <path d="M149 199C150 180 178 170 177 146C170 158 158 158 147 166C140 172 134 173 128 169C120 167 114 160 117 152C119 144 124 138 127 128C130 116 140 106 150 98L152 78L168 92C200 92 222 120 220 156C219 176 208 188 204 199Z" fill="${INK}"/>
  <path d="M146 118Q153 110 160 116Q153 122 146 118Z" fill="${CREAM}"/><path d="M122 157L136 153" stroke="${CREAM}" stroke-width="3" stroke-linecap="round"/><circle cx="128" cy="143" r="2.2" fill="${CREAM}"/>
  <path d="M176 102C196 108 208 128 207 152M184 122C194 130 198 142 196 158M208 170C206 180 200 188 196 194" fill="none" stroke="${CREAM}" stroke-width="3.2" stroke-linecap="round"/>
  <path d="M136 213.500H216" stroke="${CREAM}" stroke-width="2.6"/><path d="M124 229H228" stroke="${CREAM}" stroke-width="2.6"/></g>
  <g transform="translate(12 0)"><path d="M0 208H96V226H0Z" fill="${INK}"/><path d="M8 191H88V208H8Z" fill="${CREAM}" stroke="${INK}" stroke-width="3"/><path d="M12 208V226M20 208V226M84 208V226" stroke="${MUST}" stroke-width="3"/><path d="M18 191V208M76 191V208" stroke="${RED}" stroke-width="4"/></g>
  <path d="M0 226H320V300H0Z" fill="${INK}"/><path d="M0 233H320" stroke="${MUST}" stroke-width="2.500"/>${tapeRoad(250, CREAM)}${racer(226, 272, MUST, CREAM, 1.15)}
  <path d="M114 263H170M88 263H102" stroke="${RED}" stroke-width="3" stroke-linecap="round"/>`;
};

const ART: Record<TrackId, () => string> = { workbench, kitchen, study };
export const trackArt = (id: TrackId) => { const k = `m${++uid}`; return `<svg class="art" viewBox="0 0 320 300" preserveAspectRatio="xMidYMax slice" aria-hidden="true">${ART[id]().replace(/moon/g, k)}</svg>`; };

/** Tin badge with a scalloped rim; `on` = earned. */
export const medalPip = (on: boolean) => {
  let d = ''; const n = 14;
  for (let i = 0; i < n * 2; i++) { const a = (i * Math.PI) / n, r = i % 2 ? 10.2 : 12; d += `${i ? 'L' : 'M'}${(14 + r * Math.sin(a)).toFixed(2)} ${(14 - r * Math.cos(a)).toFixed(2)}`; }
  return on
    ? `<svg class="pip on" viewBox="0 0 28 28" aria-hidden="true"><path d="${d}Z" fill="${INK}"/><circle cx="14" cy="14" r="8.8" fill="${MUST}"/><path d="M14 9V14L17.500 16.500" stroke="${INK}" stroke-width="2.200" fill="none" stroke-linecap="round"/></svg>`
    : `<svg class="pip" viewBox="0 0 28 28" aria-hidden="true"><circle cx="14" cy="14" r="9.500" fill="none" stroke="currentColor" stroke-width="1.600" stroke-dasharray="2.600 2.600"/></svg>`;
};

/** Wind-up key, horizontal, shaft to the right. */
export const windKey = (fill = 'currentColor') => `<svg class="wkey" viewBox="0 0 64 40" aria-hidden="true"><path fill="${fill}" fill-rule="evenodd" d="M30 16C28 6 22 0 14 0C5 0 0 6 0 13C0 17 2 19 4 20C2 21 0 23 0 27C0 34 5 40 14 40C22 40 28 34 30 24H64V16ZM14 8A6 6 0 1 1 13.900 8ZM14 21A6 6 0 1 1 13.900 21Z"/></svg>`;

/** Loading clock: JS turns .hand, .sector and .turn. */
export const windClock = () => {
  const ticks = Array.from({ length: 60 }, (_, i) => `<path d="M0 -${i % 5 ? 88 : 82}V-94" transform="rotate(${i * 6})" stroke="${INK}" stroke-width="${i % 5 ? 1.6 : 5}"/>`).join('');
  return `<svg class="windclock" viewBox="-170 -170 340 330" aria-hidden="true">
  <g class="turn-wrap"><g class="turn"><path transform="translate(0 0)" fill="${RED}" fill-rule="evenodd" d="M-9 0C-58 6 -66 -34 -40 -42C-18 -48 -9 -26 -9 -14H9C9 -26 18 -48 40 -42C66 -34 58 6 9 0ZM-36 -12A11 11 0 1 0 -36.100 -12ZM36 -12A11 11 0 1 0 36.100 -12Z"/></g><path d="M-8 -16H8V26H-8Z" fill="${RED}"/></g>
  <path d="M-92 -92A40 40 0 0 1 -26 -124ZM92 -92A40 40 0 0 0 26 -124Z" fill="${MUST}"/>
  <path d="M-74 92L-98 128M74 92L98 128" stroke="${CREAM}" stroke-width="17" stroke-linecap="round"/>
  <circle r="120" fill="${CREAM}"/><circle r="108" fill="none" stroke="${INK}" stroke-width="3"/>${ticks}
  <path class="sector" fill="${MUST}"/>
  <path d="M0 14V-48" stroke="${INK}" stroke-width="13" stroke-linecap="round" transform="rotate(40)"/>
  <path class="hand" d="M0 20V-80" stroke="${RED}" stroke-width="8" stroke-linecap="round"/><circle r="10" fill="${INK}"/></svg>`;
};
export const sectorPath = (p: number, r = 76) => {
  if (p >= 0.999) return `M0 -${r}A${r} ${r} 0 1 1 -0.010 -${r}Z`;
  const a = p * Math.PI * 2;
  return `M0 0V-${r}A${r} ${r} 0 ${p > 0.5 ? 1 : 0} 1 ${(r * Math.sin(a)).toFixed(2)} ${(-r * Math.cos(a)).toFixed(2)}Z`;
};

/** Rubber stamp for a race result. */
export const stamp = (big: string, ring: string, color = RED) => {
  const id = `s${++uid}`, text = `${ring} · `.repeat(2).toUpperCase();
  return `<svg class="stamp" viewBox="0 0 200 200" aria-hidden="true"><defs><path id="${id}" d="M100 100m-74 0a74 74 0 1 1 148 0a74 74 0 1 1 -148 0"/></defs>
  <g fill="none" stroke="${color}"><circle cx="100" cy="100" r="94" stroke-width="6"/><circle cx="100" cy="100" r="62" stroke-width="3"/></g>
  <text fill="${color}" class="stamp-ring" textLength="455" lengthAdjust="spacingAndGlyphs"><textPath href="#${id}">${text}</textPath></text>
  <text x="100" y="101" fill="${color}" class="stamp-big" text-anchor="middle" dominant-baseline="central">${big}</text></svg>`;
};

export const icon = {
  pause: `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 4H10V20H6ZM14 4H18V20H14Z" fill="currentColor"/></svg>`,
  prev: `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M17 2L5 12L17 22Z" fill="currentColor"/></svg>`,
  next: `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M7 2L19 12L7 22Z" fill="currentColor"/></svg>`,
  lock: `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M7 10V7A5 5 0 0 1 17 7V10H19V21H5V10ZM9.500 10H14.500V7A2.500 2.500 0 0 0 9.500 7Z" fill="currentColor" fill-rule="evenodd"/></svg>`,
  phone: `<svg viewBox="0 0 64 40" aria-hidden="true"><path d="M4 4H22V36H4ZM8 8V30H18V8Z" fill="currentColor" fill-rule="evenodd"/><path d="M27 13C34 9 38 12 39 18M39 18L34 16M39 18L42 13" fill="none" stroke="currentColor" stroke-width="2.600"/><path d="M30 22H62V38H30ZM36 25V35H56V25Z" fill="${RED}" fill-rule="evenodd"/></svg>`,
};

const cap = (x: number, y: number, w: number, label: string, on = false) => `<rect x="${x}" y="${y}" width="${w}" height="30" fill="${on ? RED : CREAM}" stroke="${INK}" stroke-width="2.600"/><path d="M${x} ${y + 30}H${x + w}V${y + 34}H${x}Z" fill="${INK}"/><text x="${x + w / 2}" y="${y + 21}" text-anchor="middle" class="cap-t" fill="${on ? CREAM : INK}">${label}</text>`;
const arrow = (x: number, y: number, r: number, on = false) => `<rect x="${x}" y="${y}" width="30" height="30" fill="${on ? RED : CREAM}" stroke="${INK}" stroke-width="2.600"/><path d="M${x} ${y + 30}H${x + 30}V${y + 34}H${x}Z" fill="${INK}"/><path d="M0 -7L7 5H-7Z" transform="translate(${x + 15} ${y + 15}) rotate(${r})" fill="${on ? CREAM : INK}"/>`;
/** How-to figures. */
export const how = {
  keysSteer: () => `<svg viewBox="0 0 150 80">${arrow(42, 40, -90, true)}${arrow(78, 40, 90, true)}</svg>`,
  keysGas: () => `<svg viewBox="0 0 150 80">${arrow(60, 4, 0, true)}${arrow(60, 42, 180)}</svg>`,
  keysDrift: (space: string) => `<svg viewBox="0 0 150 80">${cap(14, 26, 122, space, true)}</svg>`,
  padSteer: () => `<svg viewBox="0 0 150 80"><circle cx="75" cy="40" r="32" fill="none" stroke="${INK}" stroke-width="2.600"/><circle cx="84" cy="40" r="19" fill="${RED}"/><path d="M34 32L24 40L34 48ZM116 32L126 40L116 48Z" fill="${INK}"/></svg>`,
  padGas: () => `<svg viewBox="0 0 150 80">${cap(80, 24, 54, 'RT', true)}${cap(16, 24, 54, 'LT')}</svg>`,
  padDrift: () => `<svg viewBox="0 0 150 80"><circle cx="75" cy="40" r="26" fill="${RED}" stroke="${INK}" stroke-width="2.600"/><text x="75" y="50" text-anchor="middle" class="cap-t" style="font-size:30px" fill="${CREAM}">A</text></svg>`,
  touchSteer: () => `<svg viewBox="0 0 150 80"><path d="M14 40H136" stroke="${INK}" stroke-width="2.600"/><path d="${Array.from({ length: 11 }, (_, i) => `M${20 + i * 11} 40v${i % 5 ? 8 : 14}`).join('')}" stroke="${INK}" stroke-width="2.600"/><circle cx="98" cy="36" r="21" fill="${RED}"/><path d="M26 18L16 26L26 34M124 18L134 26L124 34" fill="none" stroke="${INK}" stroke-width="3"/></svg>`,
  touchDrift: (t: string) => `<svg viewBox="0 0 150 80"><circle cx="75" cy="40" r="35" fill="${RED}"/><circle cx="75" cy="40" r="30" fill="none" stroke="${CREAM}" stroke-width="1.600"/><text x="75" y="47" text-anchor="middle" class="cap-t" fill="${CREAM}">${t}</text></svg>`,
  touchBrake: (t: string) => `<svg viewBox="0 0 150 80"><circle cx="75" cy="40" r="28" fill="${CREAM}" stroke="${INK}" stroke-width="2.600"/><text x="75" y="46" text-anchor="middle" class="cap-t" style="font-size:16px" fill="${INK}">${t}</text></svg>`,
};

/** Track as an ink line fitted to a w×h box. Returns the markup pieces and the world→map transform. */
export function mapInk(path: TrackPath, w: number, h: number, pad: number) {
  const n = 120, pts = Array.from({ length: n }, (_, i) => path.at((i / n) * path.length));
  const xs = pts.map((p) => p.x), zs = pts.map((p) => p.z);
  const x0 = Math.min(...xs), x1 = Math.max(...xs), z0 = Math.min(...zs), z1 = Math.max(...zs);
  const k = Math.min((w - pad * 2) / (x1 - x0), (h - pad * 2) / (z1 - z0));
  const ox = w / 2 - (k * (x0 + x1)) / 2, oy = h / 2 - (k * (z0 + z1)) / 2;
  const tx = (x: number) => ox + x * k, ty = (z: number) => oy + z * k;
  const d = pts.map((p, i) => `${i ? 'L' : 'M'}${tx(p.x).toFixed(1)} ${ty(p.z).toFixed(1)}`).join('') + 'Z';
  const s = pts[0], nx = -s.tz * 5, ny = s.tx * 5;
  const start = `M${(tx(s.x) - nx).toFixed(1)} ${(ty(s.z) - ny).toFixed(1)}L${(tx(s.x) + nx).toFixed(1)} ${(ty(s.z) + ny).toFixed(1)}`;
  return { d, start, tx, ty };
}
