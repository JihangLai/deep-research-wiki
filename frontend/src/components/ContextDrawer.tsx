import { useState } from 'react';
import {
  AlertTriangle,
  BookOpen,
  CheckCircle2,
  Clock,
  FilePlus2,
  GitCompare,
  Loader2,
  RefreshCw,
  Search,
  ShieldCheck,
  Sparkles,
  Stethoscope,
  Trash2,
  X,
} from 'lucide-react';
import type {
  CompilePreview,
  LintReport,
  ResearchRunDetail,
  ResearchRunSummary,
  WikiPageSummary,
} from '../api/client';

export type DrawerMode = 'library' | 'audit' | 'lint' | 'git';

interface ContextDrawerProps {
  mode: DrawerMode;
  onModeChange: (m: DrawerMode) => void;
  onClose: () => void;
  pages: WikiPageSummary[];
  runs: ResearchRunSummary[];
  wikiQuery: string;
  onWikiQueryChange: (q: string) => void;
  matchedSlugs: string[];
  selectedSlug: string | null;
  selectedRunId: string | null;
  onSelectWiki: (slug: string) => void;
  onSelectRun: (runId: string) => void;
  onDeleteRun: (runId: string, topic: string) => void;
  onNewWikiPage: () => void;
  onSyncVault: () => void;
  syncing: boolean;
  activeRun: ResearchRunDetail | null;
  compilePreview: CompilePreview | null;
  compilingPreview: boolean;
  applyingCompile: boolean;
  onPreviewCompile: (runId: string) => void;
  onApplyCompile: () => void;
  onClearCompilePreview: () => void;
  lintReport: LintReport | null;
  runningLint: boolean;
  onRunLint: () => void;
  onResearchTopic: (topic: string) => void;
  commits: Array<{ hash: string; date: string; message: string }>;
}

const KIND_LABELS: Record<string, { text: string; cls: string }> = {
  broken_link: { text: '断链', cls: 'bg-rose-50 text-rose-700 border border-rose-200' },
  conflict: { text: '观点冲突', cls: 'bg-amber-50 text-amber-800 border border-amber-200' },
  stale: { text: '过期风险', cls: 'bg-orange-50 text-orange-700 border border-orange-200' },
  gap: { text: '知识盲区', cls: 'bg-[#EFF6FF] text-[#1D4ED8] border border-[#BFDBFE]' },
};

const DRAWER_META: Record<DrawerMode, { title: string; subtitle: string }> = {
  library: { title: '知识库', subtitle: '浏览已有 Wiki 页面与待入库研究' },
  audit: { title: '研报核验与入库', subtitle: '校验当前研报引用来源，预览改动并写入 Wiki' },
  lint: { title: '全库健康巡检', subtitle: '扫描全库断链、观点冲突、过期结论与知识盲区' },
  git: { title: '版本记录', subtitle: '本地 Markdown 知识库的 Git 提交历史' },
};

