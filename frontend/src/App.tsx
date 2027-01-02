import { useCallback, useEffect, useRef, useState } from 'react';
import {
  Activity,
  BookOpen,
  FlaskConical,
  GitBranch,
  PanelRight,
  Plus,
} from 'lucide-react';
import {
  api,
  streamResearchSSE,
  type CompilePreview,
  type GraphData,
  type HealthStatus,
  type LintReport,
  type ResearchEventItem,
  type ResearchRunDetail,
  type ResearchRunSummary,
  type UploadedAttachment,
  type WikiPageDetail,
  type WikiPageSummary,
} from './api/client';
import { ContextDrawer, type DrawerMode } from './components/ContextDrawer';
import { GraphView } from './components/GraphView';
import { ResearchPanel } from './components/ResearchPanel';
import { WikiViewer } from './components/WikiViewer';

export default function App() {
  const [health, setHealth] = useState<HealthStatus | null>(null);
  const [activeTab, setActiveTab] = useState<'research' | 'wiki' | 'graph'>('research');
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [drawerMode, setDrawerMode] = useState<DrawerMode>('library');
  const [statusPopoverOpen, setStatusPopoverOpen] = useState(false);
  const statusRef = useRef<HTMLDivElement>(null);

  const [wikiPages, setWikiPages] = useState<WikiPageSummary[]>([]);
  const [wikiQuery, setWikiQuery] = useState('');
  const [selectedSlug, setSelectedSlug] = useState<string | null>(null);
  const [activeWikiPage, setActiveWikiPage] = useState<WikiPageDetail | null>(null);
  const [creatingWiki, setCreatingWiki] = useState(false);

  const [runs, setRuns] = useState<ResearchRunSummary[]>([]);
  const [selectedRunId, setSelectedRunId] = useState<string | null>(null);
  const [activeRun, setActiveRun] = useState<ResearchRunDetail | null>(null);

  const [topic, setTopic] = useState('');
  const [formResetSeed, setFormResetSeed] = useState(0);
  const [streaming, setStreaming] = useState(false);
  const [streamError, setStreamError] = useState<string | null>(null);
  const [liveEvents, setLiveEvents] = useState<ResearchEventItem[]>([]);
  const [liveMatchedTitles, setLiveMatchedTitles] = useState<string[]>([]);
  const [previewMatchedSlugs, setPreviewMatchedSlugs] = useState<string[]>([]);
  const abortRef = useRef<AbortController | null>(null);
  const activeStreamRunIdRef = useRef<string | null>(null);

  const [compilePreview, setCompilePreview] = useState<CompilePreview | null>(null);
  const [compilingPreview, setCompilingPreview] = useState(false);
  const [applyingCompile, setApplyingCompile] = useState(false);

  const [lintReport, setLintReport] = useState<LintReport | null>(null);
  const [runningLint, setRunningLint] = useState(false);

  const [graph, setGraph] = useState<GraphData>({ nodes: [], edges: [] });
  const [commits, setCommits] = useState<Array<{ hash: string; date: string; message: string }>>([]);
  const [syncing, setSyncing] = useState(false);
  const [toast, setToast] = useState<string | null>(null);

  const showToast = useCallback((msg: string) => {
    setToast(msg);
    setTimeout(() => setToast((cur) => (cur === msg ? null : cur)), 3600);
  }, []);

  const toggleDrawer = (mode?: DrawerMode) => {
    if (mode) {
      if (drawerOpen && drawerMode === mode) {
        setDrawerOpen(false);
        return;
      }
      setDrawerMode(mode);
      setDrawerOpen(true);
      return;
    }
    setDrawerOpen((v) => !v);
  };

  useEffect(() => {
    if (!statusPopoverOpen) return;
    const onDocClick = (e: MouseEvent) => {
      if (statusRef.current && !statusRef.current.contains(e.target as Node)) {
        setStatusPopoverOpen(false);
      }
    };
    document.addEventListener('mousedown', onDocClick);
    return () => document.removeEventListener('mousedown', onDocClick);
  }, [statusPopoverOpen]);

  const refreshAll = useCallback(async () => {
    const [hRes, pRes, rRes, gRes, cRes, lRes] = await Promise.allSettled([
      api.health(),
      api.listWikiPages(wikiQuery),
      api.listRuns(),
      api.getGraph(),
      api.getGitLog(),
      api.getLatestLint(),
    ]);
    if (hRes.status === 'fulfilled') setHealth(hRes.value);
    if (pRes.status === 'fulfilled') setWikiPages(pRes.value);
    if (rRes.status === 'fulfilled') setRuns(rRes.value);
    if (gRes.status === 'fulfilled') setGraph(gRes.value);
    if (cRes.status === 'fulfilled') setCommits(cRes.value.commits);
    if (lRes.status === 'fulfilled') setLintReport(lRes.value);
  }, [wikiQuery]);

  useEffect(() => {
    refreshAll();
  }, [refreshAll]);

  const handleSelectWiki = async (slug: string) => {
    setCreatingWiki(false);
    setSelectedSlug(slug);
    setActiveTab('wiki');
    try {
      const detail = await api.getWikiPage(slug);
      setActiveWikiPage(detail);
    } catch (e) {
      showToast(`读取 Wiki 失败：${(e as Error).message}`);
    }
  };

  const handleSelectRun = async (runId: string) => {
    setSelectedRunId(runId);
    setActiveTab('research');
    setStreamError(null);
    setCompilePreview(null);
    try {
      const detail = await api.getRun(runId);
      setActiveRun(detail);
      setTopic(detail.topic);
    } catch (e) {
      showToast(`读取研究记录失败：${(e as Error).message}`);
    }
  };

  const handleNewResearch = () => {
    setActiveTab('research');
    setSelectedRunId(null);
    setActiveRun(null);
    setTopic('');
    setCompilePreview(null);
    setStreamError(null);
    setFormResetSeed((n) => n + 1);
  };

  const handleStartResearch = async (params: {
    topic: string;
    mode: 'fast' | 'deep';
    include_arxiv: boolean;
    extra_requirements: string;
    use_wiki_context: boolean;
    attachments: UploadedAttachment[];
  }) => {
    setStreaming(true);
    setStreamError(null);
    setLiveEvents([]);
    setLiveMatchedTitles([]);
    setCompilePreview(null);
    setActiveRun(null);

    const ctrl = new AbortController();
    abortRef.current = ctrl;
    activeStreamRunIdRef.current = null;
    let createdRunId = '';

    try {
      await streamResearchSSE(
        params,
        (evName, data) => {
          if (evName === 'run_created') {
            createdRunId = String(data.run_id || '');
            activeStreamRunIdRef.current = createdRunId;
            setSelectedRunId(createdRunId);
            const wikiNames = (data.matched_titles as string[]) || [];
            const fileNames = ((data.attachment_names as string[]) || []).map((n) => `文件:${n}`);
            setLiveMatchedTitles([...wikiNames, ...fileNames]);
          } else if (evName === 'node_event') {
            setLiveEvents((prev) => [...prev, data as unknown as ResearchEventItem]);
          } else if (evName === 'run_error') {
            setStreamError(String(data.error || '未知错误'));
          } else if (evName === 'run_cancelled') {
            showToast('研究任务已中止');
          } else if (evName === 'run_completed') {
            createdRunId = String(data.run_id || createdRunId);
            showToast('研究完成，已归档并完成引用审计');
          }
        },
        ctrl.signal
      );
      await refreshAll();
      if (createdRunId) {
        const detail = await api.getRun(createdRunId);
        setActiveRun(detail);
      }
    } catch (e) {
      if ((e as Error).name !== 'AbortError') {
        setStreamError((e as Error).message);
      }
    } finally {
      setStreaming(false);
      abortRef.current = null;
      activeStreamRunIdRef.current = null;
    }
  };

  const handleAbortResearch = async () => {
    const runId = activeStreamRunIdRef.current || selectedRunId;
    if (runId) {
      try {
        const res = await api.stopRun(runId);
        showToast(res.dify_stopped ? '已停止 Dify 工作流任务' : '已中止当前研究');
      } catch {
        // 即便请求失败，依然立即中止前端 SSE 连接
      }
    }
    abortRef.current?.abort();
    await refreshAll();
  };

  const handlePreviewCompile = async (runId: string) => {
    setCompilingPreview(true);
    setDrawerMode('audit');
    setDrawerOpen(true);
    try {
      const preview = await api.compilePreview(runId);
      setCompilePreview(preview);
      showToast(`已生成 ${preview.pages.length} 篇 Wiki 编译 Diff`);
    } catch (e) {
      showToast(`生成 Diff 失败：${(e as Error).message}`);
    } finally {
      setCompilingPreview(false);
    }
  };

  const handleApplyCompile = async () => {
    if (!compilePreview) return;
    setApplyingCompile(true);
    try {
      const res = await api.compileApply({
        run_id: compilePreview.run_id,
        log_entry: compilePreview.log_entry,
        pages: compilePreview.pages,
      });
      setCompilePreview(null);
      await refreshAll();
      if (activeRun && activeRun.id === res.run_id) {
        const updated = await api.getRun(res.run_id);
        setActiveRun(updated);
      }
      showToast(`已写入 ${res.written_slugs.length} 篇 Wiki (${res.git_commit || 'HEAD'})`);
    } catch (e) {
      showToast(`写入失败：${(e as Error).message}`);
    } finally {
      setApplyingCompile(false);
    }
  };

  const handleRunLint = async () => {
    setRunningLint(true);
    setDrawerMode('lint');
    setDrawerOpen(true);
    try {
      const rep = await api.runLint();
      setLintReport(rep);
      await refreshAll();
      showToast(`体检完成（${rep.findings.length} 项待关注）`);
    } catch (e) {
      showToast(`执行 Lint 失败：${(e as Error).message}`);
    } finally {
      setRunningLint(false);
    }
  };

  const handleSaveWikiPage = async (
    slug: string,
    payload: { title: string; category: string; tags: string[]; summary: string; content: string }
  ) => {
    const saved = await api.upsertWikiPage(slug, payload);
    setCreatingWiki(false);
    setSelectedSlug(saved.slug);
    setActiveWikiPage(saved);
    await refreshAll();
    showToast(`已保存：${saved.title}`);
  };

  const handleDeleteWikiPage = async (slug: string) => {
    if (!window.confirm(`确认删除 Wiki 页面「${slug}」吗？`)) return;
    await api.deleteWikiPage(slug);
    setActiveWikiPage(null);
    setSelectedSlug(null);
    await refreshAll();
    showToast(`已删除：${slug}`);
  };

  const handleDeleteRun = async (runId: string, topicTitle: string) => {
    if (!window.confirm(`确认删除历史研究任务「${topicTitle}」吗？`)) return;
    try {
      await api.deleteRun(runId);
      if (selectedRunId === runId) {
        setSelectedRunId(null);
        setActiveRun(null);
        setCompilePreview(null);
      }
      await refreshAll();
      showToast('已删除研究记录');
    } catch (e) {
      showToast(`删除失败：${(e as Error).message}`);
    }
  };

  const handleSyncVault = async () => {
    setSyncing(true);
    try {
      const res = await api.syncVault();
      await refreshAll();
      showToast(`已同步 ${res.pages} 篇页面，${res.links} 条双链`);
    } catch (e) {
      showToast(`同步失败：${(e as Error).message}`);
    } finally {
      setSyncing(false);
    }
  };

  const jumpToResearch = (suggested: string) => {
    setTopic(suggested);
    setActiveTab('research');
  };

  const engineItems = [
    { label: 'MySQL', ok: Boolean(health?.database.ok), text: health?.database.ok ? '已连接' : '未连接', detail: health?.database.detail },
    { label: 'Milvus', ok: Boolean(health?.milvus?.ok), text: health?.milvus?.ok ? '就绪' : '离线', detail: health?.milvus?.detail },
    { label: 'Embedding', ok: Boolean(health?.embedding?.ok), text: health?.embedding?.ok ? 'Ollama' : '离线', detail: health?.embedding?.detail },
    { label: 'Dify', ok: Boolean(health?.dify.configured), text: health?.dify.configured ? '就绪' : '未配置', detail: health?.dify.base_url },
    { label: 'LLM', ok: Boolean(health?.llm.configured), text: health?.llm.configured ? health.llm.model : '规则', detail: health?.llm.base_url },
  ];
  const onlineCount = engineItems.filter((i) => i.ok).length;
  const allOnline = health !== null && onlineCount === 5;

  const TAB_TITLES: Record<'research' | 'wiki' | 'graph', string> = {
    research: '深度研究',
    wiki: '知识页',
    graph: '知识图谱',
  };

  return (
    <div className="h-screen flex overflow-hidden bg-[#F8F9FB] text-[#111827]">
      {/* 极简左侧图标轨 (64px)：仅保留主视图切换 + 左下角防遮挡引擎状态 */}
      <aside className="w-16 shrink-0 border-r border-[#E4E7EC] bg-[#F3F5F8] flex flex-col items-center justify-between py-4 z-30">
        <div className="flex flex-col items-center gap-5">
          <button
            type="button"
            onClick={handleNewResearch}
            title="DeepResearch Wiki · 新建研究"
            className="w-10 h-10 rounded-xl bg-gradient-to-br from-[#2563EB] to-[#0EA5E9] text-white flex items-center justify-center text-xs font-bold tracking-tight shadow-xs hover:brightness-105 transition cursor-pointer"
          >
            DR
          </button>

          <nav className="flex flex-col items-center gap-1.5" aria-label="主视图切换">
            <button
              type="button"
              onClick={() => setActiveTab('research')}
              title="深度研究"
              className={`w-12 py-1.5 rounded-xl flex flex-col items-center justify-center gap-0.5 transition cursor-pointer ${
                activeTab === 'research'
                  ? 'bg-[#EFF6FF] text-[#2563EB] ring-1 ring-[#BFDBFE]'
                  : 'text-[#64748B] hover:bg-[#E8EDF5] hover:text-[#111827]'
              }`}
            >
              <FlaskConical className="w-4 h-4" />
              <span className="text-[10px] font-medium leading-none">研究</span>
            </button>

            <button
              type="button"
              onClick={() => {
                setActiveTab('wiki');
                if (!activeWikiPage && !creatingWiki) {
                  if (wikiPages.length > 0) {
                    handleSelectWiki(wikiPages[0].slug);
                  } else {
                    setDrawerMode('library');
                    setDrawerOpen(true);
                  }
                }
              }}
              title="知识页"
              className={`w-12 py-1.5 rounded-xl flex flex-col items-center justify-center gap-0.5 transition cursor-pointer ${
                activeTab === 'wiki'
                  ? 'bg-[#EFF6FF] text-[#2563EB] ring-1 ring-[#BFDBFE]'
                  : 'text-[#64748B] hover:bg-[#E8EDF5] hover:text-[#111827]'
              }`}
            >
              <BookOpen className="w-4 h-4" />
              <span className="text-[10px] font-medium leading-none">知识</span>
            </button>

            <button
              type="button"
              onClick={() => setActiveTab('graph')}
              title="知识图谱"
              className={`w-12 py-1.5 rounded-xl flex flex-col items-center justify-center gap-0.5 transition cursor-pointer ${
                activeTab === 'graph'
                  ? 'bg-[#EFF6FF] text-[#2563EB] ring-1 ring-[#BFDBFE]'
                  : 'text-[#64748B] hover:bg-[#E8EDF5] hover:text-[#111827]'
              }`}
            >
              <GitBranch className="w-4 h-4" />
              <span className="text-[10px] font-medium leading-none">图谱</span>
            </button>
          </nav>
        </div>

        {/* 左下角：服务就绪状态按钮（向右上方弹出，绝不被右侧抽屉遮挡） */}
        <div ref={statusRef} className="relative">
          <button
            type="button"
            onClick={() => setStatusPopoverOpen((v) => !v)}
            title={allOnline ? '全部 5 项服务就绪（点击查看详情）' : `${onlineCount}/5 项服务在线（点击查看详情）`}
            className={`relative w-10 h-10 rounded-xl border flex flex-col items-center justify-center gap-0.5 transition cursor-pointer ${
              statusPopoverOpen
                ? 'bg-white border-[#BFDBFE] text-[#2563EB] shadow-xs'
                : 'bg-white/80 border-[#E4E7EC] text-[#4B5563] hover:bg-white hover:border-[#CBD5E1]'
            }`}
          >
            <Activity className="w-4 h-4" />
            <span
              className={`absolute top-1.5 right-1.5 w-2 h-2 rounded-full ring-2 ring-white ${
                allOnline ? 'bg-emerald-500' : health ? 'bg-amber-500' : 'bg-slate-400'
              }`}
            />
          </button>

          {statusPopoverOpen && (
            <div className="absolute left-full bottom-0 ml-2.5 w-64 rounded-xl bg-white border border-[#E4E7EC] p-3.5 editorial-shadow z-50 animate-fade-up">
              <div className="flex items-center justify-between pb-2 mb-2 border-b border-[#E4E7EC]">
                <span className="text-xs font-semibold text-[#111827]">服务运行状态</span>
                <span
                  className={`font-mono-num text-xs font-semibold ${
                    allOnline ? 'text-emerald-600' : 'text-amber-600'
                  }`}
                >
                  {onlineCount} / 5 就绪
                </span>
              </div>
              <ul className="space-y-2">
                {engineItems.map((item) => (
                  <li
                    key={item.label}
                    title={item.detail || ''}
                    className="flex items-center justify-between text-xs gap-2"
                  >
                    <span className="text-[#64748B]">{item.label}</span>
                    <span
                      className={`font-mono-num text-[11px] font-medium inline-flex items-center gap-1.5 ${
                        item.ok ? 'text-[#111827]' : 'text-rose-600'
                      }`}
                    >
                      <span
                        className={`w-1.5 h-1.5 rounded-full ${
                          item.ok ? 'bg-emerald-500' : 'bg-rose-500'
                        }`}
                      />
                      {item.text}
                    </span>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>
      </aside>

      {/* 右侧主容器 */}
      <div className="flex-1 flex flex-col min-w-0 overflow-hidden">
        {/* 极简顶部报头 (52px) */}
        <header className="h-[52px] shrink-0 border-b border-[#E4E7EC] bg-white/85 backdrop-blur-md px-6 flex items-center justify-between gap-4 z-20">
          <div className="flex items-center gap-2.5 min-w-0">
            <span className="font-headline text-[15px] font-semibold text-[#111827]">
              DeepResearch Wiki
            </span>
            <span className="text-[#CBD5E1] select-none">/</span>
            <span className="text-xs font-medium text-[#64748B]">{TAB_TITLES[activeTab]}</span>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={handleNewResearch}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-medium text-[#2563EB] hover:bg-[#EFF6FF] transition cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
              新研究
            </button>

            <button
              type="button"
              onClick={() => toggleDrawer()}
              className={`relative inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border text-xs font-medium transition cursor-pointer ${
                drawerOpen
                  ? 'bg-[#EFF6FF] border-[#BFDBFE] text-[#2563EB]'
                  : 'bg-white border-[#E4E7EC] text-[#374151] hover:bg-[#F8FAFC]'
              }`}
            >
              <PanelRight className="w-3.5 h-3.5" />
              <span>工作面板</span>
              <span className="font-mono-num text-[11px] px-1.5 py-0.2 rounded-full bg-[#F1F5F9] text-[#475569]">
                {wikiPages.length}
              </span>
              {compilePreview && !drawerOpen && (
                <span className="w-1.5 h-1.5 rounded-full bg-emerald-500" />
              )}
            </button>
          </div>
        </header>

        {/* 数据库未连接提示条 */}
        {health && !health.database.ok && (
          <div className="bg-rose-50 border-b border-rose-200 px-6 py-2 text-xs text-rose-800">
            MySQL 未连接（{health.database.target}）：{health.database.detail}
          </div>
        )}

        {/* 主体区：大呼吸感居中主轴 + 按需滑出右侧工作面板 */}
        <div className="flex-1 min-h-0 flex relative overflow-hidden">
          <main className="flex-1 min-w-0 overflow-y-auto">
            {activeTab === 'research' && (
              <ResearchPanel
                topic={topic}
                resetSeed={formResetSeed}
                onTopicChange={setTopic}
                activeRun={activeRun}
                liveEvents={liveEvents}
                streaming={streaming}
                streamError={streamError}
                liveMatchedTitles={liveMatchedTitles}
                compilingPreview={compilingPreview}
                onStartResearch={handleStartResearch}
                onAbortResearch={handleAbortResearch}
                onOpenWiki={handleSelectWiki}
                onPreviewCompile={handlePreviewCompile}
                onOpenAuditDrawer={() => {
                  setDrawerMode('audit');
                  setDrawerOpen(true);
                }}
                onMatchedSlugsChange={setPreviewMatchedSlugs}
                suggestedTopics={
                  (lintReport?.findings || [])
                    .map((f) => ({
                      label: f.title,
                      topic: f.suggested_topic || '',
                      fromLint: true,
                    }))
                    .filter((x) => x.topic.length > 0)
                    .slice(0, 3)
                }
              />
            )}

            {activeTab === 'wiki' && (
              <WikiViewer
                page={activeWikiPage}
                creating={creatingWiki}
                onSave={handleSaveWikiPage}
                onDelete={handleDeleteWikiPage}
                onOpenWiki={(slug) => handleSelectWiki(slug)}
                onResearchTopic={jumpToResearch}
                onCancelCreate={() => setCreatingWiki(false)}
                onOpenLibrary={() => {
                  setDrawerMode('library');
                  setDrawerOpen(true);
                }}
              />
            )}

            {activeTab === 'graph' && (
              <GraphView
                graph={graph}
                onSelectWiki={handleSelectWiki}
                onResearchMissing={(label) => jumpToResearch(`深入研究 ${label} 的核心原理与工程实践`)}
              />
            )}
          </main>

          {drawerOpen && (
            <ContextDrawer
              mode={drawerMode}
              onModeChange={setDrawerMode}
              onClose={() => setDrawerOpen(false)}
              pages={wikiPages}
              runs={runs}
              wikiQuery={wikiQuery}
              onWikiQueryChange={setWikiQuery}
              matchedSlugs={previewMatchedSlugs}
              selectedSlug={selectedSlug}
              selectedRunId={selectedRunId}
              onSelectWiki={handleSelectWiki}
              onSelectRun={handleSelectRun}
              onDeleteRun={handleDeleteRun}
              onNewWikiPage={() => {
                setCreatingWiki(true);
                setActiveTab('wiki');
                setDrawerOpen(false);
              }}
              onSyncVault={handleSyncVault}
              syncing={syncing}
              activeRun={activeRun}
              compilePreview={compilePreview}
              compilingPreview={compilingPreview}
              applyingCompile={applyingCompile}
              onPreviewCompile={handlePreviewCompile}
              onApplyCompile={handleApplyCompile}
              onClearCompilePreview={() => setCompilePreview(null)}
              lintReport={lintReport}
              runningLint={runningLint}
              onRunLint={handleRunLint}
              onResearchTopic={(suggested) => {
                jumpToResearch(suggested);
                setDrawerOpen(false);
              }}
              commits={commits}
            />
          )}
        </div>
      </div>

      {/* 底部轻提示 */}
      {toast && (
        <div className="fixed bottom-5 left-1/2 -translate-x-1/2 px-4 py-2 rounded-xl bg-[#0F172A] text-white text-xs font-medium editorial-shadow border border-slate-700/80 z-50 animate-fade-up">
          {toast}
        </div>
      )}
    </div>
  );
}
