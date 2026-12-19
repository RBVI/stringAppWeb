/**
 * The STRING style, as CX2 visualProperties. A port of desktop's
 * ViewUtils.createStyle / styleNetwork: same defaults and mappings, written
 * in the CX2 form Cytoscape Desktop exports, so the style round-trips.
 */
import { Col } from './columns'

type Cx = Record<string, unknown>

export const DEFAULT_EDGE_COLOR = '#1F294A' // rgb(31,41,74), STRING 12.5
export const REGULATION_POSITIVE_COLOR = '#00914B'
export const REGULATION_NEGATIVE_COLOR = '#B92D2D'

/** java.awt.Color.HSBtoRGB, to hex. */
export function hsbToHex(h: number, s: number, b: number): string {
  let r = b,
    g = b,
    bl = b
  if (s !== 0) {
    const hh = (h - Math.floor(h)) * 6
    const f = hh - Math.floor(hh)
    const p = b * (1 - s)
    const q = b * (1 - s * f)
    const t = b * (1 - s * (1 - f))
    switch (Math.floor(hh)) {
      case 0: [r, g, bl] = [b, t, p]; break
      case 1: [r, g, bl] = [q, b, p]; break
      case 2: [r, g, bl] = [p, b, t]; break
      case 3: [r, g, bl] = [p, q, b]; break
      case 4: [r, g, bl] = [t, p, b]; break
      default: [r, g, bl] = [b, p, q]
    }
  }
  const hex = (x: number) => Math.round(x * 255).toString(16).padStart(2, '0')
  return `#${hex(r)}${hex(g)}${hex(bl)}`.toUpperCase()
}

/**
 * Desktop's STRING colors: node names around the color wheel in node order,
 * saturation alternating 0.7 / 0.4 (getStringNodeColorMapping).
 */
export function stringColors(names: string[]): Map<string, string> {
  const out = new Map<string, string>()
  const step = 1 / Math.max(names.length, 1)
  let h = 0
  let s = 0.7
  for (const name of names) {
    out.set(name, hsbToHex(h, s, 0.9))
    h += step
    s = s === 0.7 ? 0.4 : 0.7
  }
  return out
}

function continuous(attribute: string, points: [number, number | string][]): Cx {
  const map: Cx[] = []
  const [first] = points
  const last = points[points.length - 1]
  map.push({ includeMin: false, includeMax: false, max: first[0], maxVPValue: first[1] })
  for (let i = 0; i < points.length - 1; i++) {
    map.push({
      includeMin: true,
      includeMax: true,
      min: points[i][0],
      max: points[i + 1][0],
      minVPValue: points[i][1],
      maxVPValue: points[i + 1][1],
    })
  }
  map.push({ includeMin: false, includeMax: false, min: last[0], minVPValue: last[1] })
  return { type: 'CONTINUOUS', definition: { attribute, type: 'double', map } }
}

function discrete(attribute: string, type: string, entries: [string | boolean, unknown][]): Cx {
  return {
    type: 'DISCRETE',
    definition: { attribute, type, map: entries.map(([v, vp]) => ({ v, vp })) },
  }
}

const passthrough = (attribute: string): Cx => ({
  type: 'PASSTHROUGH',
  definition: { attribute, type: 'string' },
})

export interface StyleOptions {
  /** Node names (`name` column), in node order, for the STRING colors. */
  nodeNames: string[]
  /** Desktop's "Show STRING colors" setting. */
  stringColors?: boolean
  /** Map custom graphics 1 to the `string:` graphics (glass ball or flat design). */
  stringGraphics?: boolean
  /** STRING-style labels in custom graphics 3, drawn by enhancedGraphics, for the plain label. */
  enhancedLabels?: boolean
  /** The network has STITCH compounds (desktop's useStitch). */
  compounds?: boolean
}

