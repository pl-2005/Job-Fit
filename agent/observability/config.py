"""Only Agent infrastructure settings belong here. Never resolve a provider key."""
import logging
import os
from dataclasses import dataclass, field
from urllib.parse import urlsplit
from uuid import UUID

from langsmith import Client


@dataclass(frozen=True)
class Settings:
    project: str
    endpoint: str
    key: str = field(repr=False)
    workspace: str | None = None
    level: str = "metadata"

    @classmethod
    def read(cls):
        if os.getenv("LANGSMITH_TRACING", "").lower() != "true":
            return None
        try:
            key = os.getenv("LANGSMITH_API_KEY", "").strip()
            project = os.getenv("LANGSMITH_PROJECT", "job-fit-dev").strip()
            endpoint = os.getenv("LANGSMITH_ENDPOINT", "https://api.smith.langchain.com").strip().rstrip("/")
            url = urlsplit(endpoint)
            local = url.scheme == "http" and url.hostname in ("localhost", "127.0.0.1", "::1")
            if (not key or not project or not url.hostname or url.username is not None
                    or url.port == 0 or chr(92) in endpoint or any(c.isspace() for c in endpoint)
                    or url.query or url.fragment or (url.scheme != "https" and not local)):
                raise ValueError
            workspace = os.getenv("LANGSMITH_WORKSPACE_ID", "").strip()
            level = os.getenv("LANGSMITH_TRACE_LEVEL", "metadata").strip().lower()
            if level not in ("metadata", "sanitized", "full"):
                logging.getLogger(__name__).warning("Unknown trace level, falling back to metadata")
                level = "metadata"
            return cls(project, endpoint, key, str(UUID(workspace)) if workspace else None, level)
        except ValueError:
            logging.getLogger(__name__).warning("LangSmith disabled: check key, project, endpoint and workspace")
            return None

    def client(self):
        return Client(api_url=self.endpoint, api_key=self.key, workspace_id=self.workspace,
                      auto_batch_tracing=False, timeout_ms=2500, omit_traced_runtime_info=True,
                      hide_inputs=self.level == "metadata", hide_outputs=self.level == "metadata",
                      hide_metadata=False, tracing_mode="langsmith")
