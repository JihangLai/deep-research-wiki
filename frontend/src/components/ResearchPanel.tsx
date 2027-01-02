import { useEffect, useRef, useState } from 'react';
import {
  Activity,
  AlertCircle,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Copy,
  Download,
  FileText,
  GitCompare,
  GitMerge,
  Loader2,
  Paperclip,
  Play,
  ShieldCheck,
  SlidersHorizontal,
  Sparkles,
  Square,
  X,
} from 'lucide-react';
import {
  api,
  type ResearchEventItem,
  type ResearchRunDetail,
  type UploadedAttachment,
  type WikiContextLookup,
} from '../api/client';
import { MarkdownRenderer } from './MarkdownRenderer';

interface ResearchPanelProps {
  topic: string;
  resetSeed: number;
  onTopicChange: (val: string) => void;
  activeRun: ResearchRunDetail | null;
  liveEvents: ResearchEventItem[];
  streaming: boolean;
  streamError: string | null;
  liveMatchedTitles: string[];
  compilingPreview: boolean;
  onStartResearch: (params: {
    topic: string;
    mode: 'fast' | 'deep';
    include_arxiv: boolean;
    extra_requirements: string;
    use_wiki_context: boolean;
    attachments: UploadedAttachment[];
  }) => void;
  onAbortResearch: () => void;
  onOpenWiki: (slug: string) => void;
  onPreviewCompile: (runId: string) => void;
  onOpenAuditDrawer: () => void;
  onMatchedSlugsChange: (slugs: string[]) => void;
  suggestedTopics?: Array<{ label: string; topic: string; fromLint?: boolean }>;
}

const DEFAULT_SUGGESTIONS: Array<{ label: string; topic: string; fromLint?: boolean }> = [
  { label: '混合检索与 Reranker 选型', topic: '对比 BM25 + 向量混合检索与主流 Reranker 模型在生产 RAG 中的选型' },
  { label: 'Embedding 模型多语言基准', topic: '对比主流中英文开源 Embedding 模型在长文档切块检索中的精度与成本' },
];

