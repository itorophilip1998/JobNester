"""Multi-provider JSON LLM client (Gemini, OpenAI, Anthropic)."""
import json
from typing import Any

import httpx
from fastapi import HTTPException

from app.config import llm_configured, resolve_llm


async def llm_json(
    system: str,
    user: dict[str, Any],
    *,
    provider: str | None = None,
    api_key: str | None = None,
    model: str | None = None,
) -> dict[str, Any]:
    resolved = resolve_llm(provider, api_key, model)
    if not resolved:
        raise HTTPException(503, "LLM is not configured")
    chosen, key, chosen_model = resolved
    if chosen == "openai":
        return await _openai_json(system, user, key, chosen_model)
    if chosen == "anthropic":
        return await _anthropic_json(system, user, key, chosen_model)
    return await _gemini_json(system, user, key, chosen_model)


async def _gemini_json(
    system: str, user: dict[str, Any], key: str, model: str
) -> dict[str, Any]:
    url = (
        f"https://generativelanguage.googleapis.com/v1beta/models/"
        f"{model}:generateContent?key={key}"
    )
    payload = {
        "systemInstruction": {"parts": [{"text": system}]},
        "contents": [{"role": "user", "parts": [{"text": json.dumps(user)}]}],
        "generationConfig": {
            "temperature": 0.2,
            "responseMimeType": "application/json",
            "maxOutputTokens": 4096,
        },
    }
    try:
        async with httpx.AsyncClient(timeout=55) as client:
            response = await client.post(url, json=payload)
            response.raise_for_status()
        data = response.json()
        text = data["candidates"][0]["content"]["parts"][0]["text"]
        parsed = json.loads(text)
        if not isinstance(parsed, dict):
            raise ValueError("Expected JSON object")
        return parsed
    except (httpx.HTTPError, ValueError, KeyError, IndexError, TypeError) as error:
        raise HTTPException(502, "Gemini failed or returned invalid JSON") from error


async def _openai_json(
    system: str, user: dict[str, Any], key: str, model: str
) -> dict[str, Any]:
    payload = {
        "model": model,
        "temperature": 0.2,
        "response_format": {"type": "json_object"},
        "messages": [
            {"role": "system", "content": system},
            {"role": "user", "content": json.dumps(user)},
        ],
    }
    try:
        async with httpx.AsyncClient(timeout=55) as client:
            response = await client.post(
                "https://api.openai.com/v1/chat/completions",
                headers={"Authorization": f"Bearer {key}"},
                json=payload,
            )
            response.raise_for_status()
        data = response.json()
        text = data["choices"][0]["message"]["content"]
        parsed = json.loads(text)
        if not isinstance(parsed, dict):
            raise ValueError("Expected JSON object")
        return parsed
    except (httpx.HTTPError, ValueError, KeyError, IndexError, TypeError) as error:
        raise HTTPException(502, "OpenAI failed or returned invalid JSON") from error


async def _anthropic_json(
    system: str, user: dict[str, Any], key: str, model: str
) -> dict[str, Any]:
    payload = {
        "model": model,
        "max_tokens": 4096,
        "temperature": 0.2,
        "system": system + "\nRespond with a single JSON object only.",
        "messages": [{"role": "user", "content": json.dumps(user)}],
    }
    try:
        async with httpx.AsyncClient(timeout=55) as client:
            response = await client.post(
                "https://api.anthropic.com/v1/messages",
                headers={
                    "x-api-key": key,
                    "anthropic-version": "2023-06-01",
                    "content-type": "application/json",
                },
                json=payload,
            )
            response.raise_for_status()
        data = response.json()
        text = "".join(
            part.get("text", "")
            for part in data.get("content", [])
            if part.get("type") == "text"
        )
        parsed = json.loads(text)
        if not isinstance(parsed, dict):
            raise ValueError("Expected JSON object")
        return parsed
    except (httpx.HTTPError, ValueError, KeyError, IndexError, TypeError) as error:
        raise HTTPException(502, "Anthropic failed or returned invalid JSON") from error


# Compatibility for older imports.
async def gemini_json(
    system: str,
    user: dict[str, Any],
    *,
    api_key: str | None = None,
    model: str | None = None,
    provider: str | None = None,
) -> dict[str, Any]:
    return await llm_json(
        system, user, provider=provider, api_key=api_key, model=model
    )


__all__ = ["llm_json", "gemini_json", "llm_configured"]
