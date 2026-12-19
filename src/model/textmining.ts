/** Text mining and DISEASES scores on nodes (ModelUtils.addTextMiningResults). */
import type { TextMiningResult } from '../api/jensenlab'
import type { BuiltNetwork } from './buildNetwork'
import { Col } from './columns'

export function addTextMining(built: BuiltNetwork, results: TextMiningResult[], disease: boolean): void {
  const byId = new Map(results.map((r) => [r.stringId, r]))
  for (const n of built.nodes.values()) {
    const r = byId.get(n.stringId)
    if (!r) continue
    if (r.foreground && r.foreground > 0) n.row[Col.tmForeground] = r.foreground
    if (r.background && r.background > 0) n.row[Col.tmBackground] = r.background
    n.row[disease ? Col.diseaseScore : Col.tmScore] = r.score
  }
}
