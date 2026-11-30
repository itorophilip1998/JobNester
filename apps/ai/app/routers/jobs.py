from fastapi import APIRouter, Depends
from pydantic import BaseModel, Field

from app.deps import authorize
from app.services.job_fit import job_fit
from app.services.search_intent import search_intent

router = APIRouter(prefix="/v1/jobs", dependencies=[Depends(authorize)])


class JobFitRequest(BaseModel):
    cvText: str = Field(min_length=20, max_length=100000)
    job: dict
    useAi: bool = True


class SearchIntentRequest(BaseModel):
    prompt: str = Field(default="", max_length=4000)
    title: str = Field(default="Full Stack Engineer", max_length=200)
    workplace: str = Field(default="remote", max_length=20)
    useAi: bool = True


@router.post("/fit")
async def fit(data: JobFitRequest):
    return await job_fit(data.cvText, data.job, data.useAi)


@router.post("/search-intent")
async def intent(data: SearchIntentRequest):
    return await search_intent(data.prompt, data.title, data.workplace, data.useAi)