export function ContextDrawer({
  mode,
  onModeChange,
  onClose,
  pages,
  runs,
  wikiQuery,
  onWikiQueryChange,
  matchedSlugs,
  selectedSlug,
  selectedRunId,
  onSelectWiki,
  onSelectRun,
  onDeleteRun,
  onNewWikiPage,
  onSyncVault,
  syncing,
  activeRun,
  compilePreview,
  compilingPreview,
  applyingCompile,
  onPreviewCompile,
  onApplyCompile,
  onClearCompilePreview,
  lintReport,
  runningLint,
  onRunLint,
  onResearchTopic,
  commits,
}: ContextDrawerProps) {
  const [showCompiled, setShowCompiled] = useState(false);
  const matchedSet = new Set(matchedSlugs);
  const compiledCount = runs.filter((r) => r.compiled_to_wiki).length;
  const visibleRuns = showCompiled ? runs : runs.filter((r) => !r.compiled_to_wiki);

  return (
    <aside className="w-[364px] max-w-[92vw] shrink-0 border-l border-[#E4E7EC] bg-white flex flex-col h-full overflow-hidden editorial-drawer-shadow animate-drawer-in z-20">
      {/* 抽屉页头 */}
      <div className="px-5 pt-4 pb-3 border-b border-[#E4E7EC] bg-[#F8FAFC]">
        <div className="flex items-start justify-between gap-2 mb-3">
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <span className="w-2 h-2 rounded-full bg-[#2563EB] shrink-0" />
              <h2 className="text-sm font-semibold text-[#111827] truncate">
                {DRAWER_META[mode].title}
              </h2>
            </div>
            <p className="text-[11px] text-[#64748B] mt-0.5 pl-4 leading-snug">
              {DRAWER_META[mode].subtitle}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            title="收起"
            className="p-1 rounded-lg text-[#64748B] hover:text-[#111827] hover:bg-[#E8EDF5] transition cursor-pointer shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* 4 视图分段切换 */}
        <div className="grid grid-cols-4 gap-1 p-1 rounded-xl bg-[#EEF2F6] border border-[#E4E7EC] text-[11px] font-medium">
          {(
            [
              ['library', '知识库'],
              ['audit', '核验入库'],
              ['lint', '知识体检'],
              ['git', '版本'],
            ] as const
          ).map(([key, label]) => (
            <button
              key={key}
              type="button"
              onClick={() => onModeChange(key)}
              className={`py-1 rounded-lg transition cursor-pointer ${
                mode === key
                  ? 'bg-white text-[#2563EB] font-semibold shadow-2xs'
                  : 'text-[#64748B] hover:text-[#111827]'
              }`}
            >
              {label}
            </button>
          ))}
        </div>
      </div>

      {/* 抽屉滚动内容区 */}
      <div className="flex-1 overflow-y-auto p-5 space-y-5">
        {mode === 'library' && (
          <>
            <section className="space-y-2.5">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold text-[#111827] flex items-center gap-1.5">
                  <BookOpen className="w-3.5 h-3.5 text-[#2563EB]" />
                  Wiki
                  <span className="font-mono-num text-[11px] text-[#64748B]">({pages.length})</span>
                </span>
                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    onClick={onNewWikiPage}
                    title="新建 Wiki 知识页"
                    className="inline-flex items-center gap-1 px-2 py-1 rounded-lg text-[11px] font-medium text-[#2563EB] bg-[#EFF6FF] hover:bg-[#DBEAFE] transition cursor-pointer"
                  >
                    <FilePlus2 className="w-3 h-3" />
                    新建
                  </button>
                  <button
                    type="button"
                    onClick={onSyncVault}
                    disabled={syncing}
                    title="同步本地磁盘 Markdown 到 MySQL"
                    className="p-1.5 rounded-lg text-[#64748B] hover:text-[#111827] hover:bg-[#F1F5F9] transition cursor-pointer disabled:opacity-40"
                  >
                    <RefreshCw className={`w-3.5 h-3.5 ${syncing ? 'animate-spin' : ''}`} />
                  </button>
                </div>
              </div>

              <div className="relative">
                <Search className="w-3.5 h-3.5 text-[#94A3B8] absolute left-3 top-2.5" />
                <input
                  value={wikiQuery}
                  onChange={(e) => onWikiQueryChange(e.target.value)}
                  placeholder="搜索 Wiki 标题或摘要..."
                  className="w-full pl-8.5 pr-3 py-1.5 text-xs text-[#111827] placeholder:text-[#94A3B8] rounded-lg bg-[#F8FAFC] border border-[#E4E7EC] focus:bg-white focus:outline-none focus:border-[#2563EB] transition"
                />
              </div>

              {pages.length === 0 ? (
                <div className="text-xs text-[#94A3B8] text-center py-6 bg-[#F8FAFC] rounded-xl border border-dashed border-[#E4E7EC]">
                  暂无匹配的 Wiki 页面
                </div>
              ) : (
                <ul className="space-y-1.5">
                  {pages.map((p) => {
                    const active = selectedSlug === p.slug;
                    const hitRrf = matchedSet.has(p.slug);
                    return (
                      <li key={p.slug}>
                        <button
                          type="button"
                          onClick={() => onSelectWiki(p.slug)}
                          className={`relative w-full text-left px-3 py-2.5 rounded-xl border transition cursor-pointer focus:outline-none ${
                            active
                              ? 'bg-[#EFF6FF] border-[#BFDBFE]'
                              : 'bg-[#F8FAFC] border-transparent hover:bg-[#F1F5F9] hover:border-[#E4E7EC]'
                          }`}
                        >
                          {active && (
                            <span className="absolute left-0 top-2.5 bottom-2.5 w-[2.5px] rounded-r-full bg-[#2563EB]" />
                          )}
                          <div className="flex items-center justify-between gap-2">
                            <span
                              className={`text-xs font-medium truncate ${
                                active ? 'text-[#1E3A8A] font-semibold' : 'text-[#111827]'
                              }`}
                            >
                              {p.title}
                            </span>
                            {hitRrf ? (
                              <span className="font-mono-num text-[10px] font-semibold px-1.5 py-0.5 rounded-full bg-[#DBEAFE] text-[#1D4ED8] shrink-0">
                                RRF
                              </span>
                            ) : (
                              <span className="font-mono-num text-[10px] text-[#64748B] shrink-0">
                                {p.category}
                              </span>
                            )}
                          </div>
                          {p.summary && (
                            <p className="text-[11px] text-[#64748B] line-clamp-1 mt-1">{p.summary}</p>
                          )}
                        </button>
                      </li>
                    );
                  })}
                </ul>
              )}
            </section>

            {/* 历史研究（默认仅展示未入库，可一键展开已入库） */}
            <section className="space-y-2.5 pt-4 border-t border-[#E4E7EC]">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-semibold text-[#111827] flex items-center gap-1.5">
                  <Clock className="w-3.5 h-3.5 text-[#64748B]" />
                  待入库研究
                  <span className="font-mono-num text-[11px] text-[#64748B]">
                    ({runs.length - compiledCount})
                  </span>
                </span>
                {compiledCount > 0 && (
                  <button
                    type="button"
                    onClick={() => setShowCompiled((v) => !v)}
                    className="text-[11px] font-medium text-[#64748B] hover:text-[#2563EB] transition cursor-pointer"
                  >
                    {showCompiled ? '隐藏已入库' : `已入库 (${compiledCount})`}
                  </button>
                )}
              </div>

              {visibleRuns.length === 0 ? (
                <div className="text-xs text-[#94A3B8] text-center py-5">
                  {compiledCount > 0 ? '全部研究均已入库' : '暂无研究记录'}
                </div>
              ) : (
                <ul className="space-y-1.5">
                  {visibleRuns.map((r) => {
                    const active = selectedRunId === r.id;
                    return (
                      <li
                        key={r.id}
                        className={`relative group flex items-start gap-1.5 px-3 py-2.5 rounded-xl border transition ${
                          active
                            ? 'bg-[#EFF6FF] border-[#BFDBFE]'
                            : 'bg-[#F8FAFC] border-[#E4E7EC]/80 hover:bg-[#F1F5F9]'
                        }`}
                      >
                        {active && (
                          <span className="absolute left-0 top-2.5 bottom-2.5 w-[2.5px] rounded-r-full bg-[#2563EB]" />
                        )}
                        <button
                          type="button"
                          onClick={() => onSelectRun(r.id)}
                          className="flex-1 min-w-0 text-left cursor-pointer focus:outline-none"
                        >
                          <div
                            className={`text-xs font-medium line-clamp-1 ${
                              active ? 'text-[#1E3A8A] font-semibold' : 'text-[#111827]'
                            }`}
                          >
                            {r.topic}
                          </div>
                          <div className="flex items-center flex-wrap gap-1.5 mt-1.5 text-[10px]">
                            <span
                              className={`px-1.5 py-0.5 rounded-md ${
                                active ? 'bg-white/80 text-[#1E40AF]' : 'bg-[#EEF2F6] text-[#475569]'
                              }`}
                            >
                              {r.mode === 'deep' ? '深度' : '快速'}
                            </span>
                            {r.audit_rate !== null && (
                              <span
                                className={`font-mono-num px-1.5 py-0.5 rounded-md font-semibold ${
                                  r.audit_rate >= 80
                                    ? 'bg-emerald-50 text-emerald-700'
                                    : 'bg-amber-50 text-amber-700'
                                }`}
                              >
                                核验 {r.audit_rate}%
                              </span>
                            )}
                            {r.compiled_to_wiki && (
                              <span className="inline-flex items-center gap-0.5 font-medium text-[#2563EB]">
                                <CheckCircle2 className="w-3 h-3" />
                                已入库
                              </span>
                            )}
                          </div>
                        </button>
                        <button
                          type="button"
                          title="删除"
                          onClick={() => onDeleteRun(r.id, r.topic)}
                          className="p-1 rounded-lg opacity-0 group-hover:opacity-100 transition cursor-pointer shrink-0 text-[#94A3B8] hover:text-rose-600 hover:bg-rose-50"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </li>
                    );
                  })}
                </ul>
              )}
            </section>
          </>
        )}

        {/* 研报核验与入库 */}
        {mode === 'audit' && (
          <>
            {compilePreview && (
              <div className="rounded-xl bg-[#F8FAFC] border border-[#BFDBFE] p-4 space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-semibold text-[#111827] flex items-center gap-1.5">
                    <GitCompare className="w-4 h-4 text-[#2563EB]" />
                    入库改动预览
                  </span>
                  <span className="text-[10px] font-medium px-2 py-0.5 rounded-full bg-[#EFF6FF] text-[#1D4ED8] border border-[#BFDBFE]">
                    {compilePreview.engine_mode === 'llm' ? 'LLM 语义编译' : '规则兜底'}
                  </span>
                </div>

                <p className="text-xs text-[#4B5563] leading-relaxed">{compilePreview.log_entry}</p>

                {compilePreview.fallback_reason && (
                  <div className="p-2.5 rounded-lg bg-amber-50 border border-amber-200 text-[11px] text-amber-800">
                    <strong>降级说明：</strong>
                    {compilePreview.fallback_reason}
                  </div>
                )}

                <div className="space-y-3">
                  {compilePreview.pages.map((p) => {
                    const added = p.diff.split('\n').filter((l) => l.startsWith('+') && !l.startsWith('+++')).length;
                    const removed = p.diff.split('\n').filter((l) => l.startsWith('-') && !l.startsWith('---')).length;
                    return (
                      <div key={p.slug} className="rounded-xl overflow-hidden border border-slate-800 bg-[#0F172A]">
                        <div className="px-3 py-2 bg-slate-900 border-b border-slate-800 flex items-center justify-between gap-2 text-[11px]">
                          <span className="font-mono-num font-medium text-slate-200 truncate">
                            wiki/{p.slug}.md
                          </span>
                          <span className="font-mono-num text-[10px] px-1.5 py-0.5 rounded bg-emerald-500/20 text-emerald-300 shrink-0">
                            +{added} / -{removed}
                          </span>
                        </div>
                        <pre className="p-3 text-[10.5px] font-mono-num leading-relaxed max-h-56 overflow-auto bg-[#0B1120] text-slate-300">
                          {p.diff.split('\n').map((line, i) => {
                            let cls = 'text-slate-300';
                            if (line.startsWith('+') && !line.startsWith('+++')) cls = 'text-emerald-400';
                            else if (line.startsWith('-') && !line.startsWith('---')) cls = 'text-rose-400';
                            else if (line.startsWith('@@')) cls = 'text-sky-400';
                            return (
                              <div key={i} className={cls}>
                                {line || ' '}
                              </div>
                            );
                          })}
                        </pre>
                      </div>
                    );
                  })}
                </div>

                <div className="flex gap-2 pt-1">
                  <button
                    type="button"
                    onClick={onClearCompilePreview}
                    className="flex-1 py-2 rounded-lg border border-[#E4E7EC] bg-white text-xs font-medium text-[#4B5563] hover:bg-[#F8FAFC] transition cursor-pointer"
                  >
                    取消
                  </button>
                  <button
                    type="button"
                    onClick={onApplyCompile}
                    disabled={applyingCompile}
                    className="flex-[2] py-2 rounded-lg bg-[#2563EB] text-white text-xs font-semibold hover:bg-[#1D4ED8] disabled:opacity-50 flex items-center justify-center gap-1.5 transition cursor-pointer"
                  >
                    {applyingCompile ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <CheckCircle2 className="w-3.5 h-3.5" />
                    )}
                    确认写入知识库
                  </button>
                </div>
              </div>
            )}

            {activeRun ? (
              <div className="rounded-xl bg-[#F8FAFC] border border-[#E4E7EC] p-4 space-y-3.5">
                <div className="space-y-1">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-semibold text-[#111827] flex items-center gap-1.5">
                      <ShieldCheck className="w-4 h-4 text-emerald-600" />
                      当前研报信源核验
                    </span>
                    {activeRun.audit_rate !== null && (
                      <span
                        className={`font-mono-num text-xs font-semibold px-2.5 py-0.5 rounded-full ${
                          activeRun.audit_rate >= 80
                            ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                            : 'bg-amber-50 text-amber-700 border border-amber-200'
                        }`}
                      >
                        {activeRun.audit_rate}%
                      </span>
                    )}
                  </div>
                  <p className="text-[11px] text-[#64748B] line-clamp-1" title={activeRun.topic}>
                    {activeRun.topic}
                  </p>
                </div>

                {activeRun.audit_rate !== null && (
                  <div className="w-full h-1.5 bg-[#E2E8F0] rounded-full overflow-hidden">
                    <div
                      className={`h-full rounded-full transition-all duration-500 ${
                        activeRun.audit_rate >= 80 ? 'bg-emerald-500' : 'bg-amber-500'
                      }`}
                      style={{ width: `${Math.min(100, Math.max(0, activeRun.audit_rate))}%` }}
                    />
                  </div>
                )}

                <div className="grid grid-cols-2 gap-2.5 text-xs">
                  <div className="p-2.5 rounded-xl bg-white border border-[#E4E7EC]">
                    <div className="text-[11px] text-[#64748B]">信源池</div>
                    <div className="font-mono-num text-base font-bold text-[#111827] mt-0.5">
                      {activeRun.audit_source_count} 条
                    </div>
                  </div>
                  <div className="p-2.5 rounded-xl bg-white border border-[#E4E7EC]">
                    <div className="text-[11px] text-[#64748B]">白名单通过</div>
                    <div className="font-mono-num text-base font-bold text-emerald-600 mt-0.5">
                      {activeRun.audit_verified_count} / {activeRun.audit_cited_count}
                    </div>
                  </div>
                  <div className="p-2.5 rounded-xl bg-white border border-[#E4E7EC]">
                    <div className="text-[11px] text-[#64748B]">未证实链接</div>
                    <div
                      className={`font-mono-num text-base font-bold mt-0.5 ${
                        activeRun.audit_unverified_count > 0 ? 'text-rose-600' : 'text-[#111827]'
                      }`}
                    >
                      {activeRun.audit_unverified_count} 条
                    </div>
                  </div>
                  <div className="p-2.5 rounded-xl bg-white border border-[#E4E7EC]">
                    <div className="text-[11px] text-[#64748B]">耗时 / Tokens</div>
                    <div className="font-mono-num text-xs font-semibold text-[#111827] mt-1.5">
                      {(activeRun.latency_ms / 1000).toFixed(1)}s · {activeRun.total_tokens}
                    </div>
                  </div>
                </div>

                {activeRun.report_file_path && (
                  <div className="text-[11px] text-[#64748B] font-mono-num truncate bg-[#EEF2F6] px-2.5 py-1.5 rounded-lg">
                    {activeRun.report_file_path}
                  </div>
                )}

                {activeRun.report_markdown && !compilePreview && (
                  <button
                    type="button"
                    onClick={() => onPreviewCompile(activeRun.id)}
                    disabled={compilingPreview}
                    className="w-full py-2 px-3 rounded-lg bg-[#2563EB] text-white text-xs font-semibold hover:bg-[#1D4ED8] disabled:opacity-50 flex items-center justify-center gap-1.5 transition cursor-pointer"
                  >
                    {compilingPreview ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <GitCompare className="w-3.5 h-3.5" />
                    )}
                    预览入库改动
                  </button>
                )}
              </div>
            ) : (
              !compilePreview && (
                <div className="rounded-xl border border-dashed border-[#E4E7EC] bg-[#F8FAFC] p-5 text-center space-y-2.5">
                  <p className="text-xs text-[#64748B] leading-relaxed">
                    请先完成一次研究，或在「知识库」选中一条历史研究以查看引用核验与入库改动。
                  </p>
                  <button
                    type="button"
                    onClick={() => onModeChange('library')}
                    className="inline-flex items-center gap-1 px-3 py-1 rounded-lg bg-white border border-[#E4E7EC] text-xs font-medium text-[#2563EB] hover:bg-[#EFF6FF] transition cursor-pointer"
                  >
                    前往知识库选择
                  </button>
                </div>
              )
            )}
          </>
        )}

        {/* 全库健康巡检 */}
        {mode === 'lint' && (
          <div className="space-y-4">
            <button
              type="button"
              onClick={onRunLint}
              disabled={runningLint}
              className="w-full py-2 px-4 rounded-lg bg-[#2563EB] text-white text-xs font-semibold hover:bg-[#1D4ED8] disabled:opacity-50 flex items-center justify-center gap-1.5 transition cursor-pointer"
            >
              {runningLint ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <Stethoscope className="w-3.5 h-3.5" />
              )}
              {runningLint ? '正在巡检全库...' : '扫描全库断链与盲区'}
            </button>

            {lintReport ? (
              <div className="space-y-3.5">
                <div className="rounded-xl bg-[#F8FAFC] border border-[#E4E7EC] p-4 space-y-2.5">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-semibold text-[#111827]">体检结论</span>
                    <span className="text-[10px] font-medium px-2 py-0.5 rounded-full bg-[#EEF2F6] text-[#475569]">
                      {lintReport.run_mode === 'hybrid' ? '规则 + LLM' : '规则检测'}
                    </span>
                  </div>
                  <p className="text-xs text-[#4B5563] leading-relaxed">{lintReport.summary}</p>
                  {lintReport.fallback_reason && (
                    <div className="p-2.5 rounded-lg bg-amber-50 border border-amber-200 text-[11px] text-amber-800">
                      <strong>降级说明：</strong>
                      {lintReport.fallback_reason}
                    </div>
                  )}
                  <div className="grid grid-cols-4 gap-2 text-center pt-1">
                    <div className="p-2 rounded-lg bg-white border border-[#E4E7EC]">
                      <div className="text-[10px] text-[#64748B]">断链</div>
                      <div className="font-mono-num text-base font-bold text-rose-600">
                        {lintReport.broken_link_count}
                      </div>
                    </div>
                    <div className="p-2 rounded-lg bg-white border border-[#E4E7EC]">
                      <div className="text-[10px] text-[#64748B]">冲突</div>
                      <div className="font-mono-num text-base font-bold text-amber-600">
                        {lintReport.conflict_count}
                      </div>
                    </div>
                    <div className="p-2 rounded-lg bg-white border border-[#E4E7EC]">
                      <div className="text-[10px] text-[#64748B]">过期</div>
                      <div className="font-mono-num text-base font-bold text-orange-600">
                        {lintReport.stale_count}
                      </div>
                    </div>
                    <div className="p-2 rounded-lg bg-white border border-[#E4E7EC]">
                      <div className="text-[10px] text-[#64748B]">盲区</div>
                      <div className="font-mono-num text-base font-bold text-[#2563EB]">
                        {lintReport.gap_count}
                      </div>
                    </div>
                  </div>
                </div>

                <div className="space-y-2.5">
                  {lintReport.findings.length === 0 ? (
                    <div className="text-xs font-medium text-emerald-700 bg-emerald-50 border border-emerald-200 rounded-xl p-4 text-center">
                      未发现断链、冲突或盲区。
                    </div>
                  ) : (
                    lintReport.findings.map((f, idx) => {
                      const badge = KIND_LABELS[f.kind] || KIND_LABELS.gap;
                      return (
                        <div key={idx} className="rounded-xl border border-[#E4E7EC] bg-white p-3.5 space-y-2">
                          <div className="flex items-center justify-between gap-2">
                            <span className={`text-[10px] px-2 py-0.5 rounded-full font-medium ${badge.cls}`}>
                              {badge.text}
                            </span>
                            <span className="font-mono-num text-[10px] text-[#94A3B8] uppercase">
                              {f.severity}
                            </span>
                          </div>
                          <div className="text-xs font-semibold text-[#111827] flex items-start gap-1.5">
                            <AlertTriangle className="w-3.5 h-3.5 text-amber-500 shrink-0 mt-0.5" />
                            {f.title}
                          </div>
                          <p className="text-[11.5px] text-[#4B5563] leading-relaxed">{f.detail}</p>
                          {f.suggested_topic && (
                            <button
                              type="button"
                              onClick={() => onResearchTopic(f.suggested_topic!)}
                              className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-[#EFF6FF] text-[#2563EB] hover:bg-[#DBEAFE] text-[11px] font-semibold transition cursor-pointer"
                            >
                              <Sparkles className="w-3 h-3" />
                              填入补查
                            </button>
                          )}
                        </div>
                      );
                    })
                  )}
                </div>
              </div>
            ) : (
              <div className="rounded-xl border border-dashed border-[#E4E7EC] bg-[#F8FAFC] p-5 text-center text-xs text-[#64748B] leading-relaxed">
                点击上方按钮，自动扫描整个知识库的断链、观点冲突、过期内容与知识盲区。
              </div>
            )}
          </div>
        )}

        {/* Git 提交历史 */}
        {mode === 'git' && (
          <div className="space-y-3">
            {commits.length === 0 ? (
              <div className="text-xs text-[#94A3B8] text-center py-8">暂无 Git 提交记录</div>
            ) : (
              <div className="space-y-2.5 border-l-2 border-[#E4E7EC] ml-2 pl-4">
                {commits.map((c) => (
                  <div key={c.hash + c.message} className="relative rounded-xl border border-[#E4E7EC] bg-[#F8FAFC] p-3">
                    <span className="absolute -left-[22px] top-3.5 w-2.5 h-2.5 rounded-full bg-[#2563EB] border-2 border-white" />
                    <div className="flex items-center justify-between text-[11px] font-mono-num text-[#64748B]">
                      <span className="text-[#2563EB] font-semibold bg-[#EFF6FF] px-1.5 py-0.5 rounded">
                        {c.hash}
                      </span>
                      <span>{c.date}</span>
                    </div>
                    <div className="text-xs text-[#111827] mt-1.5 leading-relaxed">{c.message}</div>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}
      </div>
    </aside>
  );
}
