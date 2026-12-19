/**
 * Desktop's display options (StringCytoPanel's "Show structure images",
 * "Show STRING style labels", "Show glass ball effect" and "Show flat node
 * design"), applied to a network's style and drawing.
 */
import type { AppContextApis, IdType } from 'cyweb/ApiTypes'

import { Col } from '../model/columns'
import type { QuerySettings } from '../settings'

/** Desktop puts the `string:` graphics in slot 1 and labels in slot 3. */
const DESIGN_SLOT = 'nodeImageChart1'
const LABEL_SLOT = 'nodeImageChart3'

/**
 * Whether the enhancedGraphics app is loaded in this page: its module
 * federation instance exists once the host has loaded it. A hint only, for
 * the default of STRING-style labels, which need it.
 */
export function enhancedGraphicsLoaded(): boolean {
  const f = (globalThis as { __FEDERATION__?: { __INSTANCES__?: { name?: string }[] } }).__FEDERATION__
  return (f?.__INSTANCES__ ?? []).some((i) => i.name === 'enhancedGraphics')
}

export function enhancedLabelsOn(settings: Pick<QuerySettings, 'enhancedLabels'>): boolean {
  return settings.enhancedLabels ?? enhancedGraphicsLoaded()
}

/**
 * Set a network's style to the display options, as desktop's
 * updateNodeStyle and updateEnhancedLabels do, and redraw its nodes.
 */
export function applyDisplay(
  apis: AppContextApis,
  networkId: IdType,
  settings: Pick<QuerySettings, 'nodeDesign' | 'enhancedLabels'>,
): void {
  const vs = apis.visualStyle
  // The slot 1 mapping is what desktop draws from; the web draws the same
  // nodes from the render hook, and keeps the mapping so the style round-trips.
  if (settings.nodeDesign === 'plain') vs.deleteMapping(networkId, DESIGN_SLOT)
  else vs.createPassthroughMapping(networkId, DESIGN_SLOT, Col.style, 'string')

  if (enhancedLabelsOn(settings)) {
    vs.createPassthroughMapping(networkId, LABEL_SLOT, Col.enhancedLabel, 'string')
    vs.deleteMapping(networkId, 'nodeLabel')
    // Without a mapping the host would fall back to its default label.
    vs.setDefault(networkId, 'nodeLabel', '')
  } else {
    vs.deleteMapping(networkId, LABEL_SLOT)
    vs.createPassthroughMapping(networkId, 'nodeLabel', Col.display, 'string')
  }
  apis.nodeGraphics.refresh(networkId)
}
