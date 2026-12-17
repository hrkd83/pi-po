// Shared vector source. The artwork uses paths so rendering is independent of fonts.
const ink = "#10363D";
const teal = "#006962";
const coral = "#FF604E";
const lime = "#D9FC65";
const white = "#FFFFFF";

function svg(w: number, h: number, content: string) {
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} ${h}" width="${w}" height="${h}">${content}</svg>`;
}

// The two bubbles follow one curve with a gap of six units. The foreground
// silhouette also forms the counter (interior space) of each lowercase p.
function bubbles(back: string, front: string) {
  return `<path fill="${back}" d="M0 21a21 21 0 0 1 42 0A29 29 0 0 0 18 47L0 60Z"/>
  <path fill="${front}" d="M24 50a23 23 0 1 1 23 23H24Z"/>`;
}

// Bespoke lowercase letters on a 44-unit x-height. The hyphen rises a little
// towards the second beat, keeping the two p's aligned on the baseline.
function word(color: string, dot: string) {
  const p = `<path fill-rule="evenodd" d="M0 22A22 22 0 1 1 22 44H14V46Q14 60 0 60ZM14 22V30H22A8 8 0 1 0 14 22Z"/>`;
  return `<g fill="${color}" transform="translate(1 21)">
    ${p}
    <rect x="50" y="1" width="14" height="42" rx="2"/>
    <circle cx="57" cy="-11" r="8" fill="${dot}"/>
    <rect x="71" y="16" width="25" height="12" rx="6" transform="rotate(-14 83.5 22)"/>
    <g transform="translate(103 0)">${p}</g>
    <path fill-rule="evenodd" d="M151 22a22 22 0 1 0 44 0a22 22 0 1 0-44 0ZM165 22a8 8 0 1 0 16 0a8 8 0 1 0-16 0Z"/>
  </g>`;
}

function logo(inverse: boolean) {
  const mark = inverse ? bubbles(white, lime) : bubbles(teal, coral);
  return svg(
    224,
    64,
    `<g transform="translate(1 3) scale(.79)">${mark}</g>
    <g transform="translate(76 1) scale(.75)">${word(inverse ? white : ink, inverse ? lime : coral)}</g>`,
  );
}

export const piPoMarkSvg = svg(
  64,
  64,
  `<g transform="translate(2 1) scale(.85)">${bubbles(teal, coral)}</g>`,
);
export const piPoWordmarkSvg = svg(197, 82, word(ink, coral));
export const piPoLogoSvg = logo(false);
export const piPoInverseSvg = logo(true);
export const piPoIconSvg = svg(
  1024,
  1024,
  `<rect width="1024" height="1024" fill="${teal}"/>
   <g transform="translate(162 147) scale(10)">${bubbles(white, lime)}</g>`,
);
// Android applies its own mask and parallax. Keep the symbol inside the safe zone.
export const piPoAdaptiveSvg = svg(
  1024,
  1024,
  `<g transform="translate(232 220) scale(8)">${bubbles(white, lime)}</g>`,
);

const asImage = (raw: string) =>
  "data:image/svg+xml;charset=utf-8," + encodeURIComponent(raw);
export const piPoLogo = asImage(piPoLogoSvg);
export const piPoMark = asImage(piPoMarkSvg);
export const piPoIcon = asImage(piPoIconSvg);
export const piPoWordmark = asImage(piPoWordmarkSvg);
