// Placeholder characters and backgrounds in the same flat style as the sample story.
// The drawing functions return SVG text that Godot can read: paths, circles, gradients, strokes and opacity.
// The dialogs use the page’s own <dialog id="dlg"> and resolve with the look the writer chose.

export const POSES = [
  ['neutral', 'Neutral'], ['happy', 'Happy'], ['shy', 'Shy'], ['upset', 'Upset'],
  ['surprised', 'Surprised'], ['thinking', 'Thinking'], ['laughing', 'Laughing'], ['serious', 'Serious'],
];
export const SKINS = ['#ffe2cf', '#f5cba7', '#e9b48f', '#c98a62', '#a86b47', '#8d5238', '#6b3d28', '#4a2a1c'];
export const HAIR_COLOURS = ['#2b1830', '#5a3825', '#8a5a2b', '#d9a441', '#b8552e', '#7a7d8c', '#c2415f', '#2440e0'];
export const TOPS = ['#c2415f', '#2440e0', '#2f8f9d', '#e8a13a', '#f7f1e3', '#2f7d32', '#6a4bc4', '#2b1830'];
export const TRIMS = ['#fffaf8', '#2b1830', '#ffd0d8', '#e8a13a', '#2440e0', '#2f8f9d'];
export const HAIR_STYLES = [['long', 'Long'], ['short', 'Short'], ['bun', 'Bun'], ['ponytail', 'Ponytail'], ['curly', 'Curly'], ['bob', 'Bob'], ['shaved', 'Shaved'], ['braids', 'Braids'], ['afro', 'Afro'], ['spiky', 'Spiky']];
export const CLOTHES = [['jacket', 'Jacket'], ['jumper', 'Jumper'], ['shirt', 'Shirt'], ['hoodie', 'Hoodie'], ['dress', 'Dress'], ['apron', 'Apron']];
export const EXTRAS = [['glasses', 'Glasses'], ['freckles', 'Freckles'], ['beard', 'Beard'], ['earrings', 'Earrings'], ['hat', 'Hat']];
export const BUILDS = [['slight', 'Slight'], ['average', 'Average'], ['broad', 'Broad']];
export const PLACES = [['bedroom', 'Bedroom'], ['classroom', 'Classroom'], ['street', 'Street'], ['park', 'Park'], ['beach', 'Beach'], ['forest', 'Forest'], ['cafe', 'Café'], ['office', 'Office'], ['kitchen', 'Kitchen'], ['rooftop', 'Rooftop'], ['train', 'Train'], ['shrine', 'Shrine']];
export const TIMES = [['day', 'Day'], ['evening', 'Evening'], ['night', 'Night']];
export const PALETTES = {
  rose: { name: 'Rose', main: '#c2415f', accent: '#ffd0d8', soft: '#f6dfe4' },
  sea: { name: 'Sea', main: '#2f8f9d', accent: '#d9f3f7', soft: '#e3f4f1' },
  moss: { name: 'Moss', main: '#5b8c4a', accent: '#f3ecd0', soft: '#eef3e0' },
  ember: { name: 'Ember', main: '#b0562e', accent: '#ffd27a', soft: '#f6dfc0' },
  plum: { name: 'Plum', main: '#6a4bc4', accent: '#cfb6d6', soft: '#ece4f5' },
  stone: { name: 'Stone', main: '#6f7385', accent: '#e8a13a', soft: '#e6e7ec' },
};

const INK = '#2b1830', MOUTH = '#a3243f', BLUSH = '#ff7d8c', GOLD = '#e8a13a';
const BODY = { slight: 52, average: 46, broad: 38 }, ARM = { slight: 20, average: 24, broad: 28 };
const pick = list => list[Math.floor(Math.random() * list.length)];
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => `&#${c.charCodeAt()};`);
const pathEl = (d, fill, more = '') => `<path d="${d}" fill="${fill}"${more}/>`;
const line = (d, colour, width, more = '') => `<path d="${d}" fill="none" stroke="${colour}" stroke-width="${width}" stroke-linecap="round"${more}/>`;
const dot = (x, y, r, fill, more = '') => `<circle cx="${x}" cy="${y}" r="${r}" fill="${fill}"${more}/>`;
// Dark skin gets light features and a rim round the eyes, so the face still reads.
const isDark = hex => { const [r, g, b] = [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16) / 255); return 0.2126 * r + 0.7152 * g + 0.0722 * b < 0.4; };