export function stringStyle(opts: StyleOptions): Cx {
  const nodeMapping: Cx = {}
  if (opts.stringGraphics) nodeMapping.NODE_CUSTOMGRAPHICS_1 = passthrough(Col.style)
  if (opts.enhancedLabels) nodeMapping.NODE_CUSTOMGRAPHICS_3 = passthrough(Col.enhancedLabel)
  else nodeMapping.NODE_LABEL = passthrough(Col.display)
  if (opts.compounds) {
    // Desktop's STITCH mappings: wide rounded compounds, round proteins.
    nodeMapping.NODE_WIDTH = discrete(Col.nodeType, 'string', [
      ['compound', 100],
      ['protein', 50],
      ['protein group', 70],
    ])
    nodeMapping.NODE_HEIGHT = discrete(Col.nodeType, 'string', [
      ['compound', 40],
      ['protein', 50],
      ['protein group', 70],
    ])
    nodeMapping.NODE_SHAPE = discrete(Col.nodeType, 'string', [
      ['compound', 'round-rectangle'],
      ['protein', 'ellipse'],
    ])
  }
  if (opts.stringColors !== false) {
    nodeMapping.NODE_BACKGROUND_COLOR = discrete(Col.name, 'string', [...stringColors(opts.nodeNames)])
  }

  const signs = (pos: unknown, neg: unknown, unknown: unknown): [string, unknown][] => [
    ['positive', pos],
    ['negative', neg],
    ['unknown', unknown],
  ]

  return {
    default: {
      network: { NETWORK_BACKGROUND_COLOR: '#FFFFFF' },
      node: {
        NODE_WIDTH: 45,
        NODE_HEIGHT: 45,
        NODE_SHAPE: 'ellipse',
        NODE_BACKGROUND_COLOR: '#C0C0C0',
        NODE_BACKGROUND_OPACITY: 1,
        NODE_BORDER_WIDTH: 0,
        // Desktop's empty default: with STRING-style labels there is no label mapping.
        NODE_LABEL: '',
        NODE_LABEL_COLOR: '#000000',
        // Desktop raises the label to 12pt for STITCH networks.
        NODE_LABEL_FONT_SIZE: opts.compounds ? 12 : 10,
      },
      edge: {
        EDGE_LINE_COLOR: DEFAULT_EDGE_COLOR,
        EDGE_TARGET_ARROW_COLOR: DEFAULT_EDGE_COLOR,
        EDGE_SOURCE_ARROW_COLOR: DEFAULT_EDGE_COLOR,
        EDGE_TARGET_ARROW_SHAPE: 'none',
        EDGE_SOURCE_ARROW_SHAPE: 'none',
        EDGE_LINE_STYLE: 'solid',
        EDGE_WIDTH: 2,
        EDGE_OPACITY: 1,
      },
    },
    nodeMapping,
    edgeMapping: {
      EDGE_WIDTH: continuous(Col.score, [
        [0.2, 0.8],
        [0.5, 2.0],
        [1.0, 4.0],
      ]),
      // Desktop maps transparency 34/85/170 of 255.
      EDGE_OPACITY: continuous(Col.score, [
        [0.2, 34 / 255],
        [0.5, 85 / 255],
        [1.0, 170 / 255],
      ]),
      // Regulatory edges, drawn as STRING does (addRegulationArrowMapping).
      EDGE_TARGET_ARROW_SHAPE: discrete(Col.regulationSign, 'string', signs('open_delta', 'tee', 'triangle')),
      EDGE_LINE_COLOR: discrete(
        Col.regulationSign,
        'string',
        signs(REGULATION_POSITIVE_COLOR, REGULATION_NEGATIVE_COLOR, DEFAULT_EDGE_COLOR),
      ),
      EDGE_TARGET_ARROW_COLOR: discrete(
        Col.regulationSign,
        'string',
        signs(REGULATION_POSITIVE_COLOR, REGULATION_NEGATIVE_COLOR, DEFAULT_EDGE_COLOR),
      ),
      // Physical edges in a layered network are dashed (addPhysicalInteractionMapping).
      EDGE_LINE_STYLE: discrete(Col.physicalInteraction, 'boolean', [[true, 'dashed']]),
    },
  }
}
