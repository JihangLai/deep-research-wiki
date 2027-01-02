import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Crosshair,
  GitBranch,
  Maximize2,
  Minimize2,
  Moon,
  RefreshCw,
  Sparkles,
  Sun,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import type { GraphData } from '../api/client';

interface GraphViewProps {
  graph: GraphData;
  onSelectWiki: (slug: string) => void;
  onResearchMissing: (label: string) => void;
}

interface SimNode {
  id: string;
  label: string;
  category: string;
  exists: boolean;
  word_count: number;
  x: number;
  y: number;
  vx: number;
  vy: number;
  pinned: boolean;
  radius: number;
  degree: number;
  inCount: number;
  outCount: number;
}

const CATEGORY_PALETTE: Record<
  string,
  { fill: string; stroke: string; glow: string; label: string; badgeDark: string; badgeLight: string }
> = {
  architecture: {
    fill: '#3B82F6',
    stroke: '#93C5FD',
    glow: 'rgba(59, 130, 246, 0.55)',
    label: '架构',
    badgeDark: 'bg-blue-500/20 text-blue-200 border-blue-400/30',
    badgeLight: 'bg-blue-50 text-blue-800 border-blue-200',
  },
  concept: {
    fill: '#14B8A6',
    stroke: '#99F6E4',
    glow: 'rgba(20, 184, 166, 0.55)',
    label: '概念',
    badgeDark: 'bg-teal-500/20 text-teal-200 border-teal-400/30',
    badgeLight: 'bg-teal-50 text-teal-800 border-teal-200',
  },
  comparison: {
    fill: '#F59E0B',
    stroke: '#FDE68A',
    glow: 'rgba(245, 158, 11, 0.55)',
    label: '对比',
    badgeDark: 'bg-amber-500/20 text-amber-200 border-amber-400/30',
    badgeLight: 'bg-amber-50 text-amber-800 border-amber-200',
  },
  default: {
    fill: '#6366F1',
    stroke: '#C7D2FE',
    glow: 'rgba(99, 102, 241, 0.5)',
    label: '知识',
    badgeDark: 'bg-indigo-500/20 text-indigo-200 border-indigo-400/30',
    badgeLight: 'bg-indigo-50 text-indigo-800 border-indigo-200',
  },
};

function getNodePalette(category: string) {
  return CATEGORY_PALETTE[category?.toLowerCase()] || CATEGORY_PALETTE.default;
}