function hairBack(style, c) {
  switch (style) {
    case 'long': return pathEl('M52 92C48 30 152 30 148 92C150 140 160 180 152 214C120 226 80 226 48 214C40 180 50 140 52 92Z', c);
    case 'bun': return dot(100, 30, 17, c);
    case 'ponytail': return pathEl('M130 72C170 80 178 140 164 186C158 150 150 118 134 100Z', c);
    case 'curly': return [[70, 64, 16], [92, 50, 18], [114, 50, 18], [134, 62, 16], [56, 92, 14], [144, 92, 14], [52, 120, 14], [148, 120, 14], [60, 146, 12], [140, 146, 12]].map(([x, y, r]) => dot(x, y, r, c)).join('');
    case 'bob': return pathEl('M50 96C44 34 156 34 150 96C152 124 152 146 146 152C130 158 70 158 54 152C48 146 48 124 50 96Z', c);
    case 'afro': return dot(100, 84, 60, c);
    default: return '';
  }
}

function hairFront(style, c) {
  const cap = pathEl('M58 94C52 40 148 40 142 94C136 80 124 70 112 68C98 80 80 78 66 72C62 78 60 86 58 94Z', c);
  switch (style) {
    case 'long': return pathEl('M56 96C50 36 150 36 144 96C139 82 132 74 122 70C108 82 84 82 72 74C64 80 59 88 56 96Z', c);
    case 'short': case 'bun': case 'ponytail': return cap;
    case 'bob': return pathEl('M52 96C46 40 154 40 148 96C140 80 128 74 100 74C72 74 60 80 52 96Z', c);
    case 'curly': return [[80, 58, 10], [104, 52, 10], [124, 60, 9]].map(([x, y, r]) => dot(x, y, r, c)).join('');
    case 'shaved': return pathEl('M62 84C64 62 136 62 138 84C130 72 70 72 62 84Z', c, ' opacity=".35"');
    case 'braids': return cap + line('M56 98C48 130 54 170 60 204M144 98C152 130 146 170 140 204', c, 12) + dot(60, 208, 6, GOLD) + dot(140, 208, 6, GOLD);
    case 'spiky': return pathEl('M56 86L50 52L70 66L76 36L92 56L104 30L114 56L130 36L132 66L150 52L144 86C134 70 118 62 100 62C82 62 66 70 56 86Z', c);
    default: return '';
  }
}

function clothing(kind, b, top, trim) {
  const R = 200 - b;
  switch (kind) {
    case 'jacket': return pathEl('M86 160L100 206L114 160Z', trim) + pathEl('M86 160L100 206L84 300H70Z M114 160L100 206L116 300H130Z', INK, ' fill-opacity=".14"');
    case 'jumper': return pathEl('M85 158Q100 178 115 158L116 170Q100 190 84 170Z', trim) + pathEl(`M${b + 1} 282H${R - 1}V300H${b + 1}Z`, trim);
    case 'shirt': return pathEl('M84 160L100 186L92 158ZM116 160L100 186L108 158Z', trim) + line('M100 186V300', INK, 2.4, ' stroke-opacity=".25"') + [214, 244, 274].map(y => dot(100, y, 2.6, trim)).join('');
    case 'hoodie': return line('M94 164L92 190M106 164L108 190', trim, 2.4) + pathEl('M72 250H128L124 276H76Z', INK, ' fill-opacity=".14"') + pathEl(`M${b + 1} 288H${R - 1}V300H${b + 1}Z`, trim);
    case 'dress': return pathEl(`M${b + 6} 206Q100 226 ${R - 6} 206L${R + 8} 300H${b - 8}Z`, top) + line(`M${b + 6} 206Q100 226 ${R - 6} 206`, trim, 5) + pathEl(`M${b - 8} 290H${R + 8}V300H${b - 8}Z`, trim);
    case 'apron': return line('M86 164L84 178M114 164L116 178', INK, 2.4, ' stroke-opacity=".35"') + pathEl('M82 178H118L126 300H74Z', trim);
    default: return '';
  }
}

// Arms are drawn in the sleeve colour, with a round hand in the skin colour, as in the sample.
function arms(pose, b, sleeve, skin, width) {
  const R = 200 - b, arm = d => line(d, sleeve, width), hand = (x, y) => dot(x, y, 12, skin);
  const down = line(`M${b + 16} 214L${b + 14} 300M${R - 16} 214L${R - 14} 300`, INK, 3, ' stroke-opacity=".18"');
  switch (pose) {
    case 'happy': return down + arm(`M${R - 14} 196Q${R + 30} 196 ${R + 20} 142`) + hand(R + 19, 122);
    case 'thinking': return down + arm(`M${b + 16} 224Q104 262 116 178`) + hand(114, 152);
    case 'shy': return arm(`M${b + 14} 214Q${b + 26} 270 98 262`) + arm(`M${R - 14} 214Q${R - 26} 270 104 262`) + hand(101, 264);
    case 'upset': return line(`M${R - 12} 220Q100 258 ${b + 14} 238`, INK, width + 2, ' stroke-opacity=".18"') + arm(`M${b + 12} 220Q100 262 ${R - 14} 236`) + arm(`M${R - 12} 218Q100 256 ${b + 16} 234`);
    case 'laughing': return arm(`M${b + 12} 210Q${b - 18} 236 ${b - 8} 262`) + arm(`M${R - 12} 210Q${R + 18} 236 ${R + 8} 262`) + hand(b - 8, 262) + hand(R + 8, 262);
    default: return down;
  }
}

