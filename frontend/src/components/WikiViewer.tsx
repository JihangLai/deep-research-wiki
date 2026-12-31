import { useEffect, useState } from 'react';
import { ArrowUpRight, Edit3, GitCommit, Link2, Save, Sparkles, Trash2, X } from 'lucide-react';
import type { WikiPageDetail } from '../api/client';
import { MarkdownRenderer } from './MarkdownRenderer';

interface WikiViewerProps {
  page: WikiPageDetail | null;
  creating: boolean;
  onSave: (
    slug: string,
    payload: { title: string; category: string; tags: string[]; summary: string; content: string }
  ) => Promise<void>;
  onDelete: (slug: string) => Promise<void>;
  onOpenWiki: (slug: string, label: string) => void;
  onResearchTopic: (topic: string) => void;
  onCancelCreate: () => void;
}

export function WikiViewer({
  page,
  creating,
  onSave,
  onDelete,
  onOpenWiki,
  onResearchTopic,
  onCancelCreate,
}: WikiViewerProps) {
  const [editing, setEditing] = useState(creating);
  const [slugInput, setSlugInput] = useState('');
  const [title, setTitle] = useState('');
  const [category, setCategory] = useState('concept');
  const [tagsText, setTagsText] = useState('');
  const [summary, setSummary] = useState('');
  const [content, setContent] = useState('');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (creating) {
      setEditing(true);
      setSlugInput('');
      setTitle('');
      setCategory('concept');
      setTagsText('');
      setSummary('');
      setContent('# 新建知识页\n\n在这里记录结构化结论，并使用 [[向量数据库选型]] 建立双链。\n');
    } else if (page) {
      setEditing(false);
      setSlugInput(page.slug);
      setTitle(page.title);
      setCategory(page.category);
      setTagsText(page.tags.join(', '));
      setSummary(page.summary);
      setContent(page.content);
    }
  }, [page, creating]);

  const brokenSet = new Set(
    (page?.outgoing_links || []).filter((l) => l.is_broken).map((l) => l.target_slug)
  );

  const handleSubmit = async () => {
    const finalSlug = (creating ? slugInput || title : page?.slug || '').trim();
    if (!finalSlug || !title.trim() || !content.trim()) return;
    setSaving(true);
    try {
      await onSave(finalSlug, {
        title: title.trim(),
        category: category.trim() || 'concept',
        tags: tagsText
          .split(/[,，]/)
          .map((t) => t.trim())
          .filter(Boolean),
        summary: summary.trim(),
        content,
      });
      setEditing(false);
    } finally {
      setSaving(false);
    }
  };

  if (!creating && !page) {
    return (
      <div className="h-full flex items-center justify-center text-sm text-stone-400">
        请从左侧选择一篇 Wiki 知识页，或发起深度研究后一键编译入库
      </div>
    );
  }

  return (
    <div className="max-w-4xl mx-auto p-6">
      {editing ? (
        <div className="bg-white border border-stone-200 rounded-xl p-5 space-y-4 shadow-xs">
          <div className="flex items-center justify-between border-b border-stone-100 pb-3">
            <h2 className="text-base font-semibold text-stone-900">
              {creating ? '新建 Wiki 知识页' : `编辑：${page?.title}`}
            </h2>
            <button
              onClick={() => (creating ? onCancelCreate() : setEditing(false))}
              className="p-1 text-stone-400 hover:text-stone-700 cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs text-stone-500 mb-1">页面标题</label>
              <input
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="例如：混合检索与重排策略"
                className="w-full px-3 py-1.5 text-sm border border-stone-200 rounded-md focus:outline-none focus:border-blue-500"
              />
            </div>
            <div>
              <label className="block text-xs text-stone-500 mb-1">分类（category）</label>
              <input
                value={category}
                onChange={(e) => setCategory(e.target.value)}
                placeholder="concept / architecture / comparison"
                className="w-full px-3 py-1.5 text-sm border border-stone-200 rounded-md focus:outline-none focus:border-blue-500"
              />
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            {creating && (
              <div>
                <label className="block text-xs text-stone-500 mb-1">Slug（留空自动按标题生成）</label>
                <input
                  value={slugInput}
                  onChange={(e) => setSlugInput(e.target.value)}
                  placeholder="hybrid-search-rerank"
                  className="w-full px-3 py-1.5 text-sm border border-stone-200 rounded-md focus:outline-none focus:border-blue-500"
                />
              </div>
            )}
            <div className={creating ? '' : 'col-span-2'}>
              <label className="block text-xs text-stone-500 mb-1">标签（逗号分隔）</label>
              <input
                value={tagsText}
                onChange={(e) => setTagsText(e.target.value)}
                placeholder="RAG, BM25, Rerank"
                className="w-full px-3 py-1.5 text-sm border border-stone-200 rounded-md focus:outline-none focus:border-blue-500"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs text-stone-500 mb-1">核心摘要</label>
            <input
              value={summary}
              onChange={(e) => setSummary(e.target.value)}
              placeholder="一句话总结本页核心结论，用于 index.md 与研究前上下文检索"
              className="w-full px-3 py-1.5 text-sm border border-stone-200 rounded-md focus:outline-none focus:border-blue-500"
            />
          </div>

          <div>
            <label className="block text-xs text-stone-500 mb-1">Markdown 正文（支持 [[双链]] 与 Mermaid）</label>
            <textarea
              value={content}
              onChange={(e) => setContent(e.target.value)}
              rows={14}
              className="w-full px-3 py-2 text-sm font-mono border border-stone-200 rounded-md focus:outline-none focus:border-blue-500"
            />
          </div>

          <div className="flex justify-end gap-2">
            <button
              onClick={() => (creating ? onCancelCreate() : setEditing(false))}
              className="px-3.5 py-1.5 text-xs rounded-md border border-stone-200 text-stone-600 hover:bg-stone-50 cursor-pointer"
            >
              取消
            </button>
            <button
              onClick={handleSubmit}
              disabled={saving || !title.trim()}
              className="inline-flex items-center gap-1.5 px-4 py-1.5 text-xs rounded-md bg-[#1E40AF] text-white font-medium hover:bg-[#1E3A8A] disabled:opacity-50 cursor-pointer"
            >
              <Save className="w-3.5 h-3.5" />
              {saving ? '保存并提交 Git...' : '保存并同步 MySQL + Git'}
            </button>
          </div>
        </div>
      ) : (
        page && (
          <div className="space-y-5">
            {/* 页头卡片 */}
            <div className="bg-white border border-stone-200 rounded-xl p-5 shadow-xs">
              <div className="flex items-start justify-between gap-4">
                <div>
                  <div className="flex items-center gap-2 text-xs text-stone-500 mb-1.5">
                    <span className="px-2 py-0.5 rounded bg-blue-50 text-blue-800 font-medium">{page.category}</span>
                    <span>{page.file_path}</span>
                    {page.git_commit && (
                      <span className="inline-flex items-center gap-1 font-mono text-[11px] text-stone-400">
                        <GitCommit className="w-3 h-3" />
                        {page.git_commit}
                      </span>
                    )}
                  </div>
                  <h1 className="text-2xl font-bold text-stone-950">{page.title}</h1>
                  {page.summary && <p className="text-sm text-stone-600 mt-2">{page.summary}</p>}
                  {page.tags.length > 0 && (
                    <div className="flex flex-wrap gap-1.5 mt-3">
                      {page.tags.map((t) => (
                        <span key={t} className="text-[11px] px-2 py-0.5 rounded-full bg-stone-100 text-stone-600">
                          #{t}
                        </span>
                      ))}
                    </div>
                  )}
                </div>

                <div className="flex items-center gap-1.5 shrink-0">
                  <button
                    onClick={() => onResearchTopic(`${page.title} 最新进展与深入分析`)}
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-md bg-blue-50 text-blue-800 text-xs font-medium hover:bg-blue-100 cursor-pointer"
                  >
                    <Sparkles className="w-3.5 h-3.5" />
                    增量深研
                  </button>
                  <button
                    onClick={() => setEditing(true)}
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-md border border-stone-200 text-stone-600 text-xs hover:bg-stone-50 cursor-pointer"
                  >
                    <Edit3 className="w-3.5 h-3.5" />
                    编辑
                  </button>
                  <button
                    onClick={() => onDelete(page.slug)}
                    className="p-1.5 rounded-md border border-stone-200 text-stone-400 hover:text-rose-600 hover:border-rose-200 cursor-pointer"
                    title="删除页面"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            </div>

            {/* 正文 */}
            <div className="bg-white border border-stone-200 rounded-xl p-6 shadow-xs">
              <MarkdownRenderer
                content={page.content}
                brokenSlugs={brokenSet}
                onWikiLinkClick={(slug, label) => {
                  if (brokenSet.has(slug)) {
                    onResearchTopic(`深入研究 ${label} 的核心原理与工程实践`);
                  } else {
                    onOpenWiki(slug, label);
                  }
                }}
              />
            </div>

            {/* 反向链接与出链 */}
            <div className="grid grid-cols-2 gap-4">
              <div className="bg-white border border-stone-200 rounded-xl p-4">
                <div className="text-xs font-semibold text-stone-500 mb-2 flex items-center gap-1.5">
                  <Link2 className="w-3.5 h-3.5" />
                  反向链接（引用本页的页面 · {page.backlinks.length}）
                </div>
                {page.backlinks.length === 0 ? (
                  <p className="text-xs text-stone-400">暂无其他页面反向引用本页</p>
                ) : (
                  <div className="flex flex-wrap gap-1.5">
                    {page.backlinks.map((b) => (
                      <button
                        key={b.source_slug}
                        onClick={() => onOpenWiki(b.source_slug, b.source_title)}
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md bg-stone-100 hover:bg-blue-50 hover:text-blue-800 text-xs text-stone-700 cursor-pointer"
                      >
                        {b.source_title}
                        <ArrowUpRight className="w-3 h-3" />
                      </button>
                    ))}
                  </div>
                )}
              </div>

              <div className="bg-white border border-stone-200 rounded-xl p-4">
                <div className="text-xs font-semibold text-stone-500 mb-2 flex items-center gap-1.5">
                  <ArrowUpRight className="w-3.5 h-3.5" />
                  本页出链（{page.outgoing_links.length}）
                </div>
                {page.outgoing_links.length === 0 ? (
                  <p className="text-xs text-stone-400">本页暂未引用其他 Wiki 页面</p>
                ) : (
                  <div className="flex flex-wrap gap-1.5">
                    {page.outgoing_links.map((l) => (
                      <button
                        key={l.target_slug}
                        onClick={() =>
                          l.is_broken
                            ? onResearchTopic(`深入研究 ${l.label} 的核心原理与工程实践`)
                            : onOpenWiki(l.target_slug, l.target_title)
                        }
                        className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-md text-xs cursor-pointer ${
                          l.is_broken
                            ? 'bg-rose-50 text-rose-700 border border-dashed border-rose-300 hover:bg-rose-100'
                            : 'bg-blue-50 text-blue-800 hover:bg-blue-100'
                        }`}
                      >
                        {l.target_title}
                        {l.is_broken && '（缺页·点击深研）'}
                      </button>
                    ))}
                  </div>
                )}
              </div>
            </div>
          </div>
        )
      )}
    </div>
  );
}
