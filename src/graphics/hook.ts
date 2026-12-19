/**
 * The node-graphics render hook: desktop's `string:` custom graphics
 * (StringCustomGraphics / StringLayer), for every node whose
 * `stringdb::STRING style` holds one.
 */
import { Col } from '../model/columns'
import { displayableDataUrl } from '../model/jensenNetwork'
import { drawDesign, type NodeDesign } from './designs'

/** Matches the host's NodeGraphicsRequest; only the fields used here. */
export interface HookRequest {
  readonly networkId: string
  readonly nodeId: string
  readonly attributes: Record<string, unknown>
  readonly width?: number
  readonly height?: number
}

export interface HookLayer {
  readonly image: string
  readonly fit: 'contain'
  readonly opacity?: number
  /** Desktop draws this in custom graphics slot 1, under charts and labels. */
  readonly order: number
}

export interface GraphicsSettings {
  readonly nodeDesign: NodeDesign
  readonly structureImages: boolean
}

/** Desktop shows structures only up to this many nodes, as the STRING site does. */
export const MAX_NODES_STRUCTURE_DISPLAY = 300

/** Desktop's STRING custom graphics slot. */
export const STRING_SLOT = 1

/** The STRING style's node size, for hosts that leave it out. */
const DEFAULT_SIZE = 45

export function createStringHook(deps: {
  settings: () => GraphicsSettings
  /** Node count of a network, for the structure image limit. */
  nodeCount: (networkId: string) => number
}): (req: HookRequest) => HookLayer[] | null {
  return (req) => {
    try {
      const style = req.attributes[Col.style]
      if (typeof style !== 'string' || !style.startsWith('string:')) return null
      const { nodeDesign, structureImages } = deps.settings()
      if (nodeDesign === 'plain') return null

      const shape = req.attributes[Col.nodeType] === 'compound' ? 'pill' : 'ball'
      const w = req.width ?? DEFAULT_SIZE
      const h = req.height ?? DEFAULT_SIZE
      const showImage = structureImages && deps.nodeCount(req.networkId) <= MAX_NODES_STRUCTURE_DISPLAY

      // Desktop keeps a fetched image in the style column; the web app cannot
      // fetch STRING's images (no CORS), so it shows the image's URL instead.
      const data = style.slice('string:'.length)
      const embedded = showImage && data.startsWith('data:') ? displayableDataUrl(data) : undefined
      const url = req.attributes[Col.image]
      const remote = showImage && !embedded && typeof url === 'string' && /^https?:\/\//.test(url) ? url : undefined

      const parts = drawDesign(nodeDesign, shape, w, h, embedded, remote !== undefined)
      const layer = (image: string, opacity?: number): HookLayer => ({
        image,
        fit: 'contain',
        order: STRING_SLOT,
        ...(opacity !== undefined ? { opacity } : {}),
      })
      const layers = [layer(parts.body)]
      if (remote !== undefined) layers.push(layer(remote, parts.imageOpacity))
      if (parts.shine !== undefined) layers.push(layer(parts.shine))
      return layers
    } catch (e) {
      // The host disables a hook that keeps throwing.
      console.warn('[stringApp] failed to draw node', req.nodeId, e)
      return null
    }
  }
}
