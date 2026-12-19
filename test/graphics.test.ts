import { describe, expect, it } from 'vitest'

import { drawDesign } from '../src/graphics/designs'
import { createStringHook, MAX_NODES_STRUCTURE_DISPLAY, type GraphicsSettings } from '../src/graphics/hook'
import { Col } from '../src/model/columns'
import { stringStyle } from '../src/model/style'

const settings = (s: Partial<GraphicsSettings> = {}): GraphicsSettings => ({
  nodeDesign: 'flat',
  structureImages: true,
  ...s,
})

const hookWith = (s: Partial<GraphicsSettings> = {}, nodeCount = 10) =>
  createStringHook({ settings: () => settings(s), nodeCount: () => nodeCount })

const protein = {
  [Col.style]: 'string:',
  [Col.image]: 'https://string-db.org/images/x.png',
}

describe('drawDesign', () => {
  it('draws the flat body at half opacity, over the node color', () => {
    const p = drawDesign('flat', 'ball', 45, 45)
    expect(p.body).toMatch(/^<svg /)
    expect(p.body).toContain('<g opacity="0.5">')
    expect(p.body).toContain('<ellipse cx="22.5" cy="22.5" rx="22.5" ry="22.5"')
    expect(p.shine).toBeUndefined()
  })

  it('keeps the glass shine in the body unless the image is a separate layer', () => {
    expect(drawDesign('glass', 'ball', 50, 50).shine).toBeUndefined()
    const p = drawDesign('glass', 'ball', 50, 50, undefined, true)
    expect(p.body).toContain('<g opacity="0.6">')
    expect(p.shine).toContain('fill="url(#s)"')
    expect(p.imageOpacity).toBe(0.6)
  })

  it('embeds a data image, inset for the flat design', () => {
    const p = drawDesign('flat', 'ball', 40, 40, 'data:image/png;base64,AAAA')
    expect(p.body).toContain('<image href="data:image/png;base64,AAAA" x="4" y="4" width="32" height="32"')
  })

  it('draws compounds as pills and hides the rounded rectangle corners', () => {
    const p = drawDesign('flat', 'pill', 100, 40)
    expect(p.body).toContain('rx="20" ry="20"')
    expect(p.body).toContain('fill-rule="evenodd"')
  })
})

describe('the render hook', () => {
  it('leaves nodes without a string: style to others', () => {
    expect(hookWith()({ networkId: 'n', nodeId: '1', attributes: { name: 'x' } })).toBeNull()
  })

  it('draws nothing for the plain design', () => {
    expect(hookWith({ nodeDesign: 'plain' })({ networkId: 'n', nodeId: '1', attributes: protein })).toBeNull()
  })

  it('stacks body, structure image and shine in slot 1', () => {
    const layers = hookWith({ nodeDesign: 'glass' })({
      networkId: 'n',
      nodeId: '1',
      attributes: protein,
      width: 50,
      height: 50,
    })!
    expect(layers.map((l) => l.order)).toEqual([1, 1, 1])
    expect(layers[1]).toEqual({ image: protein[Col.image], fit: 'contain', order: 1, opacity: 0.6 })
    expect(layers[2].image).toContain('url(#s)')
  })

  it('leaves out structure images when turned off or past desktop’s node limit', () => {
    const req = { networkId: 'n', nodeId: '1', attributes: protein }
    expect(hookWith({ structureImages: false })(req)).toHaveLength(1)
    expect(hookWith({}, MAX_NODES_STRUCTURE_DISPLAY + 1)(req)).toHaveLength(1)
  })

  it('embeds a compound drawing from the style column', () => {
    const layers = hookWith()({
      networkId: 'n',
      nodeId: '1',
      attributes: { [Col.style]: 'string:data:image/png;base64,a-b_', [Col.nodeType]: 'compound' },
      width: 100,
      height: 40,
    })!
    expect(layers).toHaveLength(1)
    expect(layers[0].image).toContain('base64,a+b/')
    expect(layers[0].image).toContain('rx="20"')
  })
})

describe('the STRING style', () => {
  it('maps desktop’s custom graphics slots for the node design and labels', () => {
    const s = stringStyle({ nodeNames: [], stringGraphics: true, enhancedLabels: true }) as {
      nodeMapping: Record<string, { definition: { attribute: string } }>
    }
    expect(s.nodeMapping.NODE_CUSTOMGRAPHICS_1.definition.attribute).toBe(Col.style)
    expect(s.nodeMapping.NODE_CUSTOMGRAPHICS_3.definition.attribute).toBe(Col.enhancedLabel)
    expect(s.nodeMapping.NODE_LABEL).toBeUndefined()
  })

  it('keeps the plain label without STRING-style labels', () => {
    const s = stringStyle({ nodeNames: [] }) as { nodeMapping: Record<string, unknown> }
    expect(s.nodeMapping.NODE_LABEL).toBeDefined()
    expect(s.nodeMapping.NODE_CUSTOMGRAPHICS_1).toBeUndefined()
  })

  it('sizes and shapes compounds as desktop does', () => {
    const s = stringStyle({ nodeNames: [], compounds: true }) as {
      nodeMapping: Record<string, { definition: { map: { v: string; vp: unknown }[] } }>
    }
    expect(s.nodeMapping.NODE_SHAPE.definition.map).toContainEqual({ v: 'compound', vp: 'round-rectangle' })
    expect(s.nodeMapping.NODE_WIDTH.definition.map).toContainEqual({ v: 'compound', vp: 100 })
  })
})
