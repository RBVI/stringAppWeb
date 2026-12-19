/**
 * STRING's node designs, ported from desktop's DrawSphere and DrawPill.
 *
 * Desktop paints the node itself: a white or grey body, the structure image,
 * then the node color at 40-50% over it, then the shine. Here the host paints
 * the node color (and swaps in its selection color, as desktop turns selected
 * nodes yellow), so the body is drawn over it at the matching opacity instead:
 * body at 50% over the color gives desktop's color at 50% over the body.
 */

export type NodeDesign = 'flat' | 'glass' | 'plain'
export type NodeShape = 'ball' | 'pill'

export interface DesignParts {
  /** Body and anything embedded in it; drawn over the node color. */
  readonly body: string
  /** The glass ball's shine, drawn above a structure image layer. */
  readonly shine?: string
  /** How opaque a separate structure image layer should be, to match the body. */
  readonly imageOpacity: number
}

const n = (v: number): string => String(Math.round(v * 100) / 100)

/** The flat design's color is 50% over the body; the glass ball's 40%. */
const BODY_OPACITY: Record<Exclude<NodeDesign, 'plain'>, number> = { flat: 0.5, glass: 0.6 }

// DrawSphere's gradients, stop for stop.
const GREY_STOPS: [number, string][] = [
  [0.2472, '#fafafa'],
  [0.3381, '#d0d0d0'],
  [0.4517, '#a2a2a2'],
  [0.5658, '#7c7c7c'],
  [0.6785, '#5e5e5e'],
  [0.7893, '#494949'],
  [0.8975, '#3c3c3c'],
  [1.0, '#383838'],
]
const RADIAL_STOPS: [number, string][] = [
  [0, '#FFFFFF'],
  [0.3726, '#FDFDFD'],
  [0.5069, '#F6F6F6'],
  [0.6026, '#EBEBEB'],
  [0.68, '#DADADA'],
  [0.7463, '#C4C4C4'],
  [0.805, '#A8A8A8'],
  [0.8581, '#888888'],
  [0.9069, '#626262'],
  [0.9523, '#373737'],
  [0.9926, '#090909'],
  [1.0, '#000000'],
]

const stops = (list: [number, string][], opacity = 1): string =>
  list
    .map(([o, c]) => `<stop offset="${o}" stop-color="${c}"${opacity < 1 ? ` stop-opacity="${opacity}"` : ''}/>`)
    .join('')

/** The node's outline: an ellipse, or a rectangle with fully round ends. */
function outline(shape: NodeShape, w: number, h: number, attrs: string): string {
  if (shape === 'ball') return `<ellipse cx="${n(w / 2)}" cy="${n(h / 2)}" rx="${n(w / 2)}" ry="${n(h / 2)}" ${attrs}/>`
  const r = Math.min(w, h) / 2
  return `<rect x="0" y="0" width="${n(w)}" height="${n(h)}" rx="${n(r)}" ry="${n(r)}" ${attrs}/>`
}

/** Where desktop puts the image: the flat design insets it, the glass ball fills the node. */
function imageBox(design: 'flat' | 'glass', shape: NodeShape, w: number, h: number) {
  if (shape === 'pill') {
    const side = Math.min(w, h) * (design === 'flat' ? 0.9 : 1)
    return { x: (w - side) / 2, y: (h - side) / 2, width: side, height: side }
  }
  const f = design === 'flat' ? 0.8 : 1
  return { x: (w * (1 - f)) / 2, y: (h * (1 - f)) / 2, width: w * f, height: h * f }
}

const svg = (w: number, h: number, body: string): string =>
  `<svg xmlns="http://www.w3.org/2000/svg" width="${n(w)}" height="${n(h)}" viewBox="0 0 ${n(w)} ${n(h)}">${body}</svg>`

/**
 * The design's SVG layers for a node of size w × h.
 *
 * @param image - A data URI to draw inside the body.
 * @param separateImage - A remote image will be drawn in its own layer (an SVG
 *   drawn as an image cannot load one), so the glass ball's shine is returned
 *   apart, to go above it.
 */