// The eyes, brows, mouth and blush for each pose. feat is the colour of lines, rim the eye outline.
function face(pose, feat, rim) {
  const brow = d => line(d, feat, 2.6);
  const mouthLine = d => line(d, feat, 3);
  const open = (rx, ry) => [82, 118].map(x => `<ellipse cx="${x}" cy="100" rx="${rx}" ry="${ry}" fill="${INK}"${rim}/><circle cx="${x + 2}" cy="96" r="2.4" fill="#fff"/>`).join('');
  const smile = line('M74 101Q82 91 90 101M110 101Q118 91 126 101', feat, 3.5);
  const down = line('M74 98Q82 106 90 98M110 98Q118 106 126 98', feat, 3.5);
  const blush = `<ellipse cx="74" cy="114" rx="8" ry="4.5" fill="${BLUSH}" opacity=".6"/><ellipse cx="126" cy="114" rx="8" ry="4.5" fill="${BLUSH}" opacity=".6"/>`;
  const neutralBrows = brow('M73 85Q82 80 91 85M109 85Q118 80 127 85');
  switch (pose) {
    case 'happy': return smile + blush + neutralBrows + pathEl('M88 115Q100 133 112 115Z', MOUTH);
    case 'laughing': return smile + blush + brow('M73 84Q82 80 91 84M109 84Q118 80 127 84') + pathEl('M84 116Q100 140 116 116Z', MOUTH) + pathEl('M92 127Q100 134 108 127Q100 123 92 127Z', BLUSH);
    case 'shy': return down + blush + brow('M74 90Q82 84 90 88M110 88Q118 84 126 90') + mouthLine('M94 120Q100 124 106 120');
    case 'upset': return open(5.5, 8.5) + brow('M74 80L90 88M126 80L110 88') + mouthLine('M90 124Q100 115 110 124');
    case 'surprised': return open(6.6, 10.2) + brow('M73 80Q82 74 91 80M109 80Q118 74 127 80') + `<ellipse cx="100" cy="122" rx="5" ry="7" fill="${MOUTH}"/>`;
    case 'thinking': return open(5.5, 8.5) + brow('M73 86L91 86M109 80Q118 75 127 81') + mouthLine('M93 121L107 119');
    case 'serious': return open(5.5, 8.5) + brow('M74 84H90M110 84H126') + mouthLine('M92 122H108');
    default: return open(5.5, 8.5) + neutralBrows + mouthLine('M90 118Q100 125 110 118');
  }
}

// Draws a character in the sample’s 200 by 300 box. head crops to the head and shoulders for small pictures.
export function character(look, pose = 'neutral', head = false) {
  const { skin, hair, hairStyle, top, trim, clothes, extras, build } = look;
  const b = BODY[build], R = 200 - b, dk = isDark(skin), feat = dk ? '#fff4ec' : INK;
  const rim = dk ? ' stroke="#fff4ec" stroke-width="1.6"' : '';
  const on = x => extras.includes(x);
  const freckles = [[74, 110], [80, 114], [86, 108], [114, 108], [120, 114], [126, 110]].map(([x, y]) => dot(x, y, 1.6, INK, ' opacity=".35"')).join('');
  const hat = pathEl('M56 72C52 36 148 36 144 72C140 64 130 60 100 60C70 60 60 64 56 72Z', top) + pathEl('M53 64H147V74Q100 68 53 74Z', trim);
  const glasses = `<g fill="none" stroke="${feat}" stroke-width="2.4"><circle cx="82" cy="100" r="11"/><circle cx="118" cy="100" r="11"/><path d="M93 100Q100 96 107 100M71 98L62 96M129 98L138 96"/></g>`;
  const earrings = dot(62, 108, 3.4, GOLD) + dot(138, 108, 3.4, GOLD);
  return `<svg xmlns="http://www.w3.org/2000/svg" ${head ? 'width="140" height="150" viewBox="30 8 140 150"' : 'width="800" height="1200" viewBox="0 0 200 300"'}>`
    + hairBack(hairStyle, hair)
    + (clothes === 'hoodie' ? pathEl('M52 118C50 74 150 74 148 118L152 176L48 176Z', top) : '')
    + pathEl('M88 126H112V166Q100 178 88 166Z', skin)
    + pathEl('M88 138H112V146Q100 156 88 146Z', INK, ' fill-opacity=".18"')
    + pathEl(`M${b} 300C${b - 4} 214 ${b + 4} 174 86 160Q100 176 114 160C${R - 4} 174 ${R + 4} 214 ${R} 300Z`, top)
    + pathEl(`M114 160C${R - 4} 174 ${R + 4} 214 ${R} 300H124C130 240 128 190 114 160Z`, INK, ' fill-opacity=".18"')
    + clothing(clothes, b, top, trim)
    + pathEl('M62 86C62 46 138 46 138 86C138 118 118 138 100 141C82 138 62 118 62 86Z', skin)
    + (on('beard') ? pathEl('M64 108C64 140 82 150 100 150C118 150 136 140 136 108C128 124 116 128 100 128C84 128 72 124 64 108Z', hair) : '')
    + (on('freckles') ? freckles : '')
    + arms(pose, b, top, skin, ARM[build])
    + hairFront(hairStyle, hair)
    + (on('hat') ? hat : '')
    + face(pose, feat, rim)
    + (on('glasses') ? glasses : '')
    + (on('earrings') ? earrings : '')
    + '</svg>';
}

