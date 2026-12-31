import { useMemo, useState } from 'react';
import { GitBranch, Sparkles } from 'lucide-react';
import type { GraphData } from '../api/client';

interface GraphViewProps {
  graph: GraphData;
  onSelectWiki: (slug: string) => void;
  onResearchMissing: (label: string) => void;
}

export function GraphView({ graph, onSelectWiki, onResearchMissing }: GraphViewProps) {
  const [hovered, setHovered] = useState<string | null>(null);

  const layout = useMemo(() => {
    const width = 760;
    const height = 480;
    const cx = width / 2;
    const cy = height / 2;
    const count = graph.nodes.length || 1;
    const radius = Math.min(185, 85 + count * 14);

    const posMap = new Map<string, { x: number; y: number }>();
    graph.nodes.forEach((n, idx) => {
      if (count === 1) {
        posMap.set(n.id, { x: cx, y: cy });
        return;
      }
      const angle = (2 * Math.PI * idx) / count - Math.PI / 2;
      const r = n.exists ? radius : radius + 34;
      posMap.set(n.id, {
        x: cx + r * Math.cos(angle),
        y: cy + r * Math.sin(angle) * 0.82,
      });
    });
    return { width, height, posMap };
  }, [graph.nodes]);

  const connectedSet = useMemo(() => {
    if (!hovered) return null;
    const s = new Set<string>([hovered]);
    for (const e of graph.edges) {
      if (e.source === hovered) s.add(e.target);
      if (e.target === hovered) s.add(e.source);
    }
    return s;
  }, [hovered, graph.edges]);

  const brokenNodes = graph.nodes.filter((n) => !n.exists);

  return (
    <div className="p-6 max-w-5xl mx-auto">
      <div className="flex items-center justify-between mb-4">
        <div>
          <h2 className="text-lg font-bold text-stone-900 flex items-center gap-2">
            <GitBranch className="w-5 h-5 text-blue-700" />
            LLM Wiki 双向链接知识图谱
          </h2>
          <p className="text-xs text-stone-500 mt-0.5">
            实心蓝点为已编译知识页（点击阅读），红色虚线节点为待补齐的断链概念（点击可直接发起研究）。
          </p>
        </div>
        <div className="flex items-center gap-3 text-xs text-stone-600">
          <span>节点 {graph.nodes.length}</span>
          <span>链接 {graph.edges.length}</span>
          <span className={brokenNodes.length > 0 ? 'text-rose-600 font-medium' : 'text-emerald-700'}>
            断链 {brokenNodes.length}
          </span>
        </div>
      </div>

      <div className="bg-white border border-stone-200 rounded-xl shadow-xs overflow-hidden">
        <svg viewBox={`0 0 ${layout.width} ${layout.height}`} className="w-full h-[460px] select-none">
          <defs>
            <marker id="arrow-ok" viewBox="0 0 10 10" refX="20" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse">
              <path d="M 0 1 L 10 5 L 0 9 z" fill="#94A3B8" />
            </marker>
            <marker id="arrow-broken" viewBox="0 0 10 10" refX="20" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse">
              <path d="M 0 1 L 10 5 L 0 9 z" fill="#E11D48" />
            </marker>
          </defs>

          {graph.edges.map((e, i) => {
            const p1 = layout.posMap.get(e.source);
            const p2 = layout.posMap.get(e.target);
            if (!p1 || !p2) return null;
            const dimmed = connectedSet && !(connectedSet.has(e.source) && connectedSet.has(e.target));
            return (
              <line
                key={`${e.source}-${e.target}-${i}`}
                x1={p1.x}
                y1={p1.y}
                x2={p2.x}
                y2={p2.y}
                stroke={e.is_broken ? '#E11D48' : '#94A3B8'}
                strokeWidth={hovered && !dimmed ? 2.2 : 1.4}
                strokeDasharray={e.is_broken ? '5 4' : undefined}
                opacity={dimmed ? 0.18 : 0.85}
                markerEnd={e.is_broken ? 'url(#arrow-broken)' : 'url(#arrow-ok)'}
              />
            );
          })}

          {graph.nodes.map((n) => {
            const p = layout.posMap.get(n.id);
            if (!p) return null;
            const dimmed = connectedSet && !connectedSet.has(n.id);
            const r = n.exists ? Math.min(20, 12 + Math.sqrt(n.word_count / 120)) : 11;
            return (
              <g
                key={n.id}
                transform={`translate(${p.x}, ${p.y})`}
                className="cursor-pointer"
                opacity={dimmed ? 0.25 : 1}
                onMouseEnter={() => setHovered(n.id)}
                onMouseLeave={() => setHovered(null)}
                onClick={() => (n.exists ? onSelectWiki(n.id) : onResearchMissing(n.label))}
              >
                <circle
                  r={r}
                  fill={n.exists ? '#1E40AF' : '#FFF1F2'}
                  stroke={n.exists ? '#DBEAFE' : '#E11D48'}
                  strokeWidth={n.exists ? 3 : 2}
                  strokeDasharray={n.exists ? undefined : '3 2'}
                />
                <text
                  y={r + 16}
                  textAnchor="middle"
                  className="text-[11px] font-medium"
                  fill={n.exists ? '#1C1917' : '#BE123C'}
                >
                  {n.label.length > 16 ? `${n.label.slice(0, 16)}…` : n.label}
                </text>
              </g>
            );
          })}
        </svg>
      </div>

      {brokenNodes.length > 0 && (
        <div className="mt-4 p-4 rounded-xl bg-rose-50/70 border border-rose-200">
          <div className="text-xs font-semibold text-rose-800 mb-2">待补齐的断链概念</div>
          <div className="flex flex-wrap gap-2">
            {brokenNodes.map((bn) => (
              <button
                key={bn.id}
                onClick={() => onResearchMissing(bn.label)}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-white border border-rose-200 text-xs text-rose-700 hover:bg-rose-100 cursor-pointer"
              >
                <Sparkles className="w-3.5 h-3.5" />
                研究并补齐「{bn.label}」
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
