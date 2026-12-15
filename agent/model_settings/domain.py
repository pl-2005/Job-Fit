from typing import Annotated, Literal
from urllib.parse import urlsplit
from uuid import UUID

from pydantic import BaseModel, ConfigDict, Field, SecretStr, field_validator

Protocol = Literal["openai_responses", "openai_chat_completions", "anthropic_messages"]
Capability = Literal["text", "structured_output", "tool_calling", "ocr", "audio", "video"]
Name = Annotated[str, Field(min_length=1, max_length=120)]
Key = Annotated[SecretStr, Field(min_length=1, max_length=4096)]
TEXT = ["text", "structured_output"]
REQUIRES = {
    "import_extract": TEXT, "ocr": ["ocr"], "job_analyze": TEXT,
    "evidence_lookup": [*TEXT, "tool_calling"], "resume_generate": TEXT,
    "global_chat": TEXT, "resume_revise": TEXT, "chat_compress": ["text"], "chat_recall": TEXT,
    "pdf_adjust": TEXT, "interview_text": TEXT, "interview_media": ["audio", "video"],
}
DEFAULTS = {"default_text": TEXT, "default_multimodal": ["ocr"]}


class Input(BaseModel):
    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)


class Connection(Input):
    """描述供应商连接参数，对 API 地址执行统一校验和规范化。"""
    name: Name
    endpoint: str = Field(max_length=2048)
    protocol: Protocol
    apiKey: Key | None = None

    @field_validator("endpoint")
    @classmethod
    def endpoint_url(cls, value: str) -> str:
        value = value.rstrip("/")
        url = urlsplit(value)
        local = url.scheme == "http" and url.hostname in ("localhost", "127.0.0.1", "::1")
        if (not url.hostname or url.username is not None or url.query or url.fragment
                or (url.scheme != "https" and not local) or url.port == 0
                or chr(92) in value or any(c.isspace() for c in value)):
            raise ValueError("Invalid API base URL")
        return value


class Provider(Connection):
    id: UUID


class ProviderCheck(Input):
    providerId: UUID | None = None
    name: Name | None = None
    endpoint: str | None = None
    protocol: Protocol | None = None
    apiKey: Key | None = None


class ModelInput(Input):
    providerId: UUID
    upstreamModelId: str = Field(min_length=1, max_length=200)
    maxInputTokens: int | None = Field(default=None, ge=1, le=2147483647)
    label: Name | None = None


class Model(ModelInput):
    id: UUID
    label: Name
    validationIds: list[UUID] = Field(default_factory=list, max_length=100)


class ModelCheck(Input):
    model: ModelInput
    provider: Provider | Connection | None = None
    capabilities: list[Capability] = Field(min_length=1, max_length=6)


class Binding(Input):
    purpose: str
    modelId: UUID


class Enable(Input):
    """描述拟启用的完整配置及客户端编辑所基于的生效版本。"""
    expectedActiveRevision: int | None = Field(ge=1)
    providers: list[Provider] = Field(max_length=100)
    models: list[Model] = Field(max_length=100)
    bindings: list[Binding] = Field(max_length=100)


class SettingsError(Exception):
    def __init__(self, message: str, status: int = 422, code: str = "MODEL_SETTINGS_INVALID"):
        super().__init__(message)
        self.code = code
        self.status = status
