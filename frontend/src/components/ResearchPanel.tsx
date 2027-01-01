import { useEffect, useRef, useState } from 'react';
import {
  Activity,
  AlertCircle,
  BookMarked,
  CheckCircle2,
  Download,
  FileCode2,
  FileText,
  Layers,
  Loader2,
  Paperclip,
  Play,
  Square,
  Upload,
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
}

const ACCEPTED_FILE_TYPES = '.pdf,.docx,.md,.markdown,.txt,.csv,.tsv,.json,.yaml,.yml,.py,.ts,.tsx,.js,.jsx,.java,.go,.rs,.sql,.html,.xml';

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
  onStartResearch,
  onAbortResearch,
  onOpenWiki,
}: ResearchPanelProps) {
  const [mode, setMode] = useState<'fast' | 'deep'>('fast');
  const [includeArxiv, setIncludeArxiv] = useState(false);
  const [useWikiContext, setUseWikiContext] = useState(true);
  const [extraReq, setExtraReq] = useState('');
  const [previewLookup, setPreviewLookup] = useState<WikiContextLookup | null>(null);
  const [viewMode, setViewMode] = useState<'report' | 'plan' | 'raw'>('report');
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
    setUploadError(null);
    setExpandedAttId(null);
    if (fileInputRef.current) fileInputRef.current.value = '';
  }, [resetSeed]);

  useEffect(() => {
    const t = topic.trim();
    if (!useWikiContext || t.length < 2) {
      setPreviewLookup(null);
      return;
    }
    const timer = setTimeout(() => {
      api
        .lookupWikiContext(t)
        .then((res) => setPreviewLookup(res))
        .catch(() => setPreviewLookup(null));
    }, 350);
    return () => clearTimeout(timer);
  }, [topic, useWikiContext]);

  const eventsToShow = streaming ? liveEvents : activeRun?.events || [];

  const handleFilesSelected = async (fileList: FileList | File[]) => {
    const incoming = Array.from(fileList);
    if (incoming.length === 0) return;
    const remain = 5 - attachments.length;
    if (remain <= 0) {
      setUploadError('单次研究最多附加 5 个本地文件，请先移除不需要的文件');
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
    onStartResearch({
      topic: topic.trim(),
      mode,
      include_arxiv: includeArxiv,
      extra_requirements: extraReq.trim(),
      use_wiki_context: useWikiContext,
      attachments,
    });
  };

  return (
    <div className="max-w-4xl mx-auto p-6 space-y-5">
      {/* 研究发起表单 */}
      <form onSubmit={handleSubmit} className="bg-white border border-stone-300 rounded-xl p-5 shadow-xs space-y-4">
        <div className="flex items-center justify-between">
          <div>
            <h2 className="text-base font-bold text-stone-900">深度研究台（Dify 41 节点工作流 + LLM Wiki 增量注入）</h2>
            <p className="text-xs text-stone-600 mt-0.5">
              自动读取本地 Wiki 已有知识，并支持导入本地 PDF/Word/Markdown/代码资料作为研究上下文注入规划与主笔节点。
            </p>
          </div>
        </div>

        <div>
          <textarea
            value={topic}
            onChange={(e) => onTopicChange(e.target.value)}
            rows={2}
            placeholder="输入研究主题，例如：对比 Qdrant 和 pgvector 在 2026 年的混合检索最新进展"
            className="w-full px-3.5 py-2.5 text-sm text-stone-900 placeholder:text-stone-500 border border-stone-300 rounded-lg bg-[#FAF9F5] focus:bg-white focus:outline-none focus:border-blue-600 resize-none"
          />
        </div>

        {/* 本地参考文件导入区（支持拖拽与多选） */}
        <div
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
          className={`rounded-lg border border-dashed px-3.5 py-2.5 transition ${
            dragActive
              ? 'border-blue-600 bg-blue-50/70'
              : 'border-stone-300 bg-stone-50/80 hover:border-stone-400'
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
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-xs text-stone-700">
              <Paperclip className="w-3.5 h-3.5 text-blue-700 shrink-0" />
              <span>
                <strong>导入本地参考文件</strong>（可选，最多 5 个，单文件 ≤ 10MB）：支持 PDF、DOCX、MD、TXT、CSV、JSON 及代码，自动归档至 <code>/raw/uploads</code>
              </span>
            </div>
            <button
              type="button"
              disabled={uploading || attachments.length >= 5}
              onClick={() => fileInputRef.current?.click()}
              className="inline-flex items-center gap-1.5 px-3 py-1 rounded-md bg-white border border-stone-300 text-xs font-medium text-stone-800 hover:bg-stone-100 disabled:opacity-50 cursor-pointer shrink-0"
            >
              {uploading ? <Loader2 className="w-3.5 h-3.5 animate-spin text-blue-700" /> : <Upload className="w-3.5 h-3.5 text-blue-700" />}
              {uploading ? '解析归档中...' : '选择本地文件 / 拖拽至此'}
            </button>
          </div>

          {uploadError && (
            <div className="mt-2 text-xs text-rose-700 bg-rose-50 border border-rose-200 rounded px-2.5 py-1.5">
              {uploadError}
            </div>
          )}

          {attachments.length > 0 && (
            <div className="mt-2.5 space-y-1.5">
              {attachments.map((att) => {
                const expanded = expandedAttId === att.id;
                return (
                  <div key={att.id} className="bg-white border border-stone-300 rounded-md px-2.5 py-1.5 text-xs">
                    <div className="flex items-center justify-between gap-2">
                      <button
                        type="button"
                        onClick={() => setExpandedAttId(expanded ? null : att.id)}
                        className="flex items-center gap-2 min-w-0 text-left cursor-pointer hover:text-blue-800"
                      >
                        <FileText className="w-3.5 h-3.5 text-blue-700 shrink-0" />
                        <span className="font-medium text-stone-900 truncate">{att.filename}</span>
                        <span className="text-[11px] text-stone-600 shrink-0">
                          {formatBytes(att.size_bytes)} · {att.char_count} 字
                        </span>
                        {att.milvus_indexed && (
                          <span className="text-[10px] px-1.5 py-0.5 rounded bg-emerald-50 border border-emerald-200 text-emerald-800 shrink-0">
                            {att.dedup_hit ? `Milvus 缓存 ${att.chunk_count} 块` : `Milvus ${att.chunk_count} 块`}
                          </span>
                        )}
                      </button>
                      <div className="flex items-center gap-1.5 shrink-0">
                        {!topic.trim() && (
                          <button
                            type="button"
                            onClick={() => onTopicChange(`基于《${att.filename.replace(/\.[^.]+$/, '')}》进行深度分析与最新技术进展对比`)}
                            className="px-2 py-0.5 rounded bg-blue-50 text-blue-800 border border-blue-200 text-[11px] hover:bg-blue-100 cursor-pointer"
                          >
                            按此文件生成主题
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => handleRemoveAttachment(att.id)}
                          title="移除此文件"
                          className="p-0.5 rounded text-stone-500 hover:text-rose-700 hover:bg-rose-50 cursor-pointer"
                        >
                          <X className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                    {expanded && (
                      <div className="mt-1.5 pt-1.5 border-t border-stone-200 text-[11px] text-stone-600 leading-relaxed whitespace-pre-wrap max-h-28 overflow-y-auto font-mono bg-stone-50 p-2 rounded">
                        {att.excerpt.slice(0, 600)}
                        {att.excerpt.length > 600 ? '\n...(已截断预览)' : ''}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* 研究前命中的 Wiki 上下文预览条 */}
        {useWikiContext && previewLookup && previewLookup.matched_slugs.length > 0 && (
          <div className="px-3 py-2 rounded-lg bg-blue-50/70 border border-blue-200 flex flex-wrap items-center gap-2 text-xs text-blue-900">
            <span className="inline-flex items-center gap-1 font-medium">
              <BookMarked className="w-3.5 h-3.5 text-blue-700" />
              研究前将自动注入 {previewLookup.matched_slugs.length} 篇已有 Wiki（
              {previewLookup.retrieval_mode === 'hybrid_rrf'
                ? 'MySQL + Milvus RRF 融合'
                : previewLookup.retrieval_mode === 'milvus_only'
                ? 'Milvus 语义召回'
                : 'MySQL 词法召回'}
              ）：
            </span>
            {previewLookup.matched_slugs.map((slug, i) => (
              <button
                key={slug}
                type="button"
                onClick={() => onOpenWiki(slug)}
                className="px-2 py-0.5 rounded bg-white border border-blue-200 text-blue-800 hover:bg-blue-100 cursor-pointer"
              >
                {previewLookup.matched_titles[i] || slug}
              </button>
            ))}
          </div>
        )}

        <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
          <div className="flex flex-wrap items-center gap-3 text-xs">
            <div className="inline-flex rounded-md border border-stone-300 p-0.5 bg-stone-100">
              <button
                type="button"
                onClick={() => setMode('fast')}
                className={`px-2.5 py-1 rounded cursor-pointer font-medium ${
                  mode === 'fast' ? 'bg-white text-stone-900 shadow-2xs' : 'text-stone-600'
                }`}
              >
                快速模式（1轮）
              </button>
              <button
                type="button"
                onClick={() => setMode('deep')}
                className={`px-2.5 py-1 rounded cursor-pointer font-medium ${
                  mode === 'deep' ? 'bg-white text-stone-900 shadow-2xs' : 'text-stone-600'
                }`}
              >
                深度模式（2轮缺口补查）
              </button>
            </div>

            <label className="inline-flex items-center gap-1.5 text-stone-700 cursor-pointer select-none">
              <input
                type="checkbox"
                checked={includeArxiv}
                onChange={(e) => setIncludeArxiv(e.target.checked)}
                className="accent-blue-700"
              />
              补查 ArXiv 学术论文
            </label>

            <label className="inline-flex items-center gap-1.5 text-stone-700 cursor-pointer select-none">
              <input
                type="checkbox"
                checked={useWikiContext}
                onChange={(e) => setUseWikiContext(e.target.checked)}
                className="accent-blue-700"
              />
              注入本地 Wiki 上下文
            </label>
          </div>

          <div className="flex items-center gap-2">
            {streaming ? (
              <button
                type="button"
                onClick={onAbortResearch}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-rose-600 text-white text-xs font-medium hover:bg-rose-700 cursor-pointer"
              >
                <Square className="w-3.5 h-3.5" />
                中止研究
              </button>
            ) : (
              <button
                type="submit"
                disabled={topic.trim().length < 2 || uploading}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#1E40AF] text-white text-xs font-medium hover:bg-[#1E3A8A] disabled:bg-stone-300 disabled:text-stone-600 cursor-pointer"
              >
                <Play className="w-3.5 h-3.5" />
                启动深度研究
              </button>
            )}
          </div>
        </div>

        <input
          value={extraReq}
          onChange={(e) => setExtraReq(e.target.value)}
          placeholder="可选补充要求：如重点关注吞吐量基准、生产踩坑或与旧 Wiki / 导入文件的差异"
          className="w-full px-3 py-1.5 text-xs text-stone-900 placeholder:text-stone-500 border border-stone-300 rounded-md focus:outline-none focus:border-blue-500"
        />
      </form>

      {/* 错误告警 */}
      {(streamError || activeRun?.error_message) && (
        <div className="p-4 rounded-xl bg-rose-50 border border-rose-200 text-xs text-rose-800 flex items-start gap-2.5">
          <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-rose-600" />
          <div>
            <div className="font-semibold mb-0.5">研究执行中断或服务未就绪</div>
            <div className="whitespace-pre-wrap">{streamError || activeRun?.error_message}</div>
          </div>
        </div>
      )}

      {/* 实时 SSE 节点执行时间轴 / 历史回放 */}
      {(streaming || eventsToShow.length > 0) && (
        <div className="bg-white border border-stone-200 rounded-xl p-4 shadow-xs">
          <div className="flex items-center justify-between mb-3">
            <div className="text-xs font-semibold text-stone-700 flex items-center gap-1.5">
              {streaming ? (
                <Loader2 className="w-3.5 h-3.5 text-blue-700 animate-spin" />
              ) : (
                <Activity className="w-3.5 h-3.5 text-emerald-700" />
              )}
              Dify 工作流节点执行轨迹（{eventsToShow.length} 条事件）
            </div>
            {streaming && liveMatchedTitles.length > 0 && (
              <span className="text-[11px] text-blue-700">
                已注入 Wiki：{liveMatchedTitles.join('、')}
              </span>
            )}
          </div>

          <div className="max-h-44 overflow-y-auto space-y-1.5 pr-1">
            {eventsToShow.map((ev, idx) => {
              const isFinished = ev.event_type.includes('finished') || ev.event_type.includes('completed');
              return (
                <div
                  key={`${ev.id}-${idx}`}
                  className="flex items-center justify-between px-2.5 py-1.5 rounded-md bg-stone-50 text-xs"
                >
                  <div className="flex items-center gap-2 min-w-0">
                    {isFinished ? (
                      <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                    ) : (
                      <Loader2 className="w-3.5 h-3.5 text-blue-600 shrink-0" />
                    )}
                    <span className="font-medium text-stone-800 truncate">{ev.node_title || ev.node_id}</span>
                    {ev.node_type && (
                      <span className="text-[10px] px-1.5 py-0.5 rounded bg-stone-200/70 text-stone-600">
                        {ev.node_type}
                      </span>
                    )}
                  </div>
                  <div className="text-[11px] text-stone-500 font-mono shrink-0">
                    {ev.elapsed_ms > 0 ? `${(ev.elapsed_ms / 1000).toFixed(2)}s` : ev.status || ''}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* 完整研报卡片 */}
      {activeRun && activeRun.report_markdown && (
        <div className="bg-white border border-stone-200 rounded-xl shadow-xs overflow-hidden">
          <div className="px-5 py-3 border-b border-stone-200 bg-stone-50/70 flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-1.5">
              <button
                onClick={() => setViewMode('report')}
                className={`inline-flex items-center gap-1 px-2.5 py-1 rounded text-xs font-medium cursor-pointer ${
                  viewMode === 'report' ? 'bg-stone-900 text-white' : 'text-stone-600 hover:bg-stone-200/60'
                }`}
              >
                <FileText className="w-3.5 h-3.5" />
                研报正文
              </button>
              <button
                onClick={() => setViewMode('plan')}
                className={`inline-flex items-center gap-1 px-2.5 py-1 rounded text-xs font-medium cursor-pointer ${
                  viewMode === 'plan' ? 'bg-stone-900 text-white' : 'text-stone-600 hover:bg-stone-200/60'
                }`}
              >
                <Layers className="w-3.5 h-3.5" />
                研究规划
              </button>
              <button
                onClick={() => setViewMode('raw')}
                className={`inline-flex items-center gap-1 px-2.5 py-1 rounded text-xs font-medium cursor-pointer ${
                  viewMode === 'raw' ? 'bg-stone-900 text-white' : 'text-stone-600 hover:bg-stone-200/60'
                }`}
              >
                <FileCode2 className="w-3.5 h-3.5" />
                Markdown 原文
              </button>
            </div>

            <div className="flex items-center gap-2">
              <a
                href={`/api/research/runs/${encodeURIComponent(activeRun.id)}/export`}
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md border border-stone-300 bg-white text-xs text-stone-700 hover:bg-stone-100"
              >
                <Download className="w-3.5 h-3.5" />
                导出 .md
              </a>
            </div>
          </div>

          <div className="p-6">
            {viewMode === 'report' && <MarkdownRenderer content={activeRun.report_markdown} />}
            {viewMode === 'plan' && (
              <MarkdownRenderer content={activeRun.research_plan || '本次运行未记录研究规划。'} />
            )}
            {viewMode === 'raw' && (
              <pre className="text-xs font-mono bg-stone-900 text-stone-100 p-4 rounded-lg overflow-x-auto whitespace-pre-wrap">
                {activeRun.report_markdown}
              </pre>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