const ACCEPTED_FILE_TYPES =
  '.pdf,.docx,.md,.markdown,.txt,.csv,.tsv,.json,.yaml,.yml,.py,.ts,.tsx,.js,.jsx,.java,.go,.rs,.sql,.html,.xml';

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export function ResearchPanel({
  topic,
  resetSeed,
  onTopicChange,
  activeRun,
  liveEvents,
  streaming,
  streamError,
  liveMatchedTitles,
  compilingPreview,
  onStartResearch,
  onAbortResearch,
  onOpenWiki,
  onPreviewCompile,
  onOpenAuditDrawer,
  onMatchedSlugsChange,
  suggestedTopics = [],
}: ResearchPanelProps) {
  const [mode, setMode] = useState<'fast' | 'deep'>('fast');
  const [includeArxiv, setIncludeArxiv] = useState(false);
  const [useWikiContext, setUseWikiContext] = useState(true);
  const [extraReq, setExtraReq] = useState('');
  const [showExtraReq, setShowExtraReq] = useState(false);
  const [previewLookup, setPreviewLookup] = useState<WikiContextLookup | null>(null);
  const [viewMode, setViewMode] = useState<'report' | 'plan' | 'context' | 'raw'>('report');
  const [copied, setCopied] = useState(false);
  const [traceExpanded, setTraceExpanded] = useState(false);
  const [attachments, setAttachments] = useState<UploadedAttachment[]>([]);
  const [uploading, setUploading] = useState(false);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [dragActive, setDragActive] = useState(false);
  const [expandedAttId, setExpandedAttId] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (resetSeed === 0) return;
    setAttachments([]);
    setExtraReq('');
    setShowExtraReq(false);
    setUploadError(null);
    setExpandedAttId(null);
    if (fileInputRef.current) fileInputRef.current.value = '';
  }, [resetSeed]);

  useEffect(() => {
    const t = topic.trim();
    if (!useWikiContext || t.length < 2) {
      setPreviewLookup(null);
      onMatchedSlugsChange([]);
      return;
    }
    const timer = setTimeout(() => {
      api
        .lookupWikiContext(t)
        .then((res) => {
          setPreviewLookup(res);
          onMatchedSlugsChange(res.matched_slugs || []);
        })
        .catch(() => {
          setPreviewLookup(null);
          onMatchedSlugsChange([]);
        });
    }, 350);
    return () => clearTimeout(timer);
  }, [topic, useWikiContext, onMatchedSlugsChange]);

  const eventsToShow = streaming ? liveEvents : activeRun?.events || [];

  const handleFilesSelected = async (fileList: FileList | File[]) => {
    const incoming = Array.from(fileList);
    if (incoming.length === 0) return;
    const remain = 5 - attachments.length;
    if (remain <= 0) {
      setUploadError('最多附加 5 个文件');
      return;
    }
    const batch = incoming.slice(0, remain);
    setUploading(true);
    setUploadError(null);
    try {
      const parsed = await api.uploadAttachments(batch);
      setAttachments((prev) => [...prev, ...parsed]);
    } catch (e) {
      setUploadError((e as Error).message);
    } finally {
      setUploading(false);
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  const handleRemoveAttachment = (id: string) => {
    setAttachments((prev) => prev.filter((a) => a.id !== id));
    if (expandedAttId === id) setExpandedAttId(null);
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (topic.trim().length < 2 || streaming) return;
    setTraceExpanded(true);
    onStartResearch({
      topic: topic.trim(),
      mode,
      include_arxiv: includeArxiv,
      extra_requirements: extraReq.trim(),
      use_wiki_context: useWikiContext,
      attachments,
    });
  };

  const handleCopyActiveView = async () => {
    if (!activeRun) return;
    const text =
      viewMode === 'plan'
        ? activeRun.research_plan || ''
        : viewMode === 'context'
        ? activeRun.wiki_context_preview || ''
        : activeRun.report_markdown || '';
    if (!text) return;
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      // 浏览器剪贴板受限时静默忽略
    }
  };

  const quickChips = (suggestedTopics.length > 0 ? suggestedTopics : DEFAULT_SUGGESTIONS).slice(0, 3);

  const retrievalBadge =
    previewLookup?.retrieval_mode === 'hybrid_rrf'
      ? 'RRF'
      : previewLookup?.retrieval_mode === 'milvus_only'
      ? 'Milvus'
      : 'MySQL';

  return (
    <div className="max-w-3xl mx-auto px-7 py-8 space-y-6 animate-fade-up">
      {/* 极简研究输入卡片（整卡支持拖拽上传文件） */}
      <form
        onSubmit={handleSubmit}
        onDragOver={(e) => {
          e.preventDefault();
          setDragActive(true);
        }}
        onDragLeave={() => setDragActive(false)}
        onDrop={(e) => {
          e.preventDefault();
          setDragActive(false);
          if (e.dataTransfer.files?.length) {
            handleFilesSelected(e.dataTransfer.files);
          }
        }}
        className={`rounded-2xl bg-white border p-6 editorial-shadow space-y-4 transition ${
          dragActive ? 'border-[#2563EB] bg-[#EFF6FF]/40 ring-4 ring-[#2563EB]/10' : 'border-[#E4E7EC]'
        }`}
      >
        <input
          ref={fileInputRef}
          type="file"
          multiple
          accept={ACCEPTED_FILE_TYPES}
          onChange={(e) => e.target.files && handleFilesSelected(e.target.files)}
          className="hidden"
        />

        {/* 清晰无衬线主标题输入 */}
        <input
          type="text"
          value={topic}
          onChange={(e) => onTopicChange(e.target.value)}
          aria-label="研究主题"
          placeholder="输入研究主题，或拖拽 PDF / Markdown 至此..."
          className="w-full bg-transparent border-0 border-b border-[#E4E7EC] pb-2.5 px-0 font-headline text-xl font-semibold text-[#111827] placeholder:text-[#94A3B8] placeholder:font-normal focus:outline-none focus:border-[#2563EB] transition"
        />

        {/* 仅在命中 Wiki 时轻巧浮现 */}
        {useWikiContext && previewLookup && previewLookup.matched_slugs.length > 0 && (
          <div className="flex items-center gap-2 flex-wrap text-xs">
            <span className="inline-flex items-center gap-1 text-[#2563EB] font-medium">
              <GitMerge className="w-3.5 h-3.5" />
              关联 Wiki ({retrievalBadge})
            </span>
            {previewLookup.matched_slugs.map((slug, i) => (
              <button
                key={slug}
                type="button"
                onClick={() => onOpenWiki(slug)}
                className="px-2.5 py-0.5 rounded-full bg-[#EFF6FF] border border-[#BFDBFE] text-[#1E40AF] text-[11px] font-medium hover:bg-[#DBEAFE] transition cursor-pointer"
              >
                {previewLookup.matched_titles[i] || slug}
              </button>
            ))}
          </div>
        )}

        {uploadError && (
          <div className="text-xs text-rose-700 bg-rose-50 border border-rose-200 rounded-lg px-3 py-1.5">
            {uploadError}
          </div>
        )}

        {attachments.length > 0 && (
          <div className="space-y-1.5">
            {attachments.map((att) => {
              const expanded = expandedAttId === att.id;
              return (
                <div
                  key={att.id}
                  className="bg-[#F8FAFC] border border-[#E4E7EC] rounded-xl px-3 py-1.5 text-xs"
                >
                  <div className="flex items-center justify-between gap-2">
                    <button
                      type="button"
                      onClick={() => setExpandedAttId(expanded ? null : att.id)}
                      className="flex items-center gap-2 min-w-0 text-left cursor-pointer hover:text-[#2563EB]"
                    >
                      <FileText className="w-3.5 h-3.5 text-[#2563EB] shrink-0" />
                      <span className="font-medium text-[#111827] truncate">{att.filename}</span>
                      <span className="font-mono-num text-[11px] text-[#64748B] shrink-0">
                        {formatBytes(att.size_bytes)}
                      </span>
                      {att.milvus_indexed && (
                        <span className="font-mono-num text-[10px] px-1.5 py-0.5 rounded-full bg-[#EFF6FF] border border-[#BFDBFE] text-[#1D4ED8] shrink-0">
                          {att.chunk_count} 块
                        </span>
                      )}
                    </button>
                    <button
                      type="button"
                      onClick={() => handleRemoveAttachment(att.id)}
                      title="移除"
                      className="p-0.5 rounded text-[#94A3B8] hover:text-rose-600 cursor-pointer"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  </div>
                  {expanded && (
                    <div className="mt-1.5 pt-1.5 border-t border-[#E4E7EC] text-[11px] text-[#4B5563] whitespace-pre-wrap max-h-24 overflow-y-auto font-mono-num">
                      {att.excerpt.slice(0, 500)}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}

        {showExtraReq && (
          <input
            value={extraReq}
            onChange={(e) => setExtraReq(e.target.value)}
            placeholder="补充要求（如侧重基准数据、工程踩坑）"
            className="w-full px-3 py-1.5 text-xs text-[#111827] placeholder:text-[#94A3B8] border border-[#E4E7EC] rounded-lg bg-[#F8FAFC] focus:bg-white focus:outline-none focus:border-[#2563EB]"
          />
        )}

        {/* 极简工具栏 */}
        <div className="flex items-center justify-between pt-1.5 flex-wrap gap-3">
          <div className="flex items-center gap-3 flex-wrap text-xs">
            <button
              type="button"
              disabled={uploading || attachments.length >= 5}
              onClick={() => fileInputRef.current?.click()}
              title="附加本地参考文件（PDF / DOCX / MD / 代码）"
              className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border border-[#E4E7EC] bg-[#F8FAFC] text-[#374151] hover:bg-[#F1F5F9] disabled:opacity-50 transition cursor-pointer"
            >
              {uploading ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin text-[#2563EB]" />
              ) : (
                <Paperclip className="w-3.5 h-3.5 text-[#2563EB]" />
              )}
              <span>{uploading ? '解析中' : '附件'}</span>
            </button>

            <div className="inline-flex rounded-lg bg-[#F1F5F9] p-0.5 border border-[#E4E7EC]">
              <button
                type="button"
                onClick={() => setMode('fast')}
                className={`px-2.5 py-0.5 rounded-md transition cursor-pointer ${
                  mode === 'fast' ? 'bg-white text-[#111827] font-semibold shadow-2xs' : 'text-[#64748B]'
                }`}
              >
                快速
              </button>
              <button
                type="button"
                onClick={() => setMode('deep')}
                className={`px-2.5 py-0.5 rounded-md transition cursor-pointer ${
                  mode === 'deep' ? 'bg-white text-[#111827] font-semibold shadow-2xs' : 'text-[#64748B]'
                }`}
              >
                深度
              </button>
            </div>

            <label className="inline-flex items-center gap-1 text-[#4B5563] cursor-pointer select-none">
              <input
                type="checkbox"
                checked={includeArxiv}
                onChange={(e) => setIncludeArxiv(e.target.checked)}
                className="accent-[#2563EB] w-3.5 h-3.5"
              />
              ArXiv
            </label>

            <label className="inline-flex items-center gap-1 text-[#4B5563] cursor-pointer select-none">
              <input
                type="checkbox"
                checked={useWikiContext}
                onChange={(e) => setUseWikiContext(e.target.checked)}
                className="accent-[#2563EB] w-3.5 h-3.5"
              />
              Wiki 上下文
            </label>

            <button
              type="button"
              onClick={() => setShowExtraReq((v) => !v)}
              title="补充要求"
              className={`p-1.5 rounded-lg transition cursor-pointer ${
                showExtraReq || extraReq
                  ? 'bg-[#EFF6FF] text-[#2563EB]'
                  : 'text-[#64748B] hover:bg-[#F1F5F9] hover:text-[#111827]'
              }`}
            >
              <SlidersHorizontal className="w-3.5 h-3.5" />
            </button>
          </div>

          {streaming ? (
            <button
              type="button"
              onClick={onAbortResearch}
              className="inline-flex items-center gap-1.5 px-4 py-1.5 rounded-lg bg-rose-600 text-white text-xs font-semibold hover:bg-rose-700 transition cursor-pointer"
            >
              <Square className="w-3 h-3 fill-current" />
              停止
            </button>
          ) : (
            <button
              type="submit"
              disabled={topic.trim().length < 2 || uploading}
              className="inline-flex items-center gap-1.5 px-4 py-1.5 rounded-lg bg-[#2563EB] text-white text-xs font-semibold hover:bg-[#1D4ED8] disabled:bg-[#E2E8F0] disabled:text-[#94A3B8] transition cursor-pointer shadow-2xs"
            >
              <Play className="w-3 h-3 fill-current" />
              开始研究
            </button>
          )}
        </div>
      </form>

      {/* 仅空态时展示极轻快捷研究建议（优先来自 Lint 体检盲区） */}
      {!activeRun && !streaming && topic.trim().length === 0 && quickChips.length > 0 && (
        <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
          {quickChips.map((item) => (
            <button
              key={item.topic}
              type="button"
              onClick={() => onTopicChange(item.topic)}
              title={item.topic}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-white border border-[#E4E7EC] text-xs text-[#4B5563] hover:border-[#BFDBFE] hover:bg-[#EFF6FF] hover:text-[#1D4ED8] transition cursor-pointer shadow-2xs"
            >
              <Sparkles className={`w-3 h-3 ${item.fromLint ? 'text-amber-500' : 'text-[#2563EB]'}`} />
              <span className="max-w-[220px] truncate">{item.label}</span>
            </button>
          ))}
        </div>
      )}

      {/* 错误提示 */}
      {(streamError || activeRun?.error_message) && (
        <div className="p-3.5 rounded-xl bg-rose-50 border border-rose-200 text-xs text-rose-800 flex items-start gap-2">
          <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-rose-600" />
          <div className="whitespace-pre-wrap">{streamError || activeRun?.error_message}</div>
        </div>
      )}

      {/* 默认折叠的执行轨迹 */}
      {(streaming || eventsToShow.length > 0) && (
        <div className="rounded-xl bg-white border border-[#E4E7EC] overflow-hidden">
          <button
            type="button"
            onClick={() => setTraceExpanded((v) => !v)}
            className="w-full px-4 py-2.5 bg-[#F8FAFC] flex items-center justify-between gap-2 text-xs cursor-pointer hover:bg-[#F1F5F9] transition"
          >
            <div className="flex items-center gap-2 font-medium text-[#111827]">
              {streaming ? (
                <Loader2 className="w-3.5 h-3.5 text-[#2563EB] animate-spin" />
              ) : (
                <Activity className="w-3.5 h-3.5 text-emerald-600" />
              )}
              <span>{streaming ? '执行中' : '执行轨迹'}</span>
              <span className="font-mono-num text-[11px] text-[#64748B]">
                · {eventsToShow.length} 步
              </span>
              {streaming && liveMatchedTitles.length > 0 && (
                <span className="text-[11px] text-[#2563EB] truncate max-w-xs">
                  · 注入 {liveMatchedTitles.join('、')}
                </span>
              )}
            </div>
            {traceExpanded ? (
              <ChevronUp className="w-4 h-4 text-[#64748B]" />
            ) : (
              <ChevronDown className="w-4 h-4 text-[#64748B]" />
            )}
          </button>

          {traceExpanded && (
            <div className="p-3.5 max-h-40 overflow-y-auto space-y-1">
              {eventsToShow.map((ev, idx) => {
                const isFinished =
                  ev.event_type.includes('finished') || ev.event_type.includes('completed');
                return (
                  <div
                    key={`${ev.id}-${idx}`}
                    className="flex items-center justify-between px-2.5 py-1 rounded-lg bg-[#F8FAFC] text-xs"
                  >
                    <div className="flex items-center gap-2 min-w-0">
                      {isFinished ? (
                        <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                      ) : (
                        <Loader2 className="w-3.5 h-3.5 text-[#2563EB] shrink-0" />
                      )}
                      <span className="text-[#111827] truncate">{ev.node_title || ev.node_id}</span>
                    </div>
                    <span className="font-mono-num text-[11px] text-[#64748B] shrink-0">
                      {ev.elapsed_ms > 0 ? `${(ev.elapsed_ms / 1000).toFixed(2)}s` : ''}
                    </span>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* 研报卡片 */}
      {activeRun && activeRun.report_markdown && (
        <article className="rounded-2xl bg-white border border-[#E4E7EC] editorial-shadow overflow-hidden">
          <div className="px-6 py-3 border-b border-[#E4E7EC] bg-[#F8FAFC] flex items-center justify-between gap-3 flex-wrap">
            <div className="flex items-center gap-5" role="tablist">
              {(
                [
                  ['report', '正文'],
                  ['plan', '规划'],
                  ['context', '上下文'],
                  ['raw', '原文'],
                ] as const
              ).map(([key, label]) => (
                <button
                  key={key}
                  type="button"
                  onClick={() => setViewMode(key)}
                  className={`pb-0.5 border-b-2 text-xs font-semibold transition cursor-pointer ${
                    viewMode === key
                      ? 'border-[#2563EB] text-[#2563EB]'
                      : 'border-transparent text-[#64748B] hover:text-[#111827]'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>

            <div className="flex items-center gap-2">
              {activeRun.audit_rate !== null && (
                <button
                  type="button"
                  onClick={onOpenAuditDrawer}
                  title="查看引用核验明细"
                  className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-full font-mono-num text-[11px] font-medium transition cursor-pointer border ${
                    activeRun.audit_rate >= 80
                      ? 'bg-emerald-50 border-emerald-200 text-emerald-700 hover:bg-emerald-100'
                      : 'bg-amber-50 border-amber-200 text-amber-700 hover:bg-amber-100'
                  }`}
                >
                  <ShieldCheck className="w-3.5 h-3.5" />
                  {activeRun.audit_rate}% ({activeRun.audit_verified_count}/{activeRun.audit_cited_count})
                </button>
              )}

              <button
                type="button"
                onClick={() => onPreviewCompile(activeRun.id)}
                disabled={compilingPreview}
                className="inline-flex items-center gap-1.5 px-3 py-1 rounded-lg bg-[#2563EB] text-white text-xs font-semibold hover:bg-[#1D4ED8] disabled:opacity-50 transition cursor-pointer"
              >
                {compilingPreview ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <GitCompare className="w-3.5 h-3.5" />
                )}
                编译入库
              </button>

              <button
                type="button"
                onClick={handleCopyActiveView}
                title={copied ? '已复制' : '复制当前内容'}
                className={`p-1.5 rounded-lg border transition cursor-pointer ${
                  copied
                    ? 'border-emerald-200 bg-emerald-50 text-emerald-600'
                    : 'border-[#E4E7EC] bg-white text-[#64748B] hover:text-[#111827] hover:bg-[#F8FAFC]'
                }`}
              >
                {copied ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
              </button>

              <a
                href={`/api/research/runs/${encodeURIComponent(activeRun.id)}/export`}
                title="导出 Markdown"
                className="p-1.5 rounded-lg border border-[#E4E7EC] bg-white text-[#64748B] hover:text-[#111827] hover:bg-[#F8FAFC] transition"
              >
                <Download className="w-3.5 h-3.5" />
              </a>
            </div>
          </div>

          <div className="p-8">
            {viewMode === 'report' && (
              <div className="space-y-5">
                <div className="flex items-center gap-2 text-[11px] font-mono-num text-[#64748B]">
                  <span>{activeRun.mode === 'deep' ? '深度' : '快速'}</span>
                  <span>·</span>
                  <span>{(activeRun.latency_ms / 1000).toFixed(1)}s</span>
                  <span>·</span>
                  <span>{activeRun.total_tokens} tokens</span>
                </div>
                <MarkdownRenderer content={activeRun.report_markdown} />
              </div>
            )}

            {viewMode === 'plan' && (
              <MarkdownRenderer content={activeRun.research_plan || '无规划记录。'} />
            )}

            {viewMode === 'context' &&
              (activeRun.wiki_context_preview ? (
                <pre className="p-4 rounded-xl bg-[#F8FAFC] border border-[#E4E7EC] font-mono-num text-xs text-[#1E293B] overflow-x-auto whitespace-pre-wrap leading-relaxed">
                  {activeRun.wiki_context_preview}
                </pre>
              ) : (
                <div className="text-xs text-[#94A3B8] py-8 text-center">未注入外部上下文</div>
              ))}

            {viewMode === 'raw' && (
              <pre className="p-4 rounded-xl bg-[#F8FAFC] border border-[#E4E7EC] font-mono-num text-xs text-[#1E293B] overflow-x-auto whitespace-pre-wrap leading-relaxed">
                {activeRun.report_markdown}
              </pre>
            )}
          </div>
        </article>
      )}
    </div>
  );
}
