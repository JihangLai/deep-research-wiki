from __future__ import annotations

import httpx

from ..config import settings


class OllamaEmbeddingClient:
    """调用本机 Ollama 本地模型（默认 mofanke/acge_text_embedding:latest）生成稠密向量。"""

    def __init__(self, base_url: str | None = None, model: str | None = None):
        self.base_url = (base_url or settings.ollama_base_url).rstrip("/")
        self.model = (model or settings.embedding_model).strip()

    def check_health(self) -> tuple[bool, str]:
        if not self.base_url or not self.model:
            return False, "未配置 OLLAMA_BASE_URL 或 EMBEDDING_MODEL"
        try:
            resp = httpx.get(f"{self.base_url}/api/tags", timeout=3.0)
            if resp.status_code != 200:
                return False, f"Ollama HTTP {resp.status_code}"
            data = resp.json()
            names = [str(m.get("name") or "") for m in (data.get("models") or [])]
            target_base = self.model.split(":")[0]
            if any(n == self.model or n.split(":")[0] == target_base for n in names):
                return True, f"ready ({self.model})"
            return False, f"模型 {self.model} 未安装（已安装：{', '.join(names) or '无'}）"
        except Exception as exc:
            return False, f"Ollama 不可达：{exc}"

    def embed_texts(self, texts: list[str], batch_size: int = 12, timeout: float = 45.0) -> list[list[float]]:
        """批量将文本转为向量，自动分批并控制单条长度贴合本地模型上下文窗口。"""
        clean_texts = [(t or "").strip()[:850] for t in texts]
        if not clean_texts:
            return []

        all_vectors: list[list[float]] = []
        with httpx.Client(timeout=timeout) as client:
            for i in range(0, len(clean_texts), batch_size):
                batch = clean_texts[i : i + batch_size]
                resp = client.post(
                    f"{self.base_url}/api/embed",
                    json={"model": self.model, "input": batch},
                )
                resp.raise_for_status()
                payload = resp.json()
                embs = payload.get("embeddings")
                if not isinstance(embs, list) or len(embs) != len(batch):
                    raise RuntimeError("Ollama /api/embed 返回向量数量与输入不匹配")
                all_vectors.extend([[float(x) for x in vec] for vec in embs])
        return all_vectors

    def embed_one(self, text: str) -> list[float]:
        vecs = self.embed_texts([text], batch_size=1)
        if not vecs:
            raise RuntimeError("空文本无法生成向量")
        return vecs[0]
