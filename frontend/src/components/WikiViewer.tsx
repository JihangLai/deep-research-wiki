import { useEffect, useState } from 'react';
import { ArrowUpRight, BookOpen, Edit3, GitCommit, Library, Link2, Save, Sparkles, Trash2, X } from 'lucide-react';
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
  onOpenLibrary: () => void;
}

export function WikiViewer({
  page,
  creating,
  onSave,
  onDelete,
  onOpenWiki,
  onResearchTopic,
  onCancelCreate,
  onOpenLibrary,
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
      <div className="h-full flex flex-col items-center justify-center text-center p-8 animate-fade-up">
        <BookOpen className="w-7 h-7 text-[#94A3B8] mb-3" />
        <div className="font-headline text-base font-semibold text-[#111827]">选择一篇知识页</div>
        <button
          type="button"
          onClick={onOpenLibrary}
          className="mt-3 inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-[#2563EB] text-white text-xs font-semibold hover:bg-[#1D4ED8] transition cursor-pointer"
        >
          <Library className="w-3.5 h-3.5" />
          打开知识库
        </button>
      </div>
    );
  }

  return (
    <div className="max-w-3xl mx-auto px-7 py-8 animate-fade-up">
      {editing ? (
        <div className="rounded-2xl bg-white border border-[#E4E7EC] p-6 space-y-4 editorial-shadow">
          <div className="flex items-center justify-between border-b border-[#E4E7EC] pb-3">
            <h2 className="font-headline text-base font-semibold text-[#111827]">
              {creating ? '新建知识页' : `编辑：${page?.title}`}
            </h2>
            <button
              type="button"
              onClick={() => (creating ? onCancelCreate() : setEditing(false))}
              className="p-1.5 rounded-lg text-[#64748B] hover:text-[#111827] hover:bg-[#F1F5F9] transition cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          <div className="grid grid-cols-2 gap-3.5">
            <div>
              <label className="block text-xs font-medium text-[#4B5563] mb-1">标题</label>
              <input
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="页面标题"
                className="w-full px-3 py-1.5 text-sm text-[#111827] placeholder:text-[#94A3B8] border border-[#E4E7EC] rounded-lg bg-[#F8FAFC] focus:bg-white focus:outline-none focus:border-[#2563EB]"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-[#4B5563] mb-1">分类</label>
              <input
                value={category}
                onChange={(e) => setCategory(e.target.value)}
                placeholder="concept / architecture / comparison"
                className="w-full px-3 py-1.5 text-sm text-[#111827] placeholder:text-[#94A3B8] border border-[#E4E7EC] rounded-lg bg-[#F8FAFC] focus:bg-white focus:outline-none focus:border-[#2563EB]"
              />
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3.5">
            {creating && (
              <div>
                <label className="block text-xs font-medium text-[#4B5563] mb-1">Slug（可选）</label>
                <input
                  value={slugInput}
                  onChange={(e) => setSlugInput(e.target.value)}
                  placeholder="留空自动生成"
                  className="w-full px-3 py-1.5 text-sm font-mono-num text-[#111827] placeholder:text-[#94A3B8] border border-[#E4E7EC] rounded-lg bg-[#F8FAFC] focus:bg-white focus:outline-none focus:border-[#2563EB]"
                />
              </div>
            )}
            <div className={creating ? '' : 'col-span-2'}>
              <label className="block text-xs font-medium text-[#4B5563] mb-1">标签</label>
              <input
                value={tagsText}
                onChange={(e) => setTagsText(e.target.value)}
                placeholder="逗号分隔"
                className="w-full px-3 py-1.5 text-sm text-[#111827] placeholder:text-[#94A3B8] border border-[#E4E7EC] rounded-lg bg-[#F8FAFC] focus:bg-white focus:outline-none focus:border-[#2563EB]"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium text-[#4B5563] mb-1">摘要</label>
            <input
              value={summary}
              onChange={(e) => setSummary(e.target.value)}
              placeholder="一句话摘要"
              className="w-full px-3 py-1.5 text-sm text-[#111827] placeholder:text-[#94A3B8] border border-[#E4E7EC] rounded-lg bg-[#F8FAFC] focus:bg-white focus:outline-none focus:border-[#2563EB]"
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-[#4B5563] mb-1">正文</label>
            <textarea
              value={content}
              onChange={(e) => setContent(e.target.value)}
              rows={14}
              className="w-full px-3 py-2 text-[13px] font-mono-num text-[#111827] border border-[#E4E7EC] rounded-lg bg-[#F8FAFC] focus:bg-white focus:outline-none focus:border-[#2563EB] leading-relaxed"
            />
          </div>

          <div className="flex justify-end gap-2 pt-1">
            <button
              type="button"
              onClick={() => (creating ? onCancelCreate() : setEditing(false))}
              className="px-3.5 py-1.5 text-xs font-medium rounded-lg border border-[#E4E7EC] text-[#4B5563] hover:bg-[#F8FAFC] transition cursor-pointer"
            >
              取消
            </button>
            <button
              type="button"
              onClick={handleSubmit}
              disabled={saving || !title.trim()}
              className="inline-flex items-center gap-1.5 px-4 py-1.5 text-xs rounded-lg bg-[#2563EB] text-white font-semibold hover:bg-[#1D4ED8] disabled:opacity-50 transition cursor-pointer"
            >
              <Save className="w-3.5 h-3.5" />
              {saving ? '保存中...' : '保存'}
            </button>
          </div>
        </div>
      ) : (
        page && (
          <div className="space-y-5">
            <article className="rounded-2xl bg-white border border-[#E4E7EC] editorial-shadow overflow-hidden">
              <div className="px-7 py-3 bg-[#F8FAFC] border-b border-[#E4E7EC] flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-2 text-xs text-[#64748B]">
                  <span className="px-2 py-0.5 rounded-full bg-[#EFF6FF] border border-[#BFDBFE] text-[#1D4ED8] font-medium">
                    {page.category}
                  </span>
                  {page.git_commit && (
                    <span className="inline-flex items-center gap-1 font-mono-num text-[11px] text-[#64748B]">
                      <GitCommit className="w-3 h-3" />
                      {page.git_commit}
                    </span>
                  )}
                </div>

                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => onResearchTopic(`${page.title} 最新进展与深入分析`)}
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-[#2563EB] text-white text-xs font-semibold hover:bg-[#1D4ED8] transition cursor-pointer"
                  >
                    <Sparkles className="w-3 h-3" />
                    深研
                  </button>
                  <button
                    type="button"
                    onClick={() => setEditing(true)}
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-[#E4E7EC] bg-white text-[#374151] text-xs font-medium hover:bg-[#F8FAFC] transition cursor-pointer"
                  >
                    <Edit3 className="w-3 h-3" />
                    编辑
                  </button>
                  <button
                    type="button"
                    onClick={() => onDelete(page.slug)}
                    className="p-1.5 rounded-lg border border-[#E4E7EC] bg-white text-[#64748B] hover:text-rose-600 hover:bg-rose-50 hover:border-rose-200 transition cursor-pointer"
                    title="删除"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>

              <div className="p-8 space-y-6">
                <header className="pb-5 border-b border-[#E4E7EC] space-y-2">
                  <h1 className="font-headline text-2xl font-bold text-[#0F172A] leading-snug">
                    {page.title}
                  </h1>
                  {page.summary && (
                    <p className="text-sm text-[#4B5563] leading-relaxed">{page.summary}</p>
                  )}
                  {page.tags.length > 0 && (
                    <div className="flex flex-wrap gap-1.5 pt-1">
                      {page.tags.map((t) => (
                        <span
                          key={t}
                          className="text-[11px] px-2 py-0.5 rounded-full bg-[#F1F5F9] text-[#475569]"
                        >
                          #{t}
                        </span>
                      ))}
                    </div>
                  )}
                </header>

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
            </article>

            {(page.backlinks.length > 0 || page.outgoing_links.length > 0) && (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                {page.backlinks.length > 0 && (
                  <div className="rounded-xl bg-white border border-[#E4E7EC] p-4">
                    <div className="text-xs font-semibold text-[#4B5563] mb-2.5 flex items-center gap-1.5">
                      <Link2 className="w-3.5 h-3.5 text-[#2563EB]" />
                      反向链接 ({page.backlinks.length})
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                      {page.backlinks.map((b) => (
                        <button
                          key={b.source_slug}
                          type="button"
                          onClick={() => onOpenWiki(b.source_slug, b.source_title)}
                          className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-[#F8FAFC] border border-[#E4E7EC] hover:bg-[#EFF6FF] hover:border-[#BFDBFE] hover:text-[#1D4ED8] text-xs text-[#1F2937] transition cursor-pointer"
                        >
                          {b.source_title}
                          <ArrowUpRight className="w-3 h-3 opacity-60" />
                        </button>
                      ))}
                    </div>
                  </div>
                )}

                {page.outgoing_links.length > 0 && (
                  <div className="rounded-xl bg-white border border-[#E4E7EC] p-4">
                    <div className="text-xs font-semibold text-[#4B5563] mb-2.5 flex items-center gap-1.5">
                      <ArrowUpRight className="w-3.5 h-3.5 text-[#2563EB]" />
                      出链 ({page.outgoing_links.length})
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                      {page.outgoing_links.map((l) => (
                        <button
                          key={l.target_slug}
                          type="button"
                          onClick={() =>
                            l.is_broken
                              ? onResearchTopic(`深入研究 ${l.label} 的核心原理与工程实践`)
                              : onOpenWiki(l.target_slug, l.target_title)
                          }
                          className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs transition cursor-pointer ${
                            l.is_broken
                              ? 'bg-rose-50 text-rose-700 border border-dashed border-rose-300 hover:bg-rose-100'
                              : 'bg-[#EFF6FF] text-[#1D4ED8] border border-[#BFDBFE]/80 hover:bg-[#DBEAFE]'
                          }`}
                        >
                          {l.target_title}
                          {l.is_broken && ' ?'}
                        </button>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            )}
          </div>
        )
      )}
    </div>
  );
}
