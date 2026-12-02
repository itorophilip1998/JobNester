from fastapi import APIRouter, Depends

from app.deps import authorize
from app.schemas import GenerateRequest, ResumeResponse
from app.schemas.studio import (
    EditChatRequest,
    EditChatResponse,
    EnrichRequest,
    EnrichResponse,
)
from app.services.resume_compose import generate_resume
from app.services.resume_edit_chat import edit_resume_chat
from app.services.resume_enrich import enrich_resume

router = APIRouter(prefix="/v1/resumes", tags=["resumes"])


@router.post("/generate", dependencies=[Depends(authorize)], response_model=ResumeResponse)
async def generate(data: GenerateRequest):
    return await generate_resume(data)


@router.post("/enrich", dependencies=[Depends(authorize)], response_model=EnrichResponse)
async def enrich(data: EnrichRequest):
    result = await enrich_resume(data.model_dump())
    return EnrichResponse(**result)


@router.post("/edit-chat", dependencies=[Depends(authorize)], response_model=EditChatResponse)
async def edit_chat(data: EditChatRequest):
    result = await edit_resume_chat(data.model_dump())
    return EditChatResponse(**result)
