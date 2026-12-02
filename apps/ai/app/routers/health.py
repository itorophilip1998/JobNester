import os

from fastapi import APIRouter, HTTPException

from app.config import llm_configured, resolve_provider

router = APIRouter(tags=["health"])


@router.get("/health")
def health():
    if not os.getenv("AI_SERVICE_TOKEN"):
        raise HTTPException(503, "AI_SERVICE_TOKEN is required")
    provider = resolve_provider()
    return {
        "status": "ok",
        "service": "jobnester-ai",
        "llmConfigured": llm_configured(provider),
        "provider": provider,
    }