// ---------- backgrounds: a 640 by 400 picture, lit by the time of day ----------
const SKY = {
  day: { top: '#6cc3ee', bottom: '#d9f3f7', lit: '#dff3fb', tint: '#ffffff', dim: 0 },
  evening: { top: '#ff9a76', bottom: '#ffe0a3', lit: '#ffd27a', tint: '#ff9a76', dim: 0.16 },
  night: { top: '#1c2452', bottom: '#4a4d8f', lit: '#ffd27a', tint: '#1c2452', dim: 0.4 },
};
const WOOD = '#9b6544', WOOD_DARK = '#7a4c34', GRASS = '#7fbf6e', LEAF = '#5b8c4a', LEAF_DARK = '#3e7a4a', ROAD = '#3a3d52', GLASS = '#cfe9f5';
const STARS = [[60, 40], [150, 70], [250, 30], [330, 90], [420, 40], [520, 70], [600, 30], [40, 150], [600, 160], [120, 130]];
const rect = (x, y, w, h, fill, more = '') => `<rect x="${x}" y="${y}" width="${w}" height="${h}" fill="${fill}"${more}/>`;
const bordered = (x, y, w, h, colour) => `<rect x="${x}" y="${y}" width="${w}" height="${h}" fill="url(#s)" stroke="${colour}" stroke-width="10"/>`;
const sky = time => time === 'night'
  ? STARS.map(([x, y]) => dot(x, y, 2, '#fff', ' opacity=".85"')).join('') + dot(540, 90, 26, '#fdf3cf')
  : time === 'evening' ? dot(520, 150, 44, '#ffd27a', ' opacity=".9"') : dot(540, 90, 34, '#fff1b8');
// Rows of windows; lit on evenings and nights, with some left dark.
const panes = (x, y, cols, rows, time, t) => {
  let s = '';
  for (let i = 0; i < cols; i++) for (let j = 0; j < rows; j++) s += rect(x + i * 26, y + j * 30, 14, 18, time !== 'day' && (i + j) % 3 !== 0 ? t.lit : GLASS);
  return s;
};

