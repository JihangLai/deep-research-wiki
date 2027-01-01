export interface HealthStatus {
  status: string;
  database: { ok: boolean; target: string; detail: string };
  milvus?: { ok: boolean; uri: string; detail: string };
  embedding?: { ok: boolean; base_url: string; model: string; dim: number; detail: string };
  dify: { configured: boolean; base_url: string };
  llm: { configured: boolean; base_url: string; model: string };
  vault_dir: string;
}

export interface UploadedAttachment {
  id: string;
  filename: string;
  ext: string;
  size_bytes: number;
  char_count: number;
  saved_path: string;
  excerpt: string;
  preview: string;
  file_hash?: string;
  chunk_count?: number;
  milvus_indexed?: boolean;
  dedup_hit?: boolean;
}

export interface ResearchEventItem {
  id: number;
  event_type: string;
  node_id?: string | null;
  node_title?: string | null;
  node_type?: string | null;
  status?: string | null;
  elapsed_ms: number;
  detail?: string | null;
  created_at?: string;
}

export interface ResearchRunSummary {
  id: string;
  topic: string;
  mode: 'fast' | 'deep' | string;
  include_arxiv: boolean;
  status: string;
  audit_source_count: number;
  audit_cited_count: number;
  audit_verified_count: number;
  audit_unverified_count: number;
  audit_rate: number | null;
  total_tokens: number;
  latency_ms: number;
  compiled_to_wiki: boolean;
  created_at: string;
  finished_at: string | null;
}

export interface ResearchRunDetail extends ResearchRunSummary {
  dify_run_id: string | null;
  extra_requirements: string | null;
  wiki_context_slugs: string[];
  wiki_context_preview: string | null;
  research_plan: string | null;
  report_markdown: string | null;
  report_file_path: string | null;
  audit_summary: string | null;
  error_message: string | null;
  events: ResearchEventItem[];
}

export interface WikiPageSummary {
  slug: string;
  title: string;
  category: string;
  tags: string[];
  summary: string;
  word_count: number;
  updated_at: string;
}

export interface WikiPageDetail extends WikiPageSummary {
  file_path: string;
  content: string;
  outgoing_links: Array<{ target_slug: string; label: string; target_title: string; is_broken: boolean }>;
  backlinks: Array<{ source_slug: string; source_title: string }>;
  git_commit: string | null;
}

export interface WikiContextLookup {
  matched_slugs: string[];
  matched_titles: string[];
  wiki_context: string;
  retrieval_mode?: string;
}

export interface CompilePageDiff {
  slug: string;
  title: string;
  category: string;
  tags: string[];
  summary: string;
  action: 'create' | 'update';
  new_content: string;
  diff: string;
}

export interface CompilePreview {
  run_id: string;
  raw_archive_path: string;
  log_entry: string;
  engine_mode: 'llm' | 'heuristic';
  fallback_reason?: string | null;
  pages: CompilePageDiff[];
}

export interface LintFinding {
  kind: 'conflict' | 'stale' | 'broken_link' | 'gap';
  severity: 'high' | 'medium' | 'low';
  title: string;
  pages: string[];
  detail: string;
  suggested_topic: string | null;
}

export interface LintReport {
  id: number;
  run_mode: string;
  page_count: number;
  conflict_count: number;
  stale_count: number;
  broken_link_count: number;
  gap_count: number;
  summary: string | null;
  fallback_reason?: string | null;
  findings: LintFinding[];
  created_at: string;
}

export interface GraphData {
  nodes: Array<{ id: string; label: string; category: string; exists: boolean; word_count: number }>;
  edges: Array<{ source: string; target: string; label: string; is_broken: boolean }>;
}

async function reqJson<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, {
    headers: { 'Content-Type': 'application/json', ...(init?.headers || {}) },
    ...init,
  });
  if (!res.ok) {
    const text = await res.text();
    let msg = text;
    try {
      const parsed = JSON.parse(text);
      msg = parsed.detail || text;
    } catch {
      // keep raw text
    }
    throw new Error(msg || `HTTP ${res.status}`);
  }
  return res.json() as Promise<T>;
}

