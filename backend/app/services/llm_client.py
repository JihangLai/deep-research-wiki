from __future__ import annotations

import json
import re
from typing import Any

import httpx

from ..config import settings


def strip_thinking_and_extract_json(text: str) -> dict[str, Any]:
    raw = re.sub(r"<think>[\s\S]*?</think>", "", text or "", flags=re.IGNORECASE).strip()
    fence = re.search(r"```(?:json)?\s*([\s\S]*?)```", raw, re.IGNORECASE)
    if fence:
        raw = fence.group(1).strip()
    try:
        parsed = json.loads(raw)
        if isinstance(parsed, dict):
            return parsed
    except Exception:
        pass
    brace = re.search(r"\{[\s\S]*\}", raw)
    if brace:
        try:
            parsed = json.loads(brace.group(0))
            if isinstance(parsed, dict):
                return parsed
        except Exception:
            pass
    return {}


class OpenAICompatLLMClient:
    """OpenAI 兼容大模型客户端（默认适配小米 MiMo，支持 Wiki Compile 与 Lint）。"""

    def __init__(self) -> None:
        self.base_url = settings.llm_base_url.rstrip("/")
        self.api_key = settings.llm_api_key.strip()
        self.model = settings.llm_model.strip() or "mimo-v2.6-flash"

    def is_ready(self) -> bool:
        return settings.is_llm_configured()

    async def chat_json(
        self,
        system_prompt: str,
        user_prompt: str,
        temperature: float = 0.2,
        timeout: float = 90.0,
    ) -> dict[str, Any]:
        if not self.is_ready():
            raise RuntimeError("尚未在 .env 中配置有效的 LLM_API_KEY")

        url = f"{self.base_url}/chat/completions"
        headers = {
            "Authorization": f"Bearer {self.api_key}",
            "Content-Type": "application/json",
        }
        payload = {
            "model": self.model,
            "temperature": temperature,
            "messages": [
                {"role": "system", "content": system_prompt},
                {"role": "user", "content": user_prompt},
            ],
        }
        async with httpx.AsyncClient(timeout=timeout) as client:
            resp = await client.post(url, headers=headers, json=payload)
            resp.raise_for_status()
            data = resp.json()

        choices = data.get("choices") or []
        content = ""
        if choices and isinstance(choices[0], dict):
            msg = choices[0].get("message") or {}
            content = str(msg.get("content") or "")
        return strip_thinking_and_extract_json(content)