const SCENES = {
  bedroom: (p, t, time) => rect(0, 0, 640, 310, p.soft) + rect(0, 310, 640, 90, p.main)
    + rect(222, 42, 216, 10, p.accent) + rect(222, 208, 216, 12, p.accent) + rect(230, 50, 200, 160, 'url(#s)') + rect(326, 50, 8, 160, p.accent)
    + pathEl('M180 36H250Q232 130 200 236H180Z', p.main) + pathEl('M480 36H410Q428 130 460 236H480Z', p.main)
    + rect(0, 250, 200, 80, p.accent, ' rx="18"') + rect(0, 284, 220, 70, p.main, ' rx="14"') + rect(16, 252, 110, 34, '#fffaf8', ' rx="16"')
    + rect(470, 262, 170, 12, WOOD) + rect(486, 274, 12, 90, WOOD_DARK) + rect(616, 274, 12, 90, WOOD_DARK)
    + pathEl('M512 218L526 180H556L570 218Z', p.accent) + line('M540 262V214', '#fdf3cf', 5) + (time === 'day' ? '' : dot(541, 226, 60, t.lit, ' opacity=".2"')),
  classroom: (p, t) => rect(0, 0, 640, 310, p.soft) + rect(0, 230, 640, 80, p.accent, ' opacity=".5"')
    + rect(150, 60, 340, 170, p.main, ' rx="10"') + rect(162, 72, 316, 146, '#2f5e4e', ' rx="6"')
    + line('M200 120H340M200 150H300M200 180H380', '#fdf3cf', 4, ' opacity=".7"')
    + bordered(16, 60, 100, 150, p.accent) + rect(0, 310, 640, 90, '#b98a5b')
    + rect(60, 262, 150, 12, p.main, ' rx="4"') + rect(70, 274, 10, 60, WOOD_DARK) + rect(190, 274, 10, 60, WOOD_DARK)
    + rect(430, 262, 150, 12, p.main, ' rx="4"') + rect(440, 274, 10, 60, WOOD_DARK) + rect(560, 274, 10, 60, WOOD_DARK)
    + dot(560, 110, 26, '#fffaf8', ` stroke="${p.main}" stroke-width="6"`),
  street: (p, t, time) => sky(time) + rect(0, 70, 150, 240, p.main) + rect(160, 36, 130, 274, p.accent) + rect(300, 110, 110, 200, p.soft) + rect(420, 56, 220, 254, p.main)
    + panes(16, 90, 4, 5, time, t) + panes(176, 60, 3, 7, time, t) + panes(316, 130, 3, 5, time, t) + panes(436, 80, 6, 6, time, t)
    + rect(0, 298, 640, 14, p.soft) + rect(0, 310, 640, 90, ROAD) + rect(333, 150, 6, 150, ROAD)
    + (time === 'day' ? '' : dot(336, 146, 30, t.lit, ' opacity=".25"')) + dot(336, 146, 10, t.lit),
  park: (p, t, time) => sky(time) + pathEl('M0 250Q160 190 320 240T640 230V330H0Z', GRASS)
    + rect(90, 230, 10, 100, WOOD_DARK) + dot(96, 196, 44, LEAF) + dot(70, 220, 30, LEAF_DARK)
    + rect(525, 230, 10, 100, WOOD_DARK) + dot(530, 186, 52, LEAF) + dot(560, 220, 30, LEAF_DARK)
    + rect(0, 300, 640, 100, GRASS) + pathEl('M250 400Q300 330 360 310L420 310Q470 340 500 400Z', '#e9d8b4')
    + rect(380, 262, 120, 10, p.accent, ' rx="4"') + rect(392, 272, 8, 36, WOOD_DARK) + rect(480, 272, 8, 36, WOOD_DARK),
  beach: (p, t, time) => sky(time) + rect(0, 190, 640, 110, '#2f8fb5')
    + line('M0 210Q40 198 80 210T160 210T240 210T320 210T400 210T480 210T560 210T640 210', '#fff', 3, ' opacity=".6"')
    + rect(0, 292, 640, 108, '#f3d9a4') + rect(458, 230, 4, 90, WOOD_DARK)
    + pathEl('M400 232Q460 168 520 232Z', p.main) + pathEl('M430 220Q460 186 490 220Z', p.accent)
    + dot(80, 292, 24, '#7a7f90') + dot(108, 300, 16, '#8b8fa0'),
  forest: (p, t, time) => sky(time) + pathEl('M300 0L380 0L300 400L220 400Z', '#fff6c8', ' opacity=".08"')
    + [40, 150, 330, 470, 590].map(x => rect(x, 0, 22, 330, WOOD_DARK)).join('')
    + dot(60, 120, 80, LEAF_DARK) + dot(170, 90, 70, LEAF) + dot(330, 70, 90, LEAF_DARK) + dot(480, 120, 80, LEAF) + dot(600, 110, 70, LEAF_DARK)
    + rect(0, 300, 640, 100, '#3e6b3a') + dot(120, 320, 30, LEAF) + dot(520, 330, 36, LEAF),
  cafe: (p, t, time) => rect(0, 0, 640, 310, p.soft) + bordered(40, 60, 220, 200, p.main) + rect(148, 60, 8, 200, p.main)
    + rect(0, 310, 640, 90, '#b98a5b') + line('M420 0V56M180 0V40', INK, 2)
    + pathEl('M396 88H444L434 60H406Z', p.main) + pathEl('M156 62H204L194 40H166Z', p.main)
    + (time === 'day' ? '' : dot(420, 96, 26, t.lit, ' opacity=".35"') + dot(180, 70, 22, t.lit, ' opacity=".35"'))
    + rect(470, 90, 130, 90, '#2f5e4e', ' rx="6"') + line('M486 116H584M486 138H560M486 160H576', '#fdf3cf', 4)
    + `<ellipse cx="240" cy="300" rx="70" ry="12" fill="${p.main}"/>` + rect(236, 312, 8, 50, WOOD_DARK) + rect(224, 284, 20, 14, '#fffaf8', ' rx="3"')
    + `<ellipse cx="470" cy="330" rx="56" ry="10" fill="${p.main}"/>` + rect(466, 340, 8, 50, WOOD_DARK),
  office: (p, t, time) => rect(0, 0, 640, 310, p.soft) + bordered(40, 50, 250, 170, p.main)
    + pathEl('M60 220V150H92V130H120V160H150V110H190V140H220V120H250V220Z', p.main, ' opacity=".6"')
    + rect(0, 310, 640, 90, '#8a8f9e') + rect(320, 240, 300, 14, WOOD) + rect(336, 254, 10, 56, WOOD_DARK) + rect(604, 254, 10, 56, WOOD_DARK)
    + rect(380, 160, 130, 80, INK, ' rx="6"') + rect(390, 170, 110, 58, '#7fd0dc') + rect(438, 240, 14, 12, INK)
    + rect(40, 280, 44, 30, p.main, ' rx="6"') + dot(62, 250, 28, LEAF) + dot(44, 236, 18, LEAF_DARK) + dot(80, 236, 18, LEAF_DARK),
  kitchen: (p, t, time) => rect(0, 0, 640, 310, p.soft) + rect(0, 110, 640, 130, p.main)
    + line('M160 110V240M320 110V240M480 110V240', INK, 2, ' stroke-opacity=".2"')
    + rect(150, 170, 6, 20, '#fffaf8', ' rx="3"') + rect(310, 170, 6, 20, '#fffaf8', ' rx="3"') + rect(470, 170, 6, 20, '#fffaf8', ' rx="3"')
    + bordered(230, 20, 180, 80, p.accent) + rect(0, 240, 640, 16, '#d8d3c7') + rect(400, 226, 120, 14, INK)
    + rect(0, 310, 640, 90, '#e6dccb') + dot(560, 210, 16, p.accent),
  rooftop: (p, t, time) => sky(time) + rect(0, 250, 640, 60, p.main, ' opacity=".5"') + panes(20, 262, 12, 1, time, t)
    + rect(0, 300, 640, 100, '#5a5d6e') + rect(0, 284, 640, 6, '#8a8f9e')
    + rect(300, 196, 80, 90, p.accent, ' rx="6"') + pathEl('M296 196L340 176L384 196Z', WOOD_DARK) + rect(310, 286, 6, 20, INK) + rect(364, 286, 6, 20, INK)
    + line('M440 300V220M440 240L460 220M440 230L424 214', INK, 3),
  train: (p) => rect(0, 0, 640, 310, p.soft) + rect(0, 0, 640, 50, p.accent)
    + [40, 240, 440].map(x => rect(x, 70, 160, 140, 'url(#s)') + pathEl(`M${x} 190Q${x + 60} 150 ${x + 120} 190V210H${x}Z`, LEAF)).join('')
    + [40, 240, 440].map(x => `<rect x="${x}" y="70" width="160" height="140" fill="none" stroke="${p.main}" stroke-width="10"/>`).join('')
    + rect(0, 64, 640, 5, '#cfb6d6') + rect(0, 310, 640, 90, '#5a5d6e')
    + rect(30, 250, 200, 60, p.main, ' rx="10"') + rect(410, 250, 200, 60, p.main, ' rx="10"')
    + rect(30, 200, 24, 110, p.main, ' rx="8"') + rect(206, 200, 24, 110, p.main, ' rx="8"') + rect(410, 200, 24, 110, p.main, ' rx="8"') + rect(586, 200, 24, 110, p.main, ' rx="8"'),
  shrine: (p, t, time) => sky(time) + dot(60, 200, 60, '#2f5e4e') + dot(590, 210, 70, '#2f5e4e')
    + pathEl('M0 260Q160 220 320 250T640 250V330H0Z', LEAF) + rect(0, 300, 640, 100, '#8b7a64')
    + rect(250, 296, 140, 8, '#a89a86') + rect(230, 304, 180, 8, '#a89a86')
    + rect(196, 130, 22, 180, p.main) + rect(422, 130, 22, 180, p.main) + rect(160, 108, 320, 20, p.main, ' rx="6"') + rect(190, 144, 260, 12, p.main)
    + rect(120, 250, 20, 50, '#9a8c78') + rect(112, 240, 36, 12, '#9a8c78') + rect(500, 250, 20, 50, '#9a8c78') + rect(492, 240, 36, 12, '#9a8c78'),
};

