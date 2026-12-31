import { BookOpen, CheckCircle2, Clock, FilePlus2, RefreshCw, Search, Sparkles, Trash2 } from 'lucide-react';
import type { ResearchRunSummary, WikiPageSummary } from '../api/client';

interface SidebarProps {
  pages: WikiPageSummary[];
  runs: ResearchRunSummary[];
  wikiQuery: string;
  onWikiQueryChange: (q: string) => void;
  activeTab: 'research' | 'wiki' | 'graph';
  selectedSlug: string | null;
  selectedRunId: string | null;
  onSelectWiki: (slug: string) => void;
  onSelectRun: (runId: string) => void;
  onDeleteRun: (runId: string, topic: string) => void;
  onNewResearch: () => void;
  onNewWikiPage: () => void;
  onSyncVault: () => void;
  syncing: boolean;
}

export function Sidebar({
  pages,
  runs,
  wikiQuery,
  onWikiQueryChange,
  activeTab,
  selectedSlug,
  selectedRunId,
  onSelectWiki,
  onSelectRun,
  onDeleteRun,
  onNewResearch,
  onNewWikiPage,
  onSyncVault,
  syncing,
}: SidebarProps) {
  return (
    <aside className="w-72 shrink-0 border-r border-stone-200 bg-white flex flex-col h-full overflow-hidden">
      {/* 顶部快捷发起研究 */}
      <div className="p-3 border-b border-stone-200">
        <button
          onClick={onNewResearch}
          className="w-full flex items-center justify-center gap-2 py-2 px-3 rounded-lg bg-[#1E40AF] text-white text-sm font-medium hover:bg-[#1E3A8A] transition cursor-pointer shadow-xs"
        >
          <Sparkles className="w-4 h-4" />
          发起新的深度研究
        </button>
      </div>

      {/* 上半区：LLM Wiki 知识目录 */}
      <div className="flex-1 min-h-0 flex flex-col border-b border-stone-200">
        <div className="px-3 pt-3 pb-2 flex items-center justify-between">
          <span className="text-xs font-semibold uppercase tracking-wider text-stone-500 flex items-center gap-1.5">
            <BookOpen className="w-3.5 h-3.5 text-blue-700" />
            LLM Wiki 知识库 ({pages.length})
          </span>
          <div className="flex items-center gap-1">
            <button
              onClick={onNewWikiPage}
              title="新建 Wiki 页面"
              className="p-1 rounded hover:bg-stone-100 text-stone-500 hover:text-stone-800 cursor-pointer"
            >
              <FilePlus2 className="w-3.5 h-3.5" />
            </button>
            <button
              onClick={onSyncVault}
              disabled={syncing}
              title="同步本地磁盘 Markdown 到 MySQL"
              className="p-1 rounded hover:bg-stone-100 text-stone-500 hover:text-stone-800 cursor-pointer disabled:opacity-40"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${syncing ? 'animate-spin' : ''}`} />
            </button>
          </div>
        </div>

        <div className="px-3 pb-2">
          <div className="relative">
            <Search className="w-3.5 h-3.5 text-stone-400 absolute left-2.5 top-2.5" />
            <input
              value={wikiQuery}
              onChange={(e) => onWikiQueryChange(e.target.value)}
              placeholder="搜索 Wiki 标题或摘要..."
              className="w-full pl-8 pr-2.5 py-1.5 text-xs text-stone-800 placeholder:text-stone-500 rounded-md bg-stone-50 border border-stone-300 focus:outline-none focus:border-blue-500 focus:bg-white"
            />
          </div>
        </div>

        <div className="flex-1 overflow-y-auto px-2 pb-2 space-y-1">
          {pages.length === 0 ? (
            <div className="text-xs text-stone-400 text-center py-6">暂无匹配的 Wiki 页面</div>
          ) : (
            pages.map((p) => {
              const active = activeTab === 'wiki' && selectedSlug === p.slug;
              return (
                <button
                  key={p.slug}
                  onClick={() => onSelectWiki(p.slug)}
                  className={`w-full text-left px-2.5 py-2 rounded-md transition cursor-pointer ${
                    active
                      ? 'bg-blue-50 text-blue-900 border border-blue-200'
                      : 'hover:bg-stone-100 text-stone-700 border border-transparent'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-medium text-stone-900 truncate">{p.title}</span>
                    <span className="text-[10px] px-1.5 py-0.5 rounded bg-stone-100 text-stone-600 shrink-0">
                      {p.category}
                    </span>
                  </div>
                  {p.summary && (
                    <p className="text-[11px] text-stone-600 line-clamp-1 mt-0.5">{p.summary}</p>
                  )}
                </button>
              );
            })
          )}
        </div>
      </div>

      {/* 下半区：历史深度研究任务（MySQL 持久化） */}
      <div className="h-[42%] flex flex-col min-h-0">
        <div className="px-3 pt-2.5 pb-1.5 flex items-center justify-between">
          <span className="text-xs font-semibold uppercase tracking-wider text-stone-500 flex items-center gap-1.5">
            <Clock className="w-3.5 h-3.5 text-stone-500" />
            历史研究任务 ({runs.length})
          </span>
        </div>

        <div className="flex-1 overflow-y-auto px-2 pb-2 space-y-1">
          {runs.length === 0 ? (
            <div className="text-xs text-stone-400 text-center py-6">
              还没有研究记录，点击上方按钮发起首次研究
            </div>
          ) : (
            runs.map((r) => {
              const active = activeTab === 'research' && selectedRunId === r.id;
              return (
                <div
                  key={r.id}
                  className={`group flex items-start gap-1 px-2.5 py-2 rounded-md transition ${
                    active ? 'bg-stone-900 text-white' : 'hover:bg-stone-100 text-stone-700'
                  }`}
                >
                  <button
                    onClick={() => onSelectRun(r.id)}
                    className="flex-1 min-w-0 text-left cursor-pointer"
                  >
                    <div className="text-xs font-medium line-clamp-1">{r.topic}</div>
                    <div className="flex items-center gap-1.5 mt-1 text-[10px]">
                      <span
                        className={`px-1.5 py-0.5 rounded ${
                          active ? 'bg-stone-700 text-stone-200' : 'bg-stone-100 text-stone-600'
                        }`}
                      >
                        {r.mode === 'deep' ? '深度' : '快速'}
                      </span>
                      {r.audit_rate !== null && (
                        <span
                          className={`px-1.5 py-0.5 rounded font-medium ${
                            r.audit_rate >= 80
                              ? 'bg-emerald-100 text-emerald-800'
                              : 'bg-amber-100 text-amber-800'
                          }`}
                        >
                          核验 {r.audit_rate}%
                        </span>
                      )}
                      {r.compiled_to_wiki && (
                        <span className="inline-flex items-center gap-0.5 text-emerald-600 font-medium">
                          <CheckCircle2 className="w-3 h-3" />
                          已入库
                        </span>
                      )}
                    </div>
                  </button>
                  <button
                    type="button"
                    title="删除此研究记录"
                    onClick={() => onDeleteRun(r.id, r.topic)}
                    className={`p-1 rounded opacity-0 group-hover:opacity-100 transition cursor-pointer shrink-0 ${
                      active
                        ? 'text-stone-400 hover:text-rose-300 hover:bg-stone-800'
                        : 'text-stone-400 hover:text-rose-600 hover:bg-rose-50'
                    }`}
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              );
            })
          )}
        </div>
      </div>
    </aside>
  );
}
