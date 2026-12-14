"""Model-facing schemas. Runtime identities and budget are never model arguments."""
from typing import Annotated, Literal
from uuid import UUID

from langchain_core.utils.function_calling import convert_to_openai_function
from pydantic import BaseModel, ConfigDict, Field, StringConstraints

Text = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=50000)]
Path = Annotated[str, StringConstraints(pattern=r"^/(?:[a-zA-Z]+)(?:/[0-9]+)?$", max_length=255)]


class Requirement(BaseModel):
    category: Literal["required", "responsibility", "preferred", "unclear"]
    quote: Text
    needsReview: bool = False


class Analysis(BaseModel):
    languageHint: Literal["zh-CN", "en", "ask"]
    requirements: list[Requirement] = Field(max_length=100)


class Match(BaseModel):
    requirementId: UUID
    factRevisionId: UUID
    fieldPaths: list[Path] = Field(min_length=1, max_length=100)
    explanation: Text


class Gap(BaseModel):
    requirementId: UUID
    reason: Text


class Findings(BaseModel):
    evidence: list[Match] = Field(max_length=100)
    gaps: list[Gap] = Field(max_length=100)


class Reference(BaseModel):
    factRevisionId: UUID
    fieldPaths: list[Path] = Field(min_length=1, max_length=100)


class Section(BaseModel):
    title: Text | None = None
    text: Text
    refs: list[Reference] = Field(min_length=1, max_length=100)


class Missing(BaseModel):
    requirementId: UUID | None = None
    reason: Text


class Initial(BaseModel):
    sections: list[Section] = Field(min_length=1, max_length=100)
    missing: list[Missing] = Field(max_length=100)


class Search(BaseModel):
    """按岗位要求在授权经历中查询 1 至 5 个关键词，返回匹配片段。"""
    model_config = ConfigDict(extra="forbid", title="search_confirmed_experiences")
    keywords: list[Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=60)]] = Field(
        min_length=1, max_length=5)
    requirementId: UUID
    limit: int = Field(default=5, ge=1, le=10)


class Detail(BaseModel):
    """根据检索命中的经历和修订 ID 核实详情，可按 JSON Pointer 限定字段。"""
    model_config = ConfigDict(extra="forbid", title="read_confirmed_experience")
    experienceId: UUID
    revisionId: UUID
    fieldPaths: list[Path] = Field(default_factory=list, min_length=1, max_length=10)


TOOLS = [convert_to_openai_function(cls) for cls in (Search, Detail)]
ARGUMENTS = {tool["name"]: cls for tool, cls in zip(TOOLS, (Search, Detail))}