// Draws a place at a time of day in a palette, such as background('cafe', 'evening', 'ember').
export function background(kind = 'bedroom', time = 'day', palette = 'rose') {
  const t = SKY[time] ?? SKY.day, p = PALETTES[palette] ?? PALETTES.rose;
  const scene = SCENES[kind] ?? SCENES.bedroom;
  return '<svg xmlns="http://www.w3.org/2000/svg" width="1920" height="1080" viewBox="0 20 640 360">'
    + `<defs><linearGradient id="s" x2="0" y2="1"><stop stop-color="${t.top}"/><stop offset="1" stop-color="${t.bottom}"/></linearGradient></defs>`
    + rect(0, 0, 640, 400, 'url(#s)') + scene(p, t, time)
    + rect(0, 0, 640, 400, t.tint, ` opacity="${t.dim}"`) + '</svg>';
}

// ---------- the dialogs ----------
const randomLook = () => ({
  skin: pick(SKINS), hair: pick(HAIR_COLOURS), hairStyle: pick(HAIR_STYLES)[0], top: pick(TOPS), trim: pick(TRIMS),
  clothes: pick(CLOTHES)[0], extras: EXTRAS.filter(() => Math.random() < 0.2).map(([v]) => v), build: pick(BUILDS)[0],
});
const randomBackground = () => ({ kind: pick(PLACES)[0], time: pick(TIMES)[0], palette: pick(Object.keys(PALETTES)) });
const src = svg => `data:image/svg+xml,${encodeURIComponent(svg)}`;
const pic = (svg, alt, cls = '') => `<img${cls ? ` class="${cls}"` : ''} src="${src(svg)}" alt="${esc(alt)}" draggable="false">`;
const swatch = (k, v, label, on) => `<button class="mk-sw" style="background:${v}" aria-label="${esc(label)}" aria-pressed="${on}" data-mk="set" data-k="${k}" data-v="${v}"></button>`;
const tile = (k, v, label, svg, on) => `<button class="mk-tile" aria-pressed="${on}" data-mk="set" data-k="${k}" data-v="${v}">${pic(svg, '')}<span>${esc(label)}</span></button>`;
const section = (title, body) => `<section><h3>${title}</h3>${body}</section>`;