export function GraphView({ graph, onSelectWiki, onResearchMissing }: GraphViewProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const svgRef = useRef<SVGSVGElement>(null);

  const [size, setSize] = useState({ width: 860, height: 540 });
  const [darkTheme, setDarkTheme] = useState(false);
  const [expanded, setExpanded] = useState(false);
  const [categoryFilter, setCategoryFilter] = useState<string | null>(null);
  const [hoveredId, setHoveredId] = useState<string | null>(null);
  const [draggingId, setDraggingId] = useState<string | null>(null);
  const [panning, setPanning] = useState(false);
  const [transform, setTransform] = useState({ x: 0, y: 0, k: 1 });
  const [renderNodes, setRenderNodes] = useState<SimNode[]>([]);

  // 物理模拟状态保存在 ref，避免每帧触发额外副作用
  const simNodesRef = useRef<SimNode[]>([]);
  const rafRef = useRef<number | null>(null);
  const wakeSimRef = useRef<() => void>(() => {});
  const transformRef = useRef(transform);
  transformRef.current = transform;

  const dragMetaRef = useRef<{
    type: 'node' | 'pan' | null;
    nodeId?: string;
    startClientX: number;
    startClientY: number;
    startPanX: number;
    startPanY: number;
    moved: boolean;
  }>({
    type: null,
    startClientX: 0,
    startClientY: 0,
    startPanX: 0,
    startPanY: 0,
    moved: false,
  });

  // 监听容器尺寸，保证 SVG 画布始终铺满清晰
  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const updateSize = () => {
      const rect = el.getBoundingClientRect();
      if (rect.width > 120 && rect.height > 120) {
        setSize({ width: Math.round(rect.width), height: Math.round(rect.height) });
      }
    };
    updateSize();
    const ro = new ResizeObserver(updateSize);
    ro.observe(el);
    return () => ro.disconnect();
  }, [expanded]);

  // 计算连接度与反向边集合
  const { degreeMap, edgePairs } = useMemo(() => {
    const deg = new Map<string, { inCount: number; outCount: number }>();
    const pairs = new Set<string>();
    for (const n of graph.nodes) {
      deg.set(n.id, { inCount: 0, outCount: 0 });
    }
    for (const e of graph.edges) {
      pairs.add(`${e.source}=>${e.target}`);
      const s = deg.get(e.source);
      if (s) s.outCount += 1;
      const t = deg.get(e.target);
      if (t) t.inCount += 1;
    }
    return { degreeMap: deg, edgePairs: pairs };
  }, [graph.nodes, graph.edges]);

  // 启动/重启力导向物理模拟
  const startSimulation = useCallback(() => {
    if (rafRef.current !== null) return;

    const tick = () => {
      const nodes = simNodesRef.current;
      const edges = graph.edges;
      if (nodes.length === 0) {
        rafRef.current = null;
        return;
      }

      const cx = size.width / 2;
      const cy = size.height / 2;
      const nodeMap = new Map(nodes.map((n) => [n.id, n]));

      const repulsion = nodes.length <= 6 ? 26000 : 18500;
      const idealLen = nodes.length <= 6 ? 210 : 165;
      const springK = 0.036;
      const gravity = 0.012;
      const damping = 0.82;
      const maxSpeed = 18;

      // 1. 节点间斥力
      for (let i = 0; i < nodes.length; i++) {
        for (let j = i + 1; j < nodes.length; j++) {
          const a = nodes[i];
          const b = nodes[j];
          let dx = b.x - a.x;
          let dy = b.y - a.y;
          let distSq = dx * dx + dy * dy;
          if (distSq < 16) {
            dx = (Math.random() - 0.5) * 4;
            dy = (Math.random() - 0.5) * 4;
            distSq = 16;
          }
          const dist = Math.sqrt(distSq);
          const force = Math.min(repulsion / distSq, 14);
          const fx = (dx / dist) * force;
          const fy = (dy / dist) * force;
          if (!a.pinned) {
            a.vx -= fx;
            a.vy -= fy;
          }
          if (!b.pinned) {
            b.vx += fx;
            b.vy += fy;
          }
        }
      }

      // 2. 边弹簧引力
      for (const e of edges) {
        const a = nodeMap.get(e.source);
        const b = nodeMap.get(e.target);
        if (!a || !b || a.id === b.id) continue;
        const dx = b.x - a.x;
        const dy = b.y - a.y;
        const dist = Math.max(1, Math.sqrt(dx * dx + dy * dy));
        const delta = dist - idealLen;
        const force = delta * springK;
        const fx = (dx / dist) * force;
        const fy = (dy / dist) * force;
        if (!a.pinned) {
          a.vx += fx;
          a.vy += fy;
        }
        if (!b.pinned) {
          b.vx -= fx;
          b.vy -= fy;
        }
      }

      // 3. 柔和中心引力 + 积分 + 限速
      let totalEnergy = 0;
      for (const n of nodes) {
        if (n.pinned) {
          n.vx = 0;
          n.vy = 0;
          continue;
        }
        n.vx += (cx - n.x) * gravity;
        n.vy += (cy - n.y) * gravity;
        n.vx *= damping;
        n.vy *= damping;

        const speed = Math.sqrt(n.vx * n.vx + n.vy * n.vy);
        if (speed > maxSpeed) {
          n.vx = (n.vx / speed) * maxSpeed;
          n.vy = (n.vy / speed) * maxSpeed;
        }
        n.x += n.vx;
        n.y += n.vy;
        totalEnergy += n.vx * n.vx + n.vy * n.vy;
      }

      setRenderNodes(nodes.map((n) => ({ ...n })));

      const stillDraggingNode = dragMetaRef.current.type === 'node';
      if (totalEnergy > 0.06 || stillDraggingNode) {
        rafRef.current = requestAnimationFrame(tick);
      } else {
        rafRef.current = null;
      }
    };

    rafRef.current = requestAnimationFrame(tick);
  }, [graph.edges, size.width, size.height]);

  wakeSimRef.current = startSimulation;

  // 当图谱数据变化时初始化节点位置（保留已有节点坐标，防止无故跳动）
  useEffect(() => {
    const prevMap = new Map(simNodesRef.current.map((n) => [n.id, n]));
    const cx = size.width / 2;
    const cy = size.height / 2;
    const count = graph.nodes.length || 1;
    const initRadius = Math.min(Math.min(size.width, size.height) * 0.31, 120 + count * 14);

    simNodesRef.current = graph.nodes.map((n, idx) => {
      const prev = prevMap.get(n.id);
      const deg = degreeMap.get(n.id) || { inCount: 0, outCount: 0 };
      const totalDeg = deg.inCount + deg.outCount;
      const radius = n.exists
        ? Math.min(27, Math.max(17, 15 + Math.sqrt(n.word_count / 140) + totalDeg * 1.1))
        : 15;

      if (prev) {
        return {
          ...prev,
          label: n.label,
          category: n.category,
          exists: n.exists,
          word_count: n.word_count,
          radius,
          degree: totalDeg,
          inCount: deg.inCount,
          outCount: deg.outCount,
        };
      }

      const angle = (2 * Math.PI * idx) / count - Math.PI / 2;
      const r = count === 1 ? 0 : n.exists ? initRadius : initRadius + 46;
      return {
        id: n.id,
        label: n.label,
        category: n.category,
        exists: n.exists,
        word_count: n.word_count,
        x: cx + r * Math.cos(angle),
        y: cy + r * Math.sin(angle) * 0.85,
        vx: 0,
        vy: 0,
        pinned: false,
        radius,
        degree: totalDeg,
        inCount: deg.inCount,
        outCount: deg.outCount,
      };
    });

    setRenderNodes(simNodesRef.current.map((n) => ({ ...n })));
    startSimulation();

    return () => {
      if (rafRef.current !== null) {
        cancelAnimationFrame(rafRef.current);
        rafRef.current = null;
      }
    };
  }, [graph.nodes, degreeMap, size.width, size.height, startSimulation]);

  // 滚轮缩放（以指针位置为中心，禁用页面穿透滚动）
  useEffect(() => {
    const svg = svgRef.current;
    if (!svg) return;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      const rect = svg.getBoundingClientRect();
      const sx = e.clientX - rect.left;
      const sy = e.clientY - rect.top;
      const cur = transformRef.current;
      const factor = e.deltaY < 0 ? 1.12 : 0.89;
      const nextK = Math.min(2.4, Math.max(0.45, cur.k * factor));
      const worldX = (sx - cur.x) / cur.k;
      const worldY = (sy - cur.y) / cur.k;
      setTransform({
        k: nextK,
        x: sx - worldX * nextK,
        y: sy - worldY * nextK,
      });
    };
    svg.addEventListener('wheel', onWheel, { passive: false });
    return () => svg.removeEventListener('wheel', onWheel);
  }, []);

  // 视图缩放与居中操作
  const zoomBy = (factor: number) => {
    const cur = transformRef.current;
    const cx = size.width / 2;
    const cy = size.height / 2;
    const nextK = Math.min(2.4, Math.max(0.45, cur.k * factor));
    const wx = (cx - cur.x) / cur.k;
    const wy = (cy - cur.y) / cur.k;
    setTransform({ k: nextK, x: cx - wx * nextK, y: cy - wy * nextK });
  };

  const fitView = () => {
    const nodes = simNodesRef.current;
    if (nodes.length === 0) {
      setTransform({ x: 0, y: 0, k: 1 });
      return;
    }
    let minX = Infinity;
    let maxX = -Infinity;
    let minY = Infinity;
    let maxY = -Infinity;
    for (const n of nodes) {
      minX = Math.min(minX, n.x - 90);
      maxX = Math.max(maxX, n.x + 90);
      minY = Math.min(minY, n.y - 60);
      maxY = Math.max(maxY, n.y + 60);
    }
    const spanX = Math.max(180, maxX - minX);
    const spanY = Math.max(180, maxY - minY);
    const nextK = Math.min(1.25, Math.max(0.55, Math.min((size.width - 80) / spanX, (size.height - 80) / spanY)));
    const midX = (minX + maxX) / 2;
    const midY = (minY + maxY) / 2;
    setTransform({
      k: nextK,
      x: size.width / 2 - midX * nextK,
      y: size.height / 2 - midY * nextK,
    });
  };

  const resetLayout = () => {
    const cx = size.width / 2;
    const cy = size.height / 2;
    const count = simNodesRef.current.length || 1;
    const r = Math.min(Math.min(size.width, size.height) * 0.3, 125 + count * 12);
    simNodesRef.current.forEach((n, idx) => {
      const angle = (2 * Math.PI * idx) / count - Math.PI / 2;
      n.x = cx + r * Math.cos(angle) + (Math.random() - 0.5) * 14;
      n.y = cy + r * Math.sin(angle) * 0.85 + (Math.random() - 0.5) * 14;
      n.vx = 0;
      n.vy = 0;
      n.pinned = false;
    });
    setTransform({ x: 0, y: 0, k: 1 });
    wakeSimRef.current();
  };

  // Pointer 拖拽事件（区分节点拖拽与画布平移）
  const handleCanvasPointerDown = (e: React.PointerEvent<SVGSVGElement>) => {
    if (e.button !== 0) return;
    svgRef.current?.setPointerCapture(e.pointerId);
    dragMetaRef.current = {
      type: 'pan',
      startClientX: e.clientX,
      startClientY: e.clientY,
      startPanX: transformRef.current.x,
      startPanY: transformRef.current.y,
      moved: false,
    };
    setPanning(true);
  };

  const handleNodePointerDown = (e: React.PointerEvent<SVGGElement>, nodeId: string) => {
    if (e.button !== 0) return;
    e.stopPropagation();
    svgRef.current?.setPointerCapture(e.pointerId);
    const targetNode = simNodesRef.current.find((n) => n.id === nodeId);
    if (targetNode) {
      targetNode.pinned = true;
      targetNode.vx = 0;
      targetNode.vy = 0;
    }
    dragMetaRef.current = {
      type: 'node',
      nodeId,
      startClientX: e.clientX,
      startClientY: e.clientY,
      startPanX: transformRef.current.x,
      startPanY: transformRef.current.y,
      moved: false,
    };
    setDraggingId(nodeId);
    wakeSimRef.current();
  };

  const handleCanvasPointerMove = (e: React.PointerEvent<SVGSVGElement>) => {
    const meta = dragMetaRef.current;
    if (!meta.type) return;

    const dx = e.clientX - meta.startClientX;
    const dy = e.clientY - meta.startClientY;
    if (!meta.moved && Math.hypot(dx, dy) > 5) {
      meta.moved = true;
    }

    if (meta.type === 'pan') {
      setTransform((prev) => ({
        ...prev,
        x: meta.startPanX + dx,
        y: meta.startPanY + dy,
      }));
      return;
    }

    if (meta.type === 'node' && meta.nodeId && svgRef.current) {
      const rect = svgRef.current.getBoundingClientRect();
      const cur = transformRef.current;
      const wx = (e.clientX - rect.left - cur.x) / cur.k;
      const wy = (e.clientY - rect.top - cur.y) / cur.k;
      const targetNode = simNodesRef.current.find((n) => n.id === meta.nodeId);
      if (targetNode) {
        targetNode.x = wx;
        targetNode.y = wy;
        targetNode.vx = 0;
        targetNode.vy = 0;
        setRenderNodes(simNodesRef.current.map((n) => ({ ...n })));
        wakeSimRef.current();
      }
    }
  };

  const handleCanvasPointerUp = (e: React.PointerEvent<SVGSVGElement>) => {
    const meta = dragMetaRef.current;
    if (svgRef.current?.hasPointerCapture(e.pointerId)) {
      svgRef.current.releasePointerCapture(e.pointerId);
    }

    if (meta.type === 'node' && meta.nodeId) {
      const targetNode = simNodesRef.current.find((n) => n.id === meta.nodeId);
      if (targetNode && !meta.moved) {
        // 极小位移视为点击，释放固定状态并跳转阅读/补查
        targetNode.pinned = false;
        if (targetNode.exists) {
          onSelectWiki(targetNode.id);
        } else {
          onResearchMissing(targetNode.label);
        }
      }
    }

    dragMetaRef.current = {
      type: null,
      startClientX: 0,
      startClientY: 0,
      startPanX: 0,
      startPanY: 0,
      moved: false,
    };
    setDraggingId(null);
    setPanning(false);
  };

  const focusNodeId = draggingId || hoveredId;
  const connectedSet = useMemo(() => {
    if (!focusNodeId) return null;
    const s = new Set<string>([focusNodeId]);
    for (const e of graph.edges) {
      if (e.source === focusNodeId) s.add(e.target);
      if (e.target === focusNodeId) s.add(e.source);
    }
    return s;
  }, [focusNodeId, graph.edges]);

  const nodeMap = useMemo(() => new Map(renderNodes.map((n) => [n.id, n])), [renderNodes]);
  const activeInspectNode = focusNodeId ? nodeMap.get(focusNodeId) || null : null;
  const brokenNodes = graph.nodes.filter((n) => !n.exists);

  const matchesCategory = useCallback(
    (n: SimNode) => {
      if (!categoryFilter) return true;
      if (categoryFilter === 'broken') return !n.exists;
      return n.exists && n.category?.toLowerCase() === categoryFilter;
    },
    [categoryFilter]
  );

  const toggleCategory = (key: string) => {
    setCategoryFilter((cur) => (cur === key ? null : key));
  };

  return (
    <div className={`${expanded ? 'fixed inset-0 z-40 bg-[#F8F9FB] p-5 flex flex-col' : 'px-7 py-6 max-w-5xl mx-auto'} animate-fade-up`}>
      {/* 极简标题与计数行 */}
      <div className="flex flex-wrap items-center justify-between gap-4 mb-4">
        <h2 className="font-headline text-lg font-semibold text-[#111827] flex items-center gap-2">
          <GitBranch className="w-4.5 h-4.5 text-[#2563EB]" />
          知识图谱
        </h2>

        <div className="flex items-center gap-3 text-xs font-mono-num text-[#64748B]">
          <span>{graph.nodes.length} 节点</span>
          <span>·</span>
          <span>{graph.edges.length} 连线</span>
          <span>·</span>
          <span className={brokenNodes.length > 0 ? 'text-rose-600 font-semibold' : 'text-emerald-600'}>
            {brokenNodes.length} 断链
          </span>
        </div>
      </div>

      {/* 交互式力导向星图主画布 */}
      <div
        ref={containerRef}
        className={`relative rounded-2xl overflow-hidden border transition-colors ${
          expanded ? 'flex-1 min-h-0' : 'h-[560px]'
        } ${
          darkTheme
            ? 'bg-[#0B1120] border-slate-800 shadow-[0_20px_50px_-20px_rgba(15,23,42,0.55)]'
            : 'bg-white border-[#E4E7EC] editorial-shadow'
        }`}
      >
        {/* 背景星云径向微光 */}
        <div
          className="pointer-events-none absolute inset-0"
          style={{
            background: darkTheme
              ? 'radial-gradient(circle at 22% 20%, rgba(37, 99, 235, 0.16), transparent 45%), radial-gradient(circle at 80% 78%, rgba(20, 184, 166, 0.13), transparent 48%)'
              : 'radial-gradient(circle at 20% 20%, rgba(37, 99, 235, 0.06), transparent 46%), radial-gradient(circle at 82% 80%, rgba(20, 184, 166, 0.06), transparent 48%)',
          }}
        />

        {/* 右上角毛玻璃交互控制坞 */}
        <div
          className={`absolute top-3.5 right-3.5 z-20 flex items-center gap-1 p-1 rounded-xl border backdrop-blur-md ${
            darkTheme
              ? 'bg-slate-900/75 border-slate-700/70 text-slate-200'
              : 'bg-white/85 border-stone-200 text-stone-700 shadow-xs'
          }`}
        >
          <button
            type="button"
            onClick={() => zoomBy(1.18)}
            title="放大"
            className={`p-1.5 rounded-lg transition cursor-pointer ${
              darkTheme ? 'hover:bg-slate-800' : 'hover:bg-stone-100'
            }`}
          >
            <ZoomIn className="w-3.5 h-3.5" />
          </button>
          <span className="font-mono-num text-[11px] px-1.5 opacity-80 select-none">
            {Math.round(transform.k * 100)}%
          </span>
          <button
            type="button"
            onClick={() => zoomBy(0.84)}
            title="缩小"
            className={`p-1.5 rounded-lg transition cursor-pointer ${
              darkTheme ? 'hover:bg-slate-800' : 'hover:bg-stone-100'
            }`}
          >
            <ZoomOut className="w-3.5 h-3.5" />
          </button>
          <div className={`w-px h-4 mx-0.5 ${darkTheme ? 'bg-slate-700' : 'bg-stone-200'}`} />
          <button
            type="button"
            onClick={fitView}
            title="居中适配视口"
            className={`p-1.5 rounded-lg transition cursor-pointer ${
              darkTheme ? 'hover:bg-slate-800' : 'hover:bg-stone-100'
            }`}
          >
            <Crosshair className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={resetLayout}
            title="释放固定并重新物理排布"
            className={`p-1.5 rounded-lg transition cursor-pointer ${
              darkTheme ? 'hover:bg-slate-800' : 'hover:bg-stone-100'
            }`}
          >
            <RefreshCw className="w-3.5 h-3.5" />
          </button>
          <div className={`w-px h-4 mx-0.5 ${darkTheme ? 'bg-slate-700' : 'bg-stone-200'}`} />
          <button
            type="button"
            onClick={() => setDarkTheme((d) => !d)}
            title={darkTheme ? '切换期刊亮色画布' : '切换星图暗色画布'}
            className={`p-1.5 rounded-lg transition cursor-pointer ${
              darkTheme ? 'hover:bg-slate-800 text-amber-300' : 'hover:bg-stone-100 text-indigo-700'
            }`}
          >
            {darkTheme ? <Sun className="w-3.5 h-3.5" /> : <Moon className="w-3.5 h-3.5" />}
          </button>
          <button
            type="button"
            onClick={() => setExpanded((v) => !v)}
            title={expanded ? '退出全屏' : '全屏沉浸探索'}
            className={`p-1.5 rounded-lg transition cursor-pointer ${
              darkTheme ? 'hover:bg-slate-800' : 'hover:bg-stone-100'
            }`}
          >
            {expanded ? <Minimize2 className="w-3.5 h-3.5" /> : <Maximize2 className="w-3.5 h-3.5" />}
          </button>
        </div>

        {/* 左上角可点击分类筛选图例 */}
        <div
          className={`absolute top-3.5 left-3.5 z-20 flex flex-wrap items-center gap-1 p-1 rounded-xl border backdrop-blur-md text-[11px] select-none ${
            darkTheme
              ? 'bg-slate-900/75 border-slate-700/70 text-slate-300'
              : 'bg-white/90 border-[#E4E7EC] text-[#4B5563] shadow-xs'
          }`}
        >
          {(
            [
              { key: 'architecture', label: '架构', dot: 'bg-[#3B82F6]' },
              { key: 'concept', label: '概念', dot: 'bg-[#14B8A6]' },
              { key: 'comparison', label: '对比', dot: 'bg-[#F59E0B]' },
              { key: 'broken', label: '断链', dot: 'border border-dashed border-rose-500 bg-rose-500/20' },
            ] as const
          ).map((item) => {
            const active = categoryFilter === item.key;
            return (
              <button
                key={item.key}
                type="button"
                onClick={() => toggleCategory(item.key)}
                title={active ? '点击取消筛选' : `仅高亮「${item.label}」节点`}
                className={`inline-flex items-center gap-1.5 px-2 py-1 rounded-lg transition cursor-pointer ${
                  active
                    ? darkTheme
                      ? 'bg-slate-700 text-white font-semibold'
                      : 'bg-[#EFF6FF] text-[#1D4ED8] font-semibold ring-1 ring-[#BFDBFE]'
                    : darkTheme
                    ? 'hover:bg-slate-800'
                    : 'hover:bg-[#F1F5F9]'
                }`}
              >
                <span className={`w-2 h-2 rounded-full ${item.dot}`} />
                {item.label}
              </button>
            );
          })}
        </div>

        {/* SVG 主渲染层 */}
        <svg
          ref={svgRef}
          width={size.width}
          height={size.height}
          viewBox={`0 0 ${size.width} ${size.height}`}
          onPointerDown={handleCanvasPointerDown}
          onPointerMove={handleCanvasPointerMove}
          onPointerUp={handleCanvasPointerUp}
          onPointerCancel={handleCanvasPointerUp}
          className={`relative z-10 w-full h-full select-none touch-none ${
            draggingId ? 'cursor-grabbing' : panning ? 'cursor-grabbing' : 'cursor-grab'
          }`}
        >
          <defs>
            {/* 细密点阵坐标背景 */}
            <pattern id="graph-dot-grid" width="28" height="28" patternUnits="userSpaceOnUse">
              <circle
                cx="1.5"
                cy="1.5"
                r="1"
                fill={darkTheme ? 'rgba(148, 163, 184, 0.22)' : 'rgba(120, 113, 108, 0.2)'}
              />
            </pattern>

            {/* 节点外发光滤镜 */}
            <filter id="node-glow" x="-60%" y="-60%" width="220%" height="220%">
              <feGaussianBlur stdDeviation="4.5" result="blur" />
              <feMerge>
                <feMergeNode in="blur" />
                <feMergeNode in="SourceGraphic" />
              </feMerge>
            </filter>

            {/* 方向箭头 */}
            <marker
              id="arrow-normal"
              viewBox="0 0 10 10"
              refX="8.5"
              refY="5"
              markerWidth="6.5"
              markerHeight="6.5"
              orient="auto"
            >
              <path d="M 0 1.2 L 9.5 5 L 0 8.8 L 2.2 5 z" fill={darkTheme ? '#64748B' : '#94A3B8'} />
            </marker>
            <marker
              id="arrow-highlight"
              viewBox="0 0 10 10"
              refX="8.5"
              refY="5"
              markerWidth="7"
              markerHeight="7"
              orient="auto"
            >
              <path d="M 0 1.2 L 9.5 5 L 0 8.8 L 2.2 5 z" fill="#38BDF8" />
            </marker>
            <marker
              id="arrow-broken"
              viewBox="0 0 10 10"
              refX="8.5"
              refY="5"
              markerWidth="6.5"
              markerHeight="6.5"
              orient="auto"
            >
              <path d="M 0 1.2 L 9.5 5 L 0 8.8 L 2.2 5 z" fill="#F43F5E" />
            </marker>
          </defs>

          <rect width={size.width} height={size.height} fill="url(#graph-dot-grid)" />

          <g transform={`translate(${transform.x}, ${transform.y}) scale(${transform.k})`}>
            {/* 1. 贝塞尔双向弧线层 */}
            {graph.edges.map((e, i) => {
              const s = nodeMap.get(e.source);
              const t = nodeMap.get(e.target);
              if (!s || !t || s.id === t.id) return null;

              const dx = t.x - s.x;
              const dy = t.y - s.y;
              const dist = Math.max(1, Math.hypot(dx, dy));
              const ux = dx / dist;
              const uy = dy / dist;

              // 双向边自动沿法线对称错开，避免重叠
              const hasReverse = edgePairs.has(`${e.target}=>${e.source}`);
              const curveOffset = hasReverse ? 28 : 11;
              const nx = -uy;
              const ny = ux;
              const cx = (s.x + t.x) / 2 + nx * curveOffset;
              const cy = (s.y + t.y) / 2 + ny * curveOffset;

              // 起点与终点精准裁剪在节点外缘
              const startX = s.x + ux * (s.radius + 4);
              const startY = s.y + uy * (s.radius + 4);
              const tdx = t.x - cx;
              const tdy = t.y - cy;
              const tLen = Math.max(1, Math.hypot(tdx, tdy));
              const endX = t.x - (tdx / tLen) * (t.radius + 8);
              const endY = t.y - (tdy / tLen) * (t.radius + 8);

              const isFocused = Boolean(
                focusNodeId && (e.source === focusNodeId || e.target === focusNodeId)
              );
              const filterDimmed = Boolean(
                categoryFilter && !matchesCategory(s) && !matchesCategory(t)
              );
              const isDimmed = connectedSet
                ? !(connectedSet.has(e.source) && connectedSet.has(e.target))
                : filterDimmed;

              const strokeColor = e.is_broken
                ? '#F43F5E'
                : isFocused
                ? '#38BDF8'
                : darkTheme
                ? 'rgba(148, 163, 184, 0.52)'
                : 'rgba(100, 116, 139, 0.58)';

              return (
                <path
                  key={`${e.source}-${e.target}-${i}`}
                  d={`M ${startX} ${startY} Q ${cx} ${cy} ${endX} ${endY}`}
                  fill="none"
                  stroke={strokeColor}
                  strokeWidth={isFocused ? 2.4 : 1.5}
                  strokeDasharray={e.is_broken ? '6 4' : undefined}
                  opacity={isDimmed ? 0.14 : isFocused ? 0.98 : 0.78}
                  markerEnd={
                    e.is_broken
                      ? 'url(#arrow-broken)'
                      : isFocused
                      ? 'url(#arrow-highlight)'
                      : 'url(#arrow-normal)'
                  }
                />
              );
            })}

            {/* 2. 可拖拽知识节点层 */}
            {renderNodes.map((n) => {
              const palette = getNodePalette(n.category);
              const isFocused = focusNodeId === n.id;
              const isDimmed = connectedSet ? !connectedSet.has(n.id) : !matchesCategory(n);
              const shortLabel = n.label.length > 18 ? `${n.label.slice(0, 18)}…` : n.label;
              const labelWidth = Math.max(76, shortLabel.length * 10.5 + 18);

              return (
                <g
                  key={n.id}
                  transform={`translate(${n.x}, ${n.y})`}
                  opacity={isDimmed ? 0.22 : 1}
                  className={draggingId === n.id ? 'cursor-grabbing' : 'cursor-pointer'}
                  onPointerDown={(e) => handleNodePointerDown(e, n.id)}
                  onPointerEnter={() => setHoveredId(n.id)}
                  onPointerLeave={() => setHoveredId((cur) => (cur === n.id ? null : cur))}
                >
                  {/* 断链脉冲圈 或 聚焦光环 */}
                  {!n.exists && (
                    <circle
                      r={n.radius + 4}
                      fill="none"
                      stroke="#F43F5E"
                      strokeWidth={1.6}
                      className="graph-pulse-ring"
                    />
                  )}
                  {isFocused && (
                    <circle
                      r={n.radius + 8}
                      fill={n.exists ? palette.glow : 'rgba(244, 63, 94, 0.35)'}
                      opacity={0.45}
                    />
                  )}

                  {/* 主圆体 */}
                  <circle
                    r={n.radius}
                    fill={n.exists ? palette.fill : darkTheme ? '#3F1222' : '#FFF1F2'}
                    stroke={n.exists ? (isFocused ? '#FFFFFF' : palette.stroke) : '#F43F5E'}
                    strokeWidth={isFocused ? 3 : 2}
                    strokeDasharray={n.exists ? undefined : '4 3'}
                    filter={n.exists && darkTheme ? 'url(#node-glow)' : undefined}
                  />

                  {/* 节点内部高光与连接度数字 */}
                  {n.exists && (
                    <circle
                      cx={-n.radius * 0.26}
                      cy={-n.radius * 0.26}
                      r={n.radius * 0.28}
                      fill="rgba(255,255,255,0.28)"
                    />
                  )}
                  <text
                    y="4"
                    textAnchor="middle"
                    fill={n.exists ? '#FFFFFF' : '#FB7185'}
                    className="text-[11px] font-bold font-mono-num pointer-events-none"
                  >
                    {n.exists ? n.degree : '?'}
                  </text>

                  {/* 固定钉小标记（用户手动拖放定位后出现） */}
                  {n.pinned && (
                    <circle
                      cx={n.radius * 0.72}
                      cy={-n.radius * 0.72}
                      r={4}
                      fill="#FACC15"
                      stroke={darkTheme ? '#0B1120' : '#FFFFFF'}
                      strokeWidth={1.5}
                    />
                  )}

                  {/* 高对比度圆角标题胶囊 */}
                  <g transform={`translate(0, ${n.radius + 19})`} className="pointer-events-none">
                    <rect
                      x={-labelWidth / 2}
                      y={-11}
                      width={labelWidth}
                      height={22}
                      rx={7}
                      fill={
                        darkTheme
                          ? isFocused
                            ? 'rgba(15, 23, 42, 0.96)'
                            : 'rgba(15, 23, 42, 0.78)'
                          : isFocused
                          ? 'rgba(255, 255, 255, 0.98)'
                          : 'rgba(255, 255, 255, 0.88)'
                      }
                      stroke={
                        isFocused
                          ? n.exists
                            ? palette.stroke
                            : '#F43F5E'
                          : darkTheme
                          ? 'rgba(148, 163, 184, 0.25)'
                          : 'rgba(28, 25, 23, 0.12)'
                      }
                      strokeWidth={isFocused ? 1.2 : 0.8}
                    />
                    <text
                      y="3.5"
                      textAnchor="middle"
                      fill={
                        n.exists
                          ? darkTheme
                            ? '#F1F5F9'
                            : '#141311'
                          : darkTheme
                          ? '#FDA4AF'
                          : '#BE123C'
                      }
                      className="text-[11px] font-medium"
                    >
                      {shortLabel}
                    </text>
                  </g>
                </g>
              );
            })}
          </g>
        </svg>

        {/* 左下角：悬停/拖拽节点毛玻璃详情浮卡 */}
        {activeInspectNode && (
          <div
            className={`absolute bottom-3.5 left-3.5 z-20 max-w-xs p-3.5 rounded-xl border backdrop-blur-md transition-all ${
              darkTheme
                ? 'bg-slate-900/85 border-slate-700/80 text-slate-100 shadow-lg'
                : 'bg-white/92 border-stone-200 text-stone-900 shadow-md'
            }`}
          >
            <div className="flex items-center justify-between gap-2 mb-1">
              <span
                className={`text-[10px] font-semibold px-2 py-0.5 rounded-full border ${
                  !activeInspectNode.exists
                    ? darkTheme
                      ? 'bg-rose-500/20 text-rose-200 border-rose-400/30'
                      : 'bg-rose-50 text-rose-700 border-rose-200'
                    : darkTheme
                    ? getNodePalette(activeInspectNode.category).badgeDark
                    : getNodePalette(activeInspectNode.category).badgeLight
                }`}
              >
                {activeInspectNode.exists ? activeInspectNode.category : '缺失概念'}
              </span>
              {activeInspectNode.pinned && (
                <span className="text-[10px] text-amber-400 font-medium">已手动固定位置</span>
              )}
            </div>
            <div className="text-xs font-bold leading-snug">{activeInspectNode.label}</div>
            <div
              className={`mt-2 flex items-center gap-3 text-[11px] font-mono-num ${
                darkTheme ? 'text-slate-300' : 'text-stone-600'
              }`}
            >
              <span>入链 {activeInspectNode.inCount}</span>
              <span>出链 {activeInspectNode.outCount}</span>
              {activeInspectNode.exists && <span>{activeInspectNode.word_count} 字</span>}
            </div>
          </div>
        )}

        {/* 右下角：极简操作提示 */}
        <div
          className={`absolute bottom-3.5 right-3.5 z-20 px-2.5 py-1 rounded-lg border backdrop-blur-md text-[11px] select-none ${
            darkTheme
              ? 'bg-slate-900/70 border-slate-700/60 text-slate-400'
              : 'bg-white/85 border-[#E4E7EC] text-[#64748B]'
          }`}
        >
          拖拽 · 缩放 · 点击打开
        </div>
      </div>

      {/* 待补齐断链快捷行动栏 */}
      {brokenNodes.length > 0 && (
        <div className="mt-4 p-4 rounded-xl bg-rose-50/80 border border-rose-200/90">
          <div className="text-xs font-semibold text-rose-900 mb-2">待补齐的断链概念（{brokenNodes.length}）</div>
          <div className="flex flex-wrap gap-2">
            {brokenNodes.map((bn) => (
              <button
                key={bn.id}
                onClick={() => onResearchMissing(bn.label)}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-white border border-rose-200 text-xs font-medium text-rose-700 hover:bg-rose-100 transition cursor-pointer shadow-2xs"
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
