"""AI service configuration."""
import os

ALLOWED_GEMINI_MODELS = {
    "gemini-2.0-flash",
    "gemini-2.0-flash-001",
    "gemini-2.5-flash",
    "gemini-2.5-pro",
}
ALLOWED_OPENAI_MODELS = {
    "gpt-4o-mini",
    "gpt-4o",
    "gpt-4.1-mini",
    "gpt-4.1",
}
ALLOWED_ANTHROPIC_MODELS = {
    "claude-3-5-haiku-latest",
    "claude-3-5-sonnet-latest",
    "claude-sonnet-4-0",
}
PROVIDER_MODELS = {
    "gemini": ALLOWED_GEMINI_MODELS,
    "openai": ALLOWED_OPENAI_MODELS,
    "anthropic": ALLOWED_ANTHROPIC_MODELS,
}


def resolve_provider(provider: str | None = None) -> str:
    chosen = (provider or os.getenv("AI_PROVIDER") or "gemini").strip().lower()
    return chosen if chosen in PROVIDER_MODELS else "gemini"


def env_key_for(provider: str) -> str:
    if provider == "openai":
        return (os.getenv("OPENAI_API_KEY") or "").strip()
    if provider == "anthropic":
        return (os.getenv("ANTHROPIC_API_KEY") or "").strip()
    return (os.getenv("GEMINI_API_KEY") or "").strip()


def env_model_for(provider: str) -> str:
    if provider == "openai":
        return (os.getenv("OPENAI_MODEL") or "gpt-4o-mini").strip()
    if provider == "anthropic":
        return (os.getenv("ANTHROPIC_MODEL") or "claude-3-5-haiku-latest").strip()
    return (os.getenv("GEMINI_MODEL") or "gemini-2.0-flash").strip()


def resolve_llm(
    provider: str | None = None,
    api_key: str | None = None,
    model: str | None = None,
) -> tuple[str, str, str] | None:
    """Return (provider, api_key, model) or None when not configured."""
    chosen = resolve_provider(provider)
    key = (api_key or env_key_for(chosen) or "").strip()
    allowed = PROVIDER_MODELS[chosen]
    selected = (model or env_model_for(chosen)).strip()
    if selected not in allowed:
        selected = next(iter(allowed))
    if not key or selected not in allowed:
        return None
    return chosen, key, selected


def resolve_gemini(api_key: str | None = None, model: str | None = None) -> tuple[str, str] | None:
    resolved = resolve_llm("gemini", api_key, model)
    if not resolved:
        return None
    _, key, chosen = resolved
    return key, chosen


def gemini_configured(api_key: str | None = None, model: str | None = None) -> bool:
    return resolve_gemini(api_key, model) is not None


def llm_configured(
    provider: str | None = None,
    api_key: str | None = None,
    model: str | None = None,
) -> bool:
    return resolve_llm(provider, api_key, model) is not None


def service_token() -> str:
    return os.getenv("AI_SERVICE_TOKEN", "")
