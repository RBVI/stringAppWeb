import { fileURLToPath } from 'node:url'

import { describe, expect, it } from 'vitest'

import { readAppMeta } from '@cytoscape-web/app-runtime/vite'

const root = fileURLToPath(new URL('..', import.meta.url))

describe('stringApp app config', () => {
  it('declares valid app metadata', () => {
    const meta = readAppMeta(root)
    expect(meta.id).toBe('stringApp')
    expect(meta.port).toBe(5480)
  })

  it('exposes a CyApp whose id matches the federation container', async () => {
    const { default: app } = await import('../src/index')
    const meta = readAppMeta(root)
    expect(app.id).toBe(meta.id)
    expect(app.version).toBe(meta.version)
    expect(app.mount).toBeTypeOf('function')
    expect(app.resources?.map((r) => r.slot)).toEqual(['right-panel', 'right-panel'])
  })
})
