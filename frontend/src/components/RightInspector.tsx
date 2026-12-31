import {
  AlertTriangle,
  CheckCircle2,
  GitCommit,
  GitCompare,
  Loader2,
  ShieldCheck,
  Sparkles,
  Stethoscope,
} from 'lucide-react';
import type { CompilePreview, LintReport, ResearchRunDetail } from '../api/client';

interface RightInspectorProps {
  rightTab: 'audit' | 'lint' | 'git';
  onRightTabChange: (t: 'audit' | 'lint' | 'git') => void;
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
  broken_link: { text: '断链', cls: 'bg-rose-100 text-rose-800' },
  conflict: { text: '观点冲突', cls: 'bg-amber-100 text-amber-900' },
  stale: { text: '过期风险', cls: 'bg-orange-100 text-orange-800' },
  gap: { text: '知识盲区', cls: 'bg-blue-100 text-blue-800' },
};

export function RightInspector({
  rightTab,
  onRightTabChange,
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
}: RightInspectorProps) {
  return (
    <aside className="w-[360px] shrink-0 border-l border-stone-200 bg-white flex flex-col h-full overflow-hidden">
      {/* 顶部三栏切换 */}
      <div className="grid grid-cols-3 border-b border-stone-200 bg-stone-50/70 text-xs font-medium">
        <button
          onClick={() => onRightTabChange('audit')}
          className={`py-2.5 flex items-center justify-center gap-1 border-b-2 cursor-pointer ${
            rightTab === 'audit'
              ? 'border-[#1E40AF] text-[#1E40AF] bg-white'
              : 'border-transparent text-stone-500 hover:text-stone-800'
          }`}
        >
          <ShieldCheck className="w-3.5 h-3.5" />
          审计/Diff
        </button>
        <button
          onClick={() => onRightTabChange('lint')}
          className={`py-2.5 flex items-center justify-center gap-1 border-b-2 cursor-pointer ${
            rightTab === 'lint'
              ? 'border-[#1E40AF] text-[#1E40AF] bg-white'
              : 'border-transparent text-stone-500 hover:text-stone-800'
          }`}
        >
          <Stethoscope className="w-3.5 h-3.5" />
          Lint 体检
        </button>
        <button
          onClick={() => onRightTabChange('git')}
          className={`py-2.5 flex items-center justify-center gap-1 border-b-2 cursor-pointer ${
            rightTab === 'git'
              ? 'border-[#1E40AF] text-[#1E40AF] bg-white'
              : 'border-transparent text-stone-500 hover:text-stone-800'
          }`}
        >
          <GitCommit className="w-3.5 h-3.5" />
          Git 日志
        </button>
      </div>

      <div className="flex-1 overflow-y-auto p-4 space-y-4">
        {/* Tab 1: 引用可信度审计 + Compile Diff 审阅 */}
        {rightTab === 'audit' && (
          <>
            {activeRun ? (
              <div className="border border-stone-200 rounded-xl p-4 space-y-3 bg-[#FAF9F5]">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold text-stone-800 flex items-center gap-1.5">
                    <ShieldCheck className="w-4 h-4 text-emerald-700" />
                    确定性引用可信度审计
                  </span>
                  {activeRun.audit_rate !== null && (
                    <span
                      className={`text-xs font-bold px-2 py-0.5 rounded-full ${
                        activeRun.audit_rate >= 80
                          ? 'bg-emerald-100 text-emerald-800'
                          : 'bg-amber-100 text-amber-800'
                      }`}
                    >
                      {activeRun.audit_rate}%
                    </span>
                  )}
                </div>

                {activeRun.audit_rate !== null && (
                  <div className="w-full h-2 bg-stone-200 rounded-full overflow-hidden">
                    <div
                      className={`h-full transition-all ${
                        activeRun.audit_rate >= 80 ? 'bg-emerald-600' : 'bg-amber-500'
                      }`}
                      style={{ width: `${Math.min(100, Math.max(0, activeRun.audit_rate))}%` }}
                    />
                  </div>
                )}

                <div className="grid grid-cols-2 gap-2 text-xs">
                  <div className="p-2 rounded-lg bg-white border border-stone-200">
                    <div className="text-[11px] text-stone-500">真实检索信源池</div>
                    <div className="text-sm font-bold text-stone-900 mt-0.5">{activeRun.audit_source_count} 条</div>
                  </div>
                  <div className="p-2 rounded-lg bg-white border border-stone-200">
                    <div className="text-[11px] text-stone-500">白名单核验通过</div>
                    <div className="text-sm font-bold text-emerald-700 mt-0.5">
                      {activeRun.audit_verified_count} / {activeRun.audit_cited_count}
                    </div>
                  </div>
                  <div className="p-2 rounded-lg bg-white border border-stone-200">
                    <div className="text-[11px] text-stone-500">未证实链接警示</div>
                    <div
                      className={`text-sm font-bold mt-0.5 ${
                        activeRun.audit_unverified_count > 0 ? 'text-rose-600' : 'text-stone-700'
                      }`}
                    >
                      {activeRun.audit_unverified_count} 条
                    </div>
                  </div>
                  <div className="p-2 rounded-lg bg-white border border-stone-200">
                    <div className="text-[11px] text-stone-500">耗时 / Tokens</div>
                    <div className="text-xs font-semibold text-stone-800 mt-1 font-mono">
                      {(activeRun.latency_ms / 1000).toFixed(1)}s · {activeRun.total_tokens}
                    </div>
                  </div>
                </div>

                {activeRun.report_file_path && (
                  <div className="text-[11px] text-stone-500 font-mono truncate">
                    /raw 归档：{activeRun.report_file_path}
                  </div>
                )}

                {activeRun.report_markdown && (
                  <button
                    onClick={() => onPreviewCompile(activeRun.id)}
                    disabled={compilingPreview}
                    className="w-full py-2 px-3 rounded-lg bg-emerald-700 text-white text-xs font-medium hover:bg-emerald-800 disabled:opacity-50 flex items-center justify-center gap-1.5 cursor-pointer"
                  >
                    {compilingPreview ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <GitCompare className="w-3.5 h-3.5" />
                    )}
                    编译到 LLM Wiki（先预演 Diff）
                  </button>
                )}
              </div>
            ) : (
              <div className="text-xs text-stone-400 text-center py-8 border border-dashed border-stone-200 rounded-xl">
                选中或完成一次研究后，这里将展示离线 URL 审计卡片与 Wiki 编译 Diff 审阅面板。
              </div>
            )}

            {/* Wiki Compile Diff 预演区 */}
            {compilePreview && (
              <div className="border border-blue-200 rounded-xl p-4 bg-blue-50/40 space-y-3">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold text-blue-950 flex items-center gap-1.5">
                    <GitCompare className="w-4 h-4 text-blue-700" />
                    Wiki 编译 Diff 预演
                  </span>
                  <span className="text-[10px] px-1.5 py-0.5 rounded bg-blue-100 text-blue-800">
                    {compilePreview.engine_mode === 'llm' ? 'LLM 语义编译' : '确定性规则兜底'}
                  </span>
                </div>
                <p className="text-xs text-stone-600">{compilePreview.log_entry}</p>
                {compilePreview.fallback_reason && (
                  <div className="p-2 rounded-lg bg-amber-50 border border-amber-200 text-[11px] text-amber-900">
                    <strong>降级说明：</strong>
                    {compilePreview.fallback_reason}
                  </div>
                )}

                <div className="space-y-3">
                  {compilePreview.pages.map((p) => (
                    <div key={p.slug} className="bg-white border border-stone-200 rounded-lg overflow-hidden">
                      <div className="px-3 py-1.5 bg-stone-100 border-b border-stone-200 flex items-center justify-between text-[11px]">
                        <span className="font-mono font-medium text-stone-800 truncate">wiki/{p.slug}.md</span>
                        <span
                          className={`px-1.5 py-0.5 rounded font-medium ${
                            p.action === 'create'
                              ? 'bg-emerald-100 text-emerald-800'
                              : 'bg-amber-100 text-amber-800'
                          }`}
                        >
                          {p.action === 'create' ? '新建' : '增量更新'}
                        </span>
                      </div>
                      <pre className="p-2.5 text-[10px] font-mono leading-relaxed max-h-56 overflow-auto bg-[#1C1917] text-stone-200">
                        {p.diff.split('\n').map((line, i) => {
                          let cls = 'text-stone-300';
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
                  ))}
                </div>

                <div className="flex gap-2 pt-1">
                  <button
                    onClick={onClearCompilePreview}
                    className="flex-1 py-1.5 rounded-lg border border-stone-300 bg-white text-xs text-stone-600 hover:bg-stone-50 cursor-pointer"
                  >
                    取消
                  </button>
                  <button
                    onClick={onApplyCompile}
                    disabled={applyingCompile}
                    className="flex-[2] py-1.5 rounded-lg bg-[#1E40AF] text-white text-xs font-medium hover:bg-[#1E3A8A] disabled:opacity-50 flex items-center justify-center gap-1.5 cursor-pointer"
                  >
                    {applyingCompile ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <CheckCircle2 className="w-3.5 h-3.5" />
                    )}
                    确认写入并提交 Git
                  </button>
                </div>
              </div>
            )}
          </>
        )}

        {/* Tab 2: Wiki Lint 巡检 */}
        {rightTab === 'lint' && (
          <div className="space-y-4">
            <button
              onClick={onRunLint}
              disabled={runningLint}
              className="w-full py-2 px-3 rounded-lg bg-stone-900 text-white text-xs font-medium hover:bg-stone-800 disabled:opacity-50 flex items-center justify-center gap-1.5 cursor-pointer"
            >
              {runningLint ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Stethoscope className="w-3.5 h-3.5" />}
              {runningLint ? '正在执行规则 + LLM 巡检...' : '一键触发 Wiki Lint 体检'}
            </button>

            {lintReport ? (
              <div className="space-y-3">
                <div className="p-3.5 rounded-xl bg-[#FAF9F5] border border-stone-200 space-y-2">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-semibold text-stone-800">最近体检结论</span>
                    <span className="text-[10px] px-1.5 py-0.5 rounded bg-stone-200 text-stone-700">
                      {lintReport.run_mode === 'hybrid' ? '规则 + LLM 混合' : '规则确定性检测'}
                    </span>
                  </div>
                  <p className="text-xs text-stone-600 leading-relaxed">{lintReport.summary}</p>
                  {lintReport.fallback_reason && (
                    <div className="p-2 rounded-lg bg-amber-50 border border-amber-200 text-[11px] text-amber-900">
                      <strong>降级说明：</strong>
                      {lintReport.fallback_reason}
                    </div>
                  )}
                  <div className="grid grid-cols-4 gap-1.5 text-center pt-1">
                    <div className="p-1.5 rounded bg-white border border-stone-200">
                      <div className="text-[10px] text-stone-500">断链</div>
                      <div className="text-sm font-bold text-rose-600">{lintReport.broken_link_count}</div>
                    </div>
                    <div className="p-1.5 rounded bg-white border border-stone-200">
                      <div className="text-[10px] text-stone-500">冲突</div>
                      <div className="text-sm font-bold text-amber-700">{lintReport.conflict_count}</div>
                    </div>
                    <div className="p-1.5 rounded bg-white border border-stone-200">
                      <div className="text-[10px] text-stone-500">过期</div>
                      <div className="text-sm font-bold text-orange-600">{lintReport.stale_count}</div>
                    </div>
                    <div className="p-1.5 rounded bg-white border border-stone-200">
                      <div className="text-[10px] text-stone-500">盲区</div>
                      <div className="text-sm font-bold text-blue-700">{lintReport.gap_count}</div>
                    </div>
                  </div>
                </div>

                <div className="space-y-2.5">
                  {lintReport.findings.length === 0 ? (
                    <div className="text-xs text-emerald-700 bg-emerald-50 border border-emerald-200 rounded-lg p-3 text-center">
                      太棒了！当前知识库未发现明显断链、冲突或盲区。
                    </div>
                  ) : (
                    lintReport.findings.map((f, idx) => {
                      const badge = KIND_LABELS[f.kind] || KIND_LABELS.gap;
                      return (
                        <div key={idx} className="p-3 rounded-lg border border-stone-200 bg-white space-y-1.5">
                          <div className="flex items-center justify-between gap-2">
                            <span className={`text-[10px] px-1.5 py-0.5 rounded font-medium ${badge.cls}`}>
                              {badge.text}
                            </span>
                            <span className="text-[10px] text-stone-400 uppercase">{f.severity}</span>
                          </div>
                          <div className="text-xs font-semibold text-stone-900 flex items-start gap-1">
                            <AlertTriangle className="w-3.5 h-3.5 text-amber-600 shrink-0 mt-0.5" />
                            {f.title}
                          </div>
                          <p className="text-[11px] text-stone-600 leading-relaxed">{f.detail}</p>
                          {f.suggested_topic && (
                            <button
                              onClick={() => onResearchTopic(f.suggested_topic!)}
                              className="mt-1 inline-flex items-center gap-1 px-2.5 py-1 rounded bg-blue-50 text-blue-800 hover:bg-blue-100 text-[11px] font-medium cursor-pointer"
                            >
                              <Sparkles className="w-3 h-3" />
                              一键填入研究台补查
                            </button>
                          )}
                        </div>
                      );
                    })
                  )}
                </div>
              </div>
            ) : (
              <div className="text-xs text-stone-400 text-center py-8 border border-dashed border-stone-200 rounded-xl">
                尚未执行过 Lint 巡检，点击上方按钮开始体检。
              </div>
            )}
          </div>
        )}

        {/* Tab 3: Git 提交历史 */}
        {rightTab === 'git' && (
          <div className="space-y-2">
            <div className="text-xs font-semibold text-stone-700 mb-2">本地 Vault Git 版本历史</div>
            {commits.length === 0 ? (
              <div className="text-xs text-stone-400 text-center py-8">暂无 Git 提交记录</div>
            ) : (
              commits.map((c) => (
                <div key={c.hash + c.message} className="p-2.5 rounded-lg border border-stone-200 bg-[#FAF9F5]">
                  <div className="flex items-center justify-between text-[11px] font-mono text-stone-500">
                    <span className="text-blue-800 font-semibold">{c.hash}</span>
                    <span>{c.date}</span>
                  </div>
                  <div className="text-xs text-stone-800 mt-1">{c.message}</div>
                </div>
              ))
            )}
          </div>
        )}
      </div>
    </aside>
  );
}
