"""Backward-compatible Gemini entrypoint — prefer app.services.llm. """
from app.services.llm import gemini_json, llm_configured

# Older callers imported gemini_configured from config via this module.
from app.config import gemini_configured  # noqa: F401

__all__ = ["gemini_json", "gemini_configured", "llm_configured"]
