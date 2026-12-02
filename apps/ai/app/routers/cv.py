from fastapi import APIRouter, Depends
from pydantic import Field

from app.deps import authorize
from app.schemas.common import AiCreds
from app.services.cv_chat import cv_chat

router = APIRouter(prefix="/v1/cv", dependencies=[Depends(authorize)])


class CvChatRequest(AiCreds):
    cv: dict = Field(default_factory=dict)
    message: str = Field(min_length=1, max_length=4000)
    useAi: bool = True


@router.post("/chat")
async def chat(data: CvChatRequest):
    return await cv_chat(
        data.cv,
        data.message,
        data.useAi,
        api_key=data.apiKey,
        model=data.model,
        provider=data.provider,
    )
