from __future__ import annotations

import json
import re
from collections.abc import AsyncGenerator
from typing import Any

import httpx

from ..config import settings

AUDIT_NUM_RE = {
    "source_count": re.compile(r"信源池\s*(\d+)\s*条"),
    "cited_count": re.compile(r"正文引用\s*(\d+)\s*条"),
    "verified_count": re.compile(r"核验通过\s*(\d+)\s*条"),
    "unverified_count": re.compile(r"未证实\s*(\d+)\s*条"),
    "rate": re.compile(r"核验率\s*([0-9]+(?:\.[0-9]+)?)%"),
}


def parse_audit_summary(summary: str | None) -> dict[str, Any]:
    text = summary or ""
    result: dict[str, Any] = {
        "audit_source_count": 0,
        "audit_cited_count": 0,
        "audit_verified_count": 0,
        "audit_unverified_count": 0,
        "audit_rate": None,
    }
    for key, pattern in AUDIT_NUM_RE.items():
        m = pattern.search(text)
        if not m:
            continue
        if key == "rate":
            result["audit_rate"] = float(m.group(1))
        else:
            result[f"audit_{key}"] = int(m.group(1))
    return result


class DifyWorkflowClient:
    """封装 Dify /v1/workflows/run 的 SSE 流式代理调用。"""

    def __init__(self) -> None:
        self.base_url = settings.dify_base_url.rstrip("/")
        self.api_key = settings.dify_api_key.strip()

    def is_ready(self) -> bool:
        return settings.is_dify_configured()

    async def stream_workflow(
        self,
        topic: str,
        mode: str,
        include_arxiv: bool,
        extra_requirements: str,
        wiki_context: str,
        user: str = "deep-research-wiki",
    ) -> AsyncGenerator[dict[str, Any], None]:
        if not self.is_ready():
            raise RuntimeError("尚未在 .env 中配置 DIFY_API_KEY（请从 Dify 控制台「访问 API」生成后填入 .env）")

        url = f"{self.base_url}/workflows/run"
        headers = {
            "Authorization": f"Bearer {self.api_key}",
            "Content-Type": "application/json",
            "Accept": "text/event-stream",
        }
        payload = {
            "inputs": {
                "topic": topic,
                "mode": mode,
                "include_arxiv": "true" if include_arxiv else "false",
                "extra_requirements": extra_requirements or "",
                "wiki_context": wiki_context or "",
            },
            "response_mode": "streaming",
            "user": user,
        }

        timeout = httpx.Timeout(connect=15.0, read=420.0, write=30.0, pool=15.0)
        async with httpx.AsyncClient(timeout=timeout) as client:
            async with client.stream("POST", url, headers=headers, json=payload) as resp:
                if resp.status_code >= 400:
                    body = await resp.aread()
                    raise RuntimeError(f"Dify API 返回错误 HTTP {resp.status_code}: {body.decode('utf-8', 'replace')[:400]}")

                async for line in resp.aiter_lines():
                    if not line:
                        continue
                    if not line.startswith("data:"):
                        continue
                    data_str = line[5:].strip()
                    if not data_str or data_str == "[DONE]":
                        continue
                    try:
                        evt = json.loads(data_str)
                    except json.JSONDecodeError:
                        continue
                    if isinstance(evt, dict):
                        yield evt

    async def stop_workflow(self, task_id: str, user: str = "deep-research-wiki") -> tuple[bool, str]:
        """向 Dify 发送真实中止指令，避免前端断开后后台继续消耗模型 Token。"""
        if not task_id or not self.is_ready():
            return False, "缺少 task_id 或未配置 DIFY_API_KEY"
        url = f"{self.base_url}/workflows/tasks/{task_id}/stop"
        headers = {
            "Authorization": f"Bearer {self.api_key}",
            "Content-Type": "application/json",
        }
        try:
            async with httpx.AsyncClient(timeout=10.0) as client:
                resp = await client.post(url, headers=headers, json={"user": user})
            if resp.status_code < 400:
                return True, "ok"
            return False, f"HTTP {resp.status_code}: {resp.text[:200]}"
        except Exception as exc:
            return False, str(exc)
