import { useEffect, useMemo, useRef } from 'react';
import DOMPurify from 'dompurify';
import { marked } from 'marked';

let mermaidModulePromise: Promise<typeof import('mermaid')> | null = null;
let mermaidInitialized = false;

async function getMermaid() {
  if (!mermaidModulePromise) {
    mermaidModulePromise = import('mermaid');
  }
  const mod = await mermaidModulePromise;
  if (!mermaidInitialized) {
    mod.default.initialize({
      startOnLoad: false,
      theme: 'neutral',
      securityLevel: 'strict',
      fontFamily: 'Plus Jakarta Sans, PingFang SC, Microsoft YaHei, sans-serif',
    });
    mermaidInitialized = true;
  }
  return mod.default;
}

interface MarkdownRendererProps {
  content: string;
  onWikiLinkClick?: (slug: string, label: string) => void;
  brokenSlugs?: Set<string>;
}

function escapeHtml(s: string): string {
  return s
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function slugifyClient(text: string): string {
  return (
    text
      .trim()
      .toLowerCase()
      .replace(/[^a-zA-Z0-9\u4e00-\u9fff_-]+/g, '-')
      .replace(/^[-_]+|[-_]+$/g, '') || 'untitled'
  );
}

/** 轻量预处理：保留代码块不变，仅把正文里的 [[target|label]] 转换为可交互知识芯片 */
function preprocessWikiLinks(md: string, brokenSlugs?: Set<string>): string {
  const parts = md.split(/(```[\s\S]*?```|`[^`\n]+`)/g);
  return parts
    .map((segment, idx) => {
      if (idx % 2 === 1) return segment;
      return segment.replace(/\[\[([^\]|]+?)(?:\|([^\]]+?))?\]\]/g, (_m, target: string, label?: string) => {
        const cleanTarget = target.trim();
        const slug = slugifyClient(cleanTarget);
        const text = (label || cleanTarget).trim();
        const isBroken = brokenSlugs?.has(slug);
        const cls = isBroken
          ? 'inline-flex items-center gap-1 px-2 py-0.5 mx-0.5 rounded-full bg-rose-50 text-rose-700 border border-rose-200 border-dashed text-xs font-medium hover:bg-rose-100 transition cursor-pointer no-underline align-baseline'
          : 'inline-flex items-center gap-1 px-2 py-0.5 mx-0.5 rounded-full bg-blue-50 text-blue-700 border border-blue-200/80 text-xs font-medium hover:bg-blue-100 transition cursor-pointer no-underline align-baseline';
        return `<button type="button" data-wiki-slug="${escapeHtml(slug)}" data-wiki-label="${escapeHtml(text)}" class="${cls}">${escapeHtml(text)}${isBroken ? ' ?' : ''}</button>`;
      });
    })
    .join('');
}

export function MarkdownRenderer({ content, onWikiLinkClick, brokenSlugs }: MarkdownRendererProps) {
  const containerRef = useRef<HTMLDivElement>(null);

  const html = useMemo(() => {
    const processed = preprocessWikiLinks(content || '', brokenSlugs);
    const rendered = marked.parse(processed, { async: false, gfm: true, breaks: false }) as string;
    // 使用标准库 DOMPurify 严格清洗，抵御公网爬取内容携带的间接 Prompt Injection / Markdown XSS
    return DOMPurify.sanitize(rendered, {
      ADD_TAGS: ['button'],
      ADD_ATTR: ['data-wiki-slug', 'data-wiki-label', 'target', 'rel'],
      FORBID_TAGS: ['script', 'iframe', 'object', 'embed', 'form'],
    });
  }, [content, brokenSlugs]);

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;

    // 所有外链强制新标签页打开并附带安全 rel 属性
    el.querySelectorAll('a[href]').forEach((a) => {
      a.setAttribute('target', '_blank');
      a.setAttribute('rel', 'noopener noreferrer');
    });

    const codeBlocks = el.querySelectorAll('pre > code.language-mermaid');
    if (codeBlocks.length === 0) return;

    let cancelled = false;
    getMermaid()
      .then((mermaid) => {
        if (cancelled) return;
        codeBlocks.forEach((codeEl, idx) => {
          const pre = codeEl.parentElement;
          if (!pre) return;
          const source = codeEl.textContent || '';
          const wrapper = document.createElement('div');
          wrapper.className =
            'my-5 p-4 bg-[#F8FAFC] border border-[#E4E7EC] rounded-xl overflow-x-auto flex justify-center';
          const id = `mermaid-svg-${Date.now()}-${idx}`;
          mermaid
            .render(id, source)
            .then(({ svg }) => {
              if (!cancelled) {
                wrapper.innerHTML = svg;
                pre.replaceWith(wrapper);
              }
            })
            .catch(() => {
              // 图表语法异常时保留原代码块不崩溃
            });
        });
      })
      .catch(() => {
        // 动态加载失败时静默降级为原始代码块
      });

    return () => {
      cancelled = true;
    };
  }, [html]);

  const handleClick = (e: React.MouseEvent<HTMLDivElement>) => {
    const target = e.target as HTMLElement;
    const btn = target.closest('button[data-wiki-slug]') as HTMLElement | null;
    if (btn && onWikiLinkClick) {
      e.preventDefault();
      const slug = btn.getAttribute('data-wiki-slug') || '';
      const label = btn.getAttribute('data-wiki-label') || slug;
      onWikiLinkClick(slug, label);
    }
  };

  return (
    <div
      ref={containerRef}
      onClick={handleClick}
      className="prose-wiki"
      dangerouslySetInnerHTML={{ __html: html }}
    />
  );
}