export function drawDesign(
  design: Exclude<NodeDesign, 'plain'>,
  shape: NodeShape,
  w: number,
  h: number,
  image?: string,
  separateImage = false,
): DesignParts {
  const opacity = BODY_OPACITY[design]
  const clip = `<clipPath id="c">${outline(shape, w, h, '')}</clipPath>`
  const img = image
    ? (() => {
        const b = imageBox(design, shape, w, h)
        return `<image href="${image}" x="${n(b.x)}" y="${n(b.y)}" width="${n(b.width)}" height="${n(b.height)}" preserveAspectRatio="xMidYMid meet" clip-path="url(#c)"/>`
      })()
    : ''
  // A pill is drawn on a rounded rectangle node: hide the corners past the
  // pill's round ends with the (white) network background.
  const corners =
    shape === 'pill'
      ? `<path fill="#FFFFFF" fill-rule="evenodd" d="M0 0H${n(w)}V${n(h)}H0Z ${pillPath(w, h)}"/>`
      : ''

  if (design === 'flat') {
    const defs =
      `<defs>${clip}<radialGradient id="r" cx="0.5" cy="0.5" r="0.5">` +
      // Desktop's rim: black at 35% over white, from 88% of the radius out.
      stops([
        [0, '#FFFFFF'],
        [0.84, '#FFFFFF'],
        [0.88, '#A6A6A6'],
        [1, '#A6A6A6'],
      ]) +
      `</radialGradient></defs>`
    const body =
      shape === 'ball'
        ? outline(shape, w, h, 'fill="url(#r)"')
        : outline(shape, w, h, 'fill="#FFFFFF"') +
          outline(shape, w - 3, h - 3, `transform="translate(1.5 1.5)" fill="none" stroke="#808080" stroke-width="3"`)
    return {
      body: svg(w, h, `${defs}<g opacity="${opacity}">${body}${img}</g>${corners}`),
      imageOpacity: opacity,
    }
  }

  const shineGradient =
    `<linearGradient id="s" x1="0" y1="0" x2="0" y2="1">` +
    `<stop offset="0" stop-color="#FFFFFF"/>` +
    `<stop offset="0.1" stop-color="#FFFFFF" stop-opacity="0.99"/>` +
    `<stop offset="1" stop-color="#FFFFFF" stop-opacity="0"/></linearGradient>`
  // Desktop's shine: 23 x 12 of the 40-unit ball, 2 units from the top.
  const shine = `<ellipse cx="${n(w / 2)}" cy="${n((h * 8) / 40)}" rx="${n((w * 11.5) / 40)}" ry="${n((h * 6) / 40)}" fill="url(#s)"/>`
  const bodyDefs =
    clip +
    `<linearGradient id="g" x1="0" y1="1" x2="0" y2="0">${stops(GREY_STOPS)}</linearGradient>` +
    `<radialGradient id="r" cx="0.5" cy="0.5" r="${shape === 'ball' ? 0.5 : 1.5}">${stops(RADIAL_STOPS, 0.333)}</radialGradient>`
  const bodyGroup =
    `<g opacity="${opacity}">` +
    outline(shape, w, h, 'fill="url(#g)"') +
    outline(shape, w, h, 'fill="url(#r)"') +
    img +
    `</g>`
  if (!separateImage) {
    return {
      body: svg(w, h, `<defs>${bodyDefs}${shineGradient}</defs>${bodyGroup}${shine}${corners}`),
      imageOpacity: opacity,
    }
  }
  // A separate image layer goes between the body and the shine.
  return {
    body: svg(w, h, `<defs>${bodyDefs}</defs>${bodyGroup}${corners}`),
    shine: svg(w, h, `<defs>${shineGradient}</defs>${shine}`),
    imageOpacity: opacity,
  }
}

function pillPath(w: number, h: number): string {
  const r = Math.min(w, h) / 2
  if (w >= h) {
    return `M${n(r)} 0H${n(w - r)}A${n(r)} ${n(r)} 0 0 1 ${n(w - r)} ${n(h)}H${n(r)}A${n(r)} ${n(r)} 0 0 1 ${n(r)} 0Z`
  }
  return `M0 ${n(r)}A${n(r)} ${n(r)} 0 0 1 ${n(w)} ${n(r)}V${n(h - r)}A${n(r)} ${n(r)} 0 0 1 0 ${n(h - r)}Z`
}