// Opens the dialog, redraws it after each tap, and resolves with ok(s) when OK works, or null when cancelled.
function openMaker(cls, s, view, ok) {
  const d = document.getElementById('dlg');
  return new Promise(done => {
    const keyOf = b => [b.dataset.mk, b.dataset.k, b.dataset.v].join('|');
    const paint = focus => {
      const scroll = d.querySelector('.mk-scroll')?.scrollTop ?? 0;
      d.className = cls;
      d.innerHTML = view(s);
      const list = d.querySelector('.mk-scroll');
      if (list) list.scrollTop = scroll;
      const again = [...d.querySelectorAll('[data-mk]')].find(b => keyOf(b) === focus);
      (again ?? d.querySelector('.mk-name') ?? d.querySelector('.pri'))?.focus({ preventScroll: true });
    };
    const finish = value => {
      d.removeEventListener('click', click);
      d.removeEventListener('input', input);
      d.removeEventListener('close', onClose);
      if (d.open) d.close();
      done(value);
    };
    const onClose = () => finish(null);
    const input = ev => { if (ev.target.matches('.mk-name')) s.name = ev.target.value; };
    const click = ev => {
      const b = ev.target.closest('[data-mk]');
      if (!b) return;
      const what = b.dataset.mk;
      if (what === 'cancel') return finish(null);
      if (what === 'ok') {
        const made = ok(s);
        if (made) return finish(made);
        s.warn = true;
        return paint(keyOf(b));
      }
      act(what, b.dataset.k, b.dataset.v, s);
      paint(keyOf(b));
    };
    d.addEventListener('click', click);
    d.addEventListener('input', input);
    d.addEventListener('close', onClose);
    if (!d.open) d.showModal();
    paint();
  });
}
function act(what, k, v, s) {
  if (what === 'set') s.look[k] = v;
  else if (what === 'extra') s.look.extras = s.look.extras.includes(v) ? s.look.extras.filter(x => x !== v) : [...s.look.extras, v];
  else if (what === 'clear') s.look.extras = [];
  else if (what === 'pose') s.pose = v;
  else if (what === 'surprise') s.look = s.roll();
}
const dialogHead = (s, placeholder, label, title) => `<div class="mk-head">${s.name === undefined
  ? `<h2>${title}</h2>`
  : `<input class="mk-name" value="${esc(s.name)}" placeholder="${placeholder}" aria-label="${label}" autocapitalize="words">`}<button class="out" data-mk="surprise">Surprise me</button></div>`;
