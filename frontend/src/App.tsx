import { useCallback, useEffect, useRef, useState } from 'react';
import { BookOpen, Database, GitBranch, Sparkles } from 'lucide-react';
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
import { GraphView } from './components/GraphView';
import { ResearchPanel } from './components/ResearchPanel';
import { RightInspector } from './components/RightInspector';
import { Sidebar } from './components/Sidebar';
import { WikiViewer } from './components/WikiViewer';

export default function App() {
  const [health, setHealth] = useState<HealthStatus | null>(null);
  const [activeTab, setActiveTab] = useState<'research' | 'wiki' | 'graph'>('research');
  const [rightTab, setRightTab] = useState<'audit' | 'lint' | 'git'>('audit');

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
    setRightTab('audit');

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
            showToast('研究任务已中止（已通知 Dify 停止执行）');
          } else if (evName === 'run_completed') {
            createdRunId = String(data.run_id || createdRunId);
            showToast('深度研究完成，已自动归档至 /raw 并完成引用审计');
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
        showToast(res.dify_stopped ? '已向 Dify 发送中止指令并停止任务' : '已中止当前研究任务');
      } catch {
        // 即便请求失败，依然立即中止前端 SSE 连接
      }
    }
    abortRef.current?.abort();
    await refreshAll();
  };

  const handlePreviewCompile = async (runId: string) => {
    setCompilingPreview(true);
    setRightTab('audit');
    try {
      const preview = await api.compilePreview(runId);
      setCompilePreview(preview);
      showToast(`已生成 ${preview.pages.length} 篇 Wiki 编译 Diff，请在右侧审阅后确认写入`);
    } catch (e) {
      showToast(`生成编译 Diff 失败：${(e as Error).message}`);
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
      showToast(`已写入 ${res.written_slugs.length} 篇 Wiki 并提交 Git (${res.git_commit || 'HEAD'})`);
    } catch (e) {
      showToast(`写入 Wiki 失败：${(e as Error).message}`);
    } finally {
      setApplyingCompile(false);
    }
  };

  const handleRunLint = async () => {
    setRunningLint(true);
    setRightTab('lint');
    try {
      const rep = await api.runLint();
      setLintReport(rep);
      await refreshAll();
      showToast(`Wiki Lint 体检完成（发现 ${rep.findings.length} 项待关注）`);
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
    showToast(`已保存并提交 Git：${saved.title}`);
  };

  const handleDeleteWikiPage = async (slug: string) => {
    if (!window.confirm(`确认删除 Wiki 页面「${slug}」吗？该操作会同步更新 index.md 并提交 Git。`)) return;
    await api.deleteWikiPage(slug);
    setActiveWikiPage(null);
    setSelectedSlug(null);
    await refreshAll();
    showToast(`已删除 Wiki 页面：${slug}`);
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
      showToast('已删除该历史研究记录');
    } catch (e) {
      showToast(`删除失败：${(e as Error).message}`);
    }
  };

  const handleSyncVault = async () => {
    setSyncing(true);
    try {
      const res = await api.syncVault();
      await refreshAll();
      showToast(`同步完成：${res.pages} 篇页面，${res.links} 条双链（断链 ${res.broken_links}）`);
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

  return (
    <div className="h-screen flex flex-col overflow-hidden bg-[#FAF9F5]">
      {/* 顶部全局状态栏 */}
      <header className="h-12 shrink-0 bg-white border-b border-stone-200 px-4 flex items-center justify-between gap-4">
        <div className="flex items-center gap-4">
          <div className="flex items-center gap-2 font-bold text-stone-900 text-sm tracking-tight">
            <span className="w-6 h-6 rounded-md bg-[#1E40AF] text-white inline-flex items-center justify-center text-xs">
              DR
            </span>
            DeepResearch Wiki
          </div>

          <nav className="flex items-center gap-1 bg-stone-100 p-0.5 rounded-lg text-xs">
            <button
              onClick={() => setActiveTab('research')}
              className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md font-medium cursor-pointer ${
                activeTab === 'research' ? 'bg-white text-stone-900 shadow-2xs' : 'text-stone-600'
              }`}
            >
              <Sparkles className="w-3.5 h-3.5" />
              深度研究台
            </button>
            <button
              onClick={() => setActiveTab('wiki')}
              className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md font-medium cursor-pointer ${
                activeTab === 'wiki' ? 'bg-white text-stone-900 shadow-2xs' : 'text-stone-600'
              }`}
            >
              <BookOpen className="w-3.5 h-3.5" />
              Wiki 知识页
            </button>
            <button
              onClick={() => setActiveTab('graph')}
              className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md font-medium cursor-pointer ${
                activeTab === 'graph' ? 'bg-white text-stone-900 shadow-2xs' : 'text-stone-600'
              }`}
            >
              <GitBranch className="w-3.5 h-3.5" />
              双链知识图谱
            </button>
          </nav>
        </div>

        {/* 右侧：MySQL / Milvus / Ollama / Dify / LLM 实时状态 */}
        <div className="flex items-center gap-1.5 text-[11px]">
          <span
            title={health?.database.detail || ''}
            className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full border ${
              health?.database.ok
                ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                : 'bg-rose-50 border-rose-200 text-rose-700'
            }`}
          >
            <Database className="w-3 h-3" />
            MySQL {health?.database.ok ? '已连接' : '未配置'}
          </span>
          <span
            title={health?.milvus?.detail || ''}
            className={`px-2 py-0.5 rounded-full border ${
              health?.milvus?.ok
                ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                : 'bg-stone-100 border-stone-300 text-stone-600'
            }`}
          >
            Milvus {health?.milvus?.ok ? '就绪' : '离线'}
          </span>
          <span
            title={health?.embedding?.detail || ''}
            className={`px-2 py-0.5 rounded-full border ${
              health?.embedding?.ok
                ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                : 'bg-stone-100 border-stone-300 text-stone-600'
            }`}
          >
            Embedding {health?.embedding?.ok ? 'Ollama' : '离线'}
          </span>
          <span
            className={`px-2 py-0.5 rounded-full border ${
              health?.dify.configured
                ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                : 'bg-amber-50 border-amber-200 text-amber-800'
            }`}
          >
            Dify {health?.dify.configured ? '就绪' : '待填 Key'}
          </span>
          <span
            className={`px-2 py-0.5 rounded-full border ${
              health?.llm.configured
                ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                : 'bg-amber-50 border-amber-200 text-amber-800'
            }`}
          >
            LLM {health?.llm.configured ? health.llm.model : '规则'}
          </span>
        </div>
      </header>

      {/* 数据库未连接提示条 */}
      {health && !health.database.ok && (
        <div className="bg-amber-50 border-b border-amber-200 px-4 py-2 text-xs text-amber-900">
          <strong>提示：</strong>MySQL 8.0 尚未连接（{health.database.target}）。请复制项目根目录{' '}
          <code>.env.example</code> 为 <code>.env</code>，填入本机 MySQL 密码及 Dify / MiMo API Key 后重启后端。
          详情：{health.database.detail}
        </div>
      )}

      {/* 三栏主工作区 */}
      <div className="flex-1 min-h-0 flex overflow-hidden">
        <Sidebar
          pages={wikiPages}
          runs={runs}
          wikiQuery={wikiQuery}
          onWikiQueryChange={setWikiQuery}
          activeTab={activeTab}
          selectedSlug={selectedSlug}
          selectedRunId={selectedRunId}
          onSelectWiki={handleSelectWiki}
          onSelectRun={handleSelectRun}
          onDeleteRun={handleDeleteRun}
          onNewResearch={() => {
            setActiveTab('research');
            setSelectedRunId(null);
            setActiveRun(null);
            setTopic('');
            setCompilePreview(null);
            setStreamError(null);
            setFormResetSeed((n) => n + 1);
          }}
          onNewWikiPage={() => {
            setCreatingWiki(true);
            setActiveTab('wiki');
          }}
          onSyncVault={handleSyncVault}
          syncing={syncing}
        />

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
              onStartResearch={handleStartResearch}
              onAbortResearch={handleAbortResearch}
              onOpenWiki={handleSelectWiki}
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

        <RightInspector
          rightTab={rightTab}
          onRightTabChange={setRightTab}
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
          onResearchTopic={jumpToResearch}
          commits={commits}
        />
      </div>

      {/* 底部轻提示 */}
      {toast && (
        <div className="fixed bottom-4 left-1/2 -translate-x-1/2 px-4 py-2 rounded-lg bg-stone-900 text-white text-xs shadow-lg z-50">
          {toast}
        </div>
      )}
    </div>
  );
}
