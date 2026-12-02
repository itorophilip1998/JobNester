from pydantic import BaseModel, Field

from app.schemas.common import AiCreds


class ResumeRun(BaseModel):
    text: str = Field(default="", max_length=5000)
    bold: bool = False


class ResumeSection(BaseModel):
    id: str = Field(default="section", max_length=200)
    heading: str = Field(default="", max_length=200)
    lines: list[list[ResumeRun]] = Field(default_factory=list, max_length=400)


class StructuredResume(BaseModel):
    title: str = Field(default="Resume", max_length=200)
    sections: list[ResumeSection] = Field(default_factory=list, max_length=40)


class EnrichRequest(AiCreds):
    resume: StructuredResume
    jdText: str = Field(min_length=40, max_length=50000)
    boldTerms: list[str] = Field(default_factory=list, max_length=40)
    notes: str = Field(default="", max_length=2000)
    useAi: bool = True
    sourceGrounded: bool = False


class EnrichResponse(StructuredResume):
    changed: list[str] = Field(default_factory=list)
    method: str = "structure-preserved"
    boldTerms: list[str] = Field(default_factory=list)
    atsKeywords: list[str] = Field(default_factory=list)


class EditChatRequest(AiCreds):
    resume: StructuredResume
    message: str = Field(min_length=2, max_length=4000)
    jdText: str = Field(default="", max_length=50000)
    useAi: bool = True


class EditChatResponse(StructuredResume):
    reply: str = Field(default="Updated the resume.")
    method: str = "ai-edited"