const footer = (s, word) => `<p class="mk-note" role="status">${s.warn && !(s.name ?? 'x').trim() ? `Give ${word} a name first.` : ''}</p></div>`
  + '<div class="btns"><button class="out" data-mk="cancel">Cancel</button><button class="pri" data-mk="ok">OK</button></div>';

function characterView(s) {
  const l = s.look;
  const small = change => character({ ...l, ...change }, 'neutral', true);
  const full = change => character({ ...l, ...change }, 'neutral');
  const poses = POSES.map(([p, label]) => `<button class="mk-tile" aria-pressed="${s.pose === p}" data-mk="pose" data-v="${p}">${pic(character(l, p), label)}<span>${label}</span></button>`).join('');
  const extras = `<button class="mk-tile" aria-pressed="${!l.extras.length}" data-mk="clear">${pic(small({ extras: [] }), '')}<span>None</span></button>`
    + EXTRAS.map(([v, label]) => `<button class="mk-tile" aria-pressed="${l.extras.includes(v)}" data-mk="extra" data-v="${v}">${pic(small({ extras: [v] }), '')}<span>${label}</span></button>`).join('');
  return `<div class="dbody mk-body">${dialogHead(s, 'Name', 'Character name', 'Change how they look')}
  <div class="mk-main"><div class="mk-stage">${pic(character(l, s.pose), 'Preview', 'mk-big')}</div>
  <div class="mk-scroll">
    ${section('Skin', `<div class="mk-swatches">${SKINS.map((c, n) => swatch('skin', c, `Skin tone ${n + 1}`, l.skin === c)).join('')}</div>`)}
    ${section('Hair style', `<div class="mk-tiles">${HAIR_STYLES.map(([v, t]) => tile('hairStyle', v, t, small({ hairStyle: v }), l.hairStyle === v)).join('')}</div>`)}
    ${section('Hair colour', `<div class="mk-swatches">${HAIR_COLOURS.map((c, n) => swatch('hair', c, `Hair colour ${n + 1}`, l.hair === c)).join('')}</div>`)}
    ${section('Build', `<div class="mk-tiles">${BUILDS.map(([v, t]) => tile('build', v, t, full({ build: v }), l.build === v)).join('')}</div>`)}
    ${section('Clothes', `<div class="mk-tiles">${CLOTHES.map(([v, t]) => tile('clothes', v, t, full({ clothes: v }), l.clothes === v)).join('')}</div>`)}
    ${section('Top colour', `<div class="mk-swatches">${TOPS.map((c, n) => swatch('top', c, `Top colour ${n + 1}`, l.top === c)).join('')}</div>`)}
    ${section('Trim colour', `<div class="mk-swatches">${TRIMS.map((c, n) => swatch('trim', c, `Trim colour ${n + 1}`, l.trim === c)).join('')}</div>`)}
    ${section('Extras', `<div class="mk-tiles">${extras}</div>`)}
  </div></div>
  <div class="mk-poses">${poses}</div>` + footer(s, 'them');
}

function backgroundView(s) {
  const l = s.look;
  const scene = change => background(...['kind', 'time', 'palette'].map(k => change[k] ?? l[k]));
  return `<div class="dbody mk-body">${dialogHead(s, 'Name', 'Background name', 'Change how it looks')}
  <div class="mk-main wide-stage"><div class="mk-stage">${pic(scene({}), 'Preview', 'mk-big')}</div>
  <div class="mk-scroll">
    ${section('Place', `<div class="mk-tiles">${PLACES.map(([v, t]) => tile('kind', v, t, scene({ kind: v }), l.kind === v)).join('')}</div>`)}
    ${section('Time of day', `<div class="mk-tiles">${TIMES.map(([v, t]) => tile('time', v, t, scene({ time: v }), l.time === v)).join('')}</div>`)}
    ${section('Colours', `<div class="mk-tiles">${Object.entries(PALETTES).map(([v, p]) => tile('palette', v, p.name, scene({ palette: v }), l.palette === v)).join('')}</div>`)}
  </div></div>` + footer(s, 'it');
}

// OK needs a name, unless the look is being changed (no name field).
const nameOk = s => s.name !== undefined && !s.name.trim() ? null : { name: s.name?.trim(), look: s.look };

// Makes or changes a character. Pass no name to change the look of an existing one. Resolves to { name, look } or null.
export function designCharacter(look, name) {
  return openMaker('mk wide', { look: { ...look, extras: [...look.extras] }, name, pose: 'neutral', roll: randomLook }, characterView, nameOk);
}
// Makes or changes a background. Pass no name to change the look of an existing one. Resolves to { name, look } or null.
export function designBackground(look, name) {
  return openMaker('mk wide', { look: { ...look }, name, roll: randomBackground }, backgroundView, nameOk);
}
export { randomLook, randomBackground };
