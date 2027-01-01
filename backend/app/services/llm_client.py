from __future__ import annotations

import json
import re
from typing import Any

import httpx

from ..config import settings


def strip_thinking_and_extract_json(text: str) -> dict[str, Any]:
    """安全剥离思考块与最外层围栏，兼容 JSON 字符串内部嵌套 ```mermaid / ```sql 代码块。"""
    raw = re.sub(r"<think>[\s\S]*?</think>", "", text or "", flags=re.IGNORECASE).strip()
    if not raw:
        return {}

    # 1. 优先直接解析（response_format=json_object 模式下直接命中）
    for strict in (True, False):
        try:
            parsed = json.loads(raw, strict=strict)
            if isinstance(parsed, dict):
                return parsed
        except Exception:
            pass

    # 2. 仅剥离最外层首尾围栏，绝不用非贪婪正则截断内部代码块
    stripped = re.sub(r"^```(?:json)?\s*", "", raw, flags=re.IGNORECASE)
    stripped = re.sub(r"\s*```\s*$", "", stripped).strip()
    for strict in (True, False):
        try:
            parsed = json.loads(stripped, strict=strict)
            if isinstance(parsed, dict):
                return parsed
        except Exception:
            pass

    # 3. 提取首个 '{' 到最后一个 '}' 之间的最外层 JSON 对象
    first = stripped.find("{")
    last = stripped.rfind("}")
    if first != -1 and last > first:
        candidate = stripped[first : last + 1]
        for strict in (True, False):
            try:
                parsed = json.loads(candidate, strict=strict)
                if isinstance(parsed, dict):
                    return parsed
            except Exception:
                pass
    return {}


class OpenAICompatLLMClient:
    """OpenAI 兼容大模型客户端（默认适配小米 MiMo，支持 json_object 严格模式与自动降级重试）。"""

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
        timeout: float = 120.0,
    ) -> dict[str, Any]:
        if not self.is_ready():
            raise RuntimeError("尚未在 .env 中配置有效的 LLM_API_KEY")

        url = f"{self.base_url}/chat/completions"
        headers = {
            "Authorization": f"Bearer {self.api_key}",
            "Content-Type": "application/json",
        }
        base_payload: dict[str, Any] = {
            "model": self.model,
            "temperature": temperature,
            "max_completion_tokens": 8192,
            "messages": [
                {"role": "system", "content": system_prompt},
                {"role": "user", "content": user_prompt},
            ],
        }
        payload = {**base_payload, "response_format": {"type": "json_object"}}

        async with httpx.AsyncClient(timeout=timeout) as client:
            resp = await client.post(url, headers=headers, json=payload)
            # 若某些第三方兼容模型不支持 response_format，自动去掉该字段重试一次
            if resp.status_code == 400 and "response_format" in resp.text.lower():
                resp = await client.post(url, headers=headers, json=base_payload)
            resp.raise_for_status()
            data = resp.json()

        choices = data.get("choices") or []
        content = ""
        if choices and isinstance(choices[0], dict):
            msg = choices[0].get("message") or {}
            content = str(msg.get("content") or "")
        return strip_thinking_and_extract_json(content)