export const api = {
  health: () => reqJson<HealthStatus>('/api/health'),
  listRuns: () => reqJson<ResearchRunSummary[]>('/api/research/runs'),
  getRun: (id: string) => reqJson<ResearchRunDetail>(`/api/research/runs/${encodeURIComponent(id)}`),
  deleteRun: (id: string) => reqJson<{ deleted: boolean }>(`/api/research/runs/${encodeURIComponent(id)}`, { method: 'DELETE' }),
  stopRun: (id: string) =>
    reqJson<{ stopped: boolean; run_id: string; dify_stopped: boolean; detail: string }>(
      `/api/research/runs/${encodeURIComponent(id)}/stop`,
      { method: 'POST' }
    ),
  uploadAttachments: async (files: File[]): Promise<UploadedAttachment[]> => {
    const form = new FormData();
    files.forEach((f) => form.append('files', f));
    const res = await fetch('/api/research/attachments/parse', { method: 'POST', body: form });
    if (!res.ok) {
      const text = await res.text();
      let msg = text;
      try {
        msg = JSON.parse(text).detail || text;
      } catch {
        // keep text
      }
      throw new Error(msg || `上传解析失败 (HTTP ${res.status})`);
    }
    return res.json() as Promise<UploadedAttachment[]>;
  },

  listWikiPages: (q = '') =>
    reqJson<WikiPageSummary[]>(`/api/wiki/pages${q.trim() ? `?q=${encodeURIComponent(q.trim())}` : ''}`),
  getWikiPage: (slug: string) => reqJson<WikiPageDetail>(`/api/wiki/pages/${encodeURIComponent(slug)}`),
  upsertWikiPage: (
    slug: string,
    body: { title: string; category: string; tags: string[]; summary: string; content: string }
  ) =>
    reqJson<WikiPageDetail>(`/api/wiki/pages/${encodeURIComponent(slug)}`, {
      method: 'PUT',
      body: JSON.stringify(body),
    }),
  deleteWikiPage: (slug: string) =>
    reqJson<{ deleted: boolean }>(`/api/wiki/pages/${encodeURIComponent(slug)}`, { method: 'DELETE' }),
  lookupWikiContext: (topic: string) =>
    reqJson<WikiContextLookup>(`/api/wiki/context/lookup?topic=${encodeURIComponent(topic)}`, {
      method: 'POST',
    }),
  getGraph: () => reqJson<GraphData>('/api/wiki/graph'),
  getGitLog: () => reqJson<{ commits: Array<{ hash: string; date: string; message: string }> }>('/api/wiki/git-log'),
  syncVault: () => reqJson<{ synced: boolean; pages: number; links: number; broken_links: number }>('/api/wiki/sync', { method: 'POST' }),

  compilePreview: (runId: string) =>
    reqJson<CompilePreview>('/api/wiki/compile/preview', {
      method: 'POST',
      body: JSON.stringify({ run_id: runId }),
    }),
  compileApply: (body: { run_id: string; log_entry: string; pages: CompilePageDiff[] }) =>
    reqJson<{ run_id: string; written_slugs: string[]; git_commit: string | null; index_updated: boolean }>(
      '/api/wiki/compile/apply',
      { method: 'POST', body: JSON.stringify(body) }
    ),

  runLint: () => reqJson<LintReport>('/api/wiki/lint', { method: 'POST' }),
  getLatestLint: () => reqJson<LintReport | null>('/api/wiki/lint/latest'),
};

export async function streamResearchSSE(
  payload: {
    topic: string;
    mode: 'fast' | 'deep';
    include_arxiv: boolean;
    extra_requirements: string;
    use_wiki_context: boolean;
    attachments?: UploadedAttachment[];
  },
  onEvent: (eventName: string, data: Record<string, unknown>) => void,
  signal?: AbortSignal
): Promise<void> {
  const res = await fetch('/api/research/stream', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Accept: 'text/event-stream' },
    body: JSON.stringify(payload),
    signal,
  });
  if (!res.ok || !res.body) {
    const errText = await res.text();
    throw new Error(errText || `发起研究流失败 (HTTP ${res.status})`);
  }

  const reader = res.body.getReader();
  const decoder = new TextDecoder('utf-8');
  let buffer = '';

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });

    const blocks = buffer.split('\n\n');
    buffer = blocks.pop() || '';
    for (const block of blocks) {
      let evName = 'message';
      const dataLines: string[] = [];
      for (const line of block.split('\n')) {
        if (line.startsWith('event:')) {
          evName = line.slice(6).trim();
        } else if (line.startsWith('data:')) {
          dataLines.push(line.slice(5).trim());
        }
      }
      if (dataLines.length > 0) {
        try {
          const parsed = JSON.parse(dataLines.join('\n')) as Record<string, unknown>;
          onEvent(evName, parsed);
        } catch {
          // ignore malformed chunk
        }
      }
    }
  }
}
