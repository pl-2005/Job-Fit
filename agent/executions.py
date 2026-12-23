"""Shared execution transport. Credentials and model payloads stay out of RPC logs."""
import hashlib
import json
import logging
import traceback
from datetime import datetime, timezone
from functools import lru_cache
from typing import Literal
from uuid import UUID, uuid4

import httpx
import psycopg
from psycopg.types.json import Jsonb
from fastapi import APIRouter, BackgroundTasks, HTTPException, Response
from pydantic import BaseModel, Field

if __package__:
    from .observability import attempt, capture, record_error, span
    from . import import_tasks, interview, live, business_context
    from .resume_agent import run_resume
    from .config import agent_config
    from .model_settings import protocols, registry
else:
    from observability import attempt, capture, record_error, span
    import import_tasks, interview, live, business_context
    from resume_agent import run_resume
    from config import agent_config
    from model_settings import protocols, registry

config = agent_config()


router = APIRouter(prefix="/internal/v1/agent")
Purpose = Literal["import_extract", "ocr", "job_analyze", "evidence_lookup", "resume_generate",
                  "global_chat", "resume_revise", "chat_compress", "pdf_adjust", "interview_text", "interview_media"]


class Material(BaseModel):
    refId: UUID
    kind: str
    locator: dict = Field(default_factory=dict)
    mimeType: str | None = None
    sha256: str
    byteSize: int


class Submit(BaseModel):
    input: dict
    continuation: dict | None = None
    taskId: UUID
    unitId: UUID
    attemptId: UUID
    confirmationId: UUID
    operation: Purpose
    route: dict
    inputHash: str
    materials: list[Material] = Field(min_length=1, max_length=10000)


@router.get("/routes/{purpose}")
def route(purpose: Purpose):
    return registry.resolve(purpose)


@router.get("/live/{task}")
async def live_updates(task: UUID, after: int = 0):
    return live.updates(task, after)


def database():
    return psycopg.connect(host=config["DB_HOST"], port=config["DB_PORT"],
        dbname=config["AGENT_DB"], user=config["AGENT_USER"], password=config["AGENT_PASSWORD"],
        connect_timeout=4)


@lru_cache(maxsize=1)
def initialize():
    # Retain the original table name so existing attempts remain queryable.
    with database() as db:
        db.execute("select pg_advisory_xact_lock(7802401)")
        db.execute("""create table if not exists import_execution(
            id uuid primary key, snapshot jsonb not null, created_at timestamptz not null default now())""")
        db.execute("alter table import_execution add column if not exists cleared boolean not null default false")
        db.execute("alter table import_execution add column if not exists request_hash text")
        db.execute("alter table import_execution add column if not exists checkpoint jsonb")


def load(attempt: UUID):
    initialize()
    with database() as db:
        row = db.execute("select snapshot from import_execution where id=%s", (attempt,)).fetchone()
        if not row:
            raise HTTPException(404)
        return row[0]


def save(request, phase, output=None, code=None):
    """保存执行阶段和可选结果，材料和连接信息留在运行上下文中。"""
    snapshot = request.model_dump(mode="json", include={"taskId", "unitId", "attemptId", "operation", "inputHash"})
    snapshot.update(phase=phase, seq="2" if phase == "running" else "3",
                    updatedAt=datetime.now(timezone.utc).isoformat(), nextStepCursor=None)
    if output is not None:
        snapshot["output"] = dict(kind=request.operation, result=output)
    checkpoint = None
    if code:
        snapshot["error"] = dict(code=code, message="Model execution failed", retryable=False, traceId=str(uuid4()))
    if request.operation == "evidence_lookup" and output:
        remaining = {g["requirementId"] for g in output["gaps"]}
        if request.continuation:
            with database() as db:
                prior = db.execute("select checkpoint from import_execution where id=%s",
                                   (request.continuation["priorAttemptId"],)).fetchone()[0]
            remaining.update(set(prior["remaining"]) - set(request.input["params"]["requirements"]))
        checkpoint = dict(id=str(uuid4()), remaining=sorted(remaining),
                          taskId=str(request.taskId), unitId=str(request.unitId))
    if checkpoint and checkpoint["remaining"]:
        snapshot["phase"] = "awaiting_input"
        reason = "budget_exhausted" if output["stopReason"] == "budget_exhausted" else "needs_user"
        snapshot["pause"] = dict(reason=reason, checkpointId=checkpoint["id"],
            questions=[dict(id=str(uuid4()), prompt=g["reason"], requirementIds=[g["requirementId"]])
                       for g in output["gaps"]])
    with database() as db:
        db.execute("update import_execution set snapshot=%s,checkpoint=%s where id=%s and not cleared",
                   (Jsonb(snapshot),Jsonb(checkpoint) if checkpoint else None,request.attemptId))
    return snapshot["phase"]


class CapacityError(ValueError):
    pass


class ModelConnectionError(Exception):
    """The first model request could not establish a connection."""


class ModelGatewayError(Exception):
    """The model gateway returned a temporary service error."""


class Execution:
    """各用途共用材料读取、路由校验与发送授权。"""
    def __init__(self, request: Submit, client: httpx.Client):
        self.request = request
        self.preview = live.Preview(request)
        self.model_called = False
        self.context = None
        self.client = client
        self.url = config["BUSINESS_URL"].rstrip("/") + "/internal/v1/business/executions/" + str(request.attemptId)
        self.query = {"confirmationId": str(request.confirmationId)}
        self.target = route(request.operation)
        if self.target != request.route:
            raise ValueError("route changed")
        self.limit = None if request.operation in ("ocr","import_extract") else registry.input_limit(self.target["modelId"])

        if request.operation in business_context.DEFAULTS and getattr(request, "input", None):
            self.context = business_context.Context(self)

    @span("read_material", "retriever")
    def read(self, material):
        """读取授权材料，并用确认时的大小和 SHA-256 摘要校验内容。"""
        capture("inputs", {"kind": material.kind, "refId": str(material.refId)})
        result = self.client.get(self.url + "/materials/" + str(material.refId),
                                 params=self.query).raise_for_status().content
        if len(result) != material.byteSize or hashlib.sha256(result).hexdigest() != material.sha256:
            raise ValueError("material changed")
        capture("outputs", {"content": result})
        return result

    def public_models(self):
        return business_context.public_models(registry)

    def send(self, instructions, text="", **options):
        if self.context is not None:
            return self.context.send(instructions, text, options)
        return self.generate(instructions, text, **options)

    def generate(self, instructions, text="", **options):
        """发送前向业务服务复核授权，并按确认的路由解析供应商密钥。"""
        if self.limit and (not options.get("image") or self.request.operation == "pdf_adjust"):
            # Conservative UTF-8 upper bound when the provider has no local tokenizer.
            payload = instructions + text + json.dumps(options.get("tool", []), ensure_ascii=False)
            if len(payload.encode()) + 128 > self.limit:
                raise CapacityError("input exceeds configured capacity")
        params = dict(self.query, inputHash=self.request.inputHash)
        current = self.client.get(self.url + "/send-authorization",
                                  params=params).raise_for_status().json()
        if current != dict(params, route=self.target):
            raise ValueError("authorization changed")
        key = registry.resolve(self.request.operation, self.target)
        if not options.get("image") and self.request.operation not in ("evidence_lookup", "chat_compress", "ocr"):
            self.preview.start()
            options["on_delta"] = self.preview.delta
        first_call = not self.model_called
        self.model_called = True
        try:
            return protocols.generate(self.client, self.target, key, instructions, text, timeout=90, **options)
        except httpx.HTTPStatusError as error:
            if error.response.status_code in (502, 503, 504, 522):
                raise ModelGatewayError(error.response.status_code) from error
            raise
        except (httpx.ConnectError, httpx.ConnectTimeout, httpx.PoolTimeout) as error:
            # Earlier calls in a multi-step attempt may already have been billed.
            if first_call:
                raise ModelConnectionError from error
            raise


def run(request):
    """执行一次已接收的尝试，传输异常时保留结果未知的状态。"""
    try:
        with attempt(request) as metadata:
            execute(request, metadata)
    finally:
        live.discard(request.attemptId)


def execute(request, metadata):
    try:
        save(request, "running")
        with httpx.Client(timeout=90, trust_env=False, follow_redirects=False) as client:
            execution = Execution(request,client)
            if request.operation == "ocr":
                output = import_tasks.ocr(execution)
            elif request.operation == "import_extract":
                output = import_tasks.extract(execution)
            elif request.operation.startswith("interview_"):
                output = interview.analyze(execution)
            else:
                output = run_resume(execution)
        capture("outputs", {"result": output})
        metadata["phase"] = save(request, "completed", output)
    except ModelConnectionError as error:
        record_error(error)
        metadata.update(phase="failed", reason="MODEL_CONNECTION_FAILED")
        logging.getLogger(__name__).warning("Execution %s %s: model connection failed (%s)",
            request.operation, request.attemptId, type(error.__cause__).__name__)
        save(request, "failed", code="MODEL_CONNECTION_FAILED")
    except ModelGatewayError as error:
        record_error(error)
        metadata.update(phase="failed", reason="MODEL_GATEWAY_UNAVAILABLE")
        logging.getLogger(__name__).warning("Execution %s %s: model gateway returned HTTP %s",
            request.operation, request.attemptId, error.args[0])
        save(request, "failed", code="MODEL_GATEWAY_UNAVAILABLE")
    except httpx.TransportError as error:
        record_error(error)
        logging.getLogger(__name__).warning("Execution %s %s: transport error (%s)",
            request.operation, request.attemptId, type(error).__name__)
        metadata["phase"] = "unknown"
        metadata["reason"] = "transport"
        save(request, "unknown")
    except CapacityError as error:
        record_error(error)
        metadata.update(phase="failed", reason="INPUT_TOO_LARGE")
        save(request, "failed", code="INPUT_TOO_LARGE")
    except Exception as error:
        record_error(error)
        metadata.update(phase="failed", reason="execution_failed")
        frame = traceback.extract_tb(error.__traceback__)[-1]
        logging.getLogger(__name__).warning("Execution %s failed: %s at %s:%s, status=%s",
            request.operation, type(error).__name__, frame.name, frame.lineno,
            error.response.status_code if isinstance(error, httpx.HTTPStatusError) else None)
        save(request, "failed")


@router.post("/executions",status_code=202)
def submit(request: Submit, background: BackgroundTasks):
    initialize()
    snapshot = request.model_dump(mode="json",include={"taskId","unitId","attemptId","operation","inputHash"})
    snapshot.update(phase="accepted",seq="1",updatedAt=datetime.now(timezone.utc).isoformat(),nextStepCursor=None)
    with database() as db:
        if request.continuation:
            prior = db.execute("select checkpoint from import_execution where id=%s",
                               (request.continuation.get("priorAttemptId"),)).fetchone()
            checkpoint = prior[0] if prior else None
            if (not checkpoint or request.operation != "evidence_lookup"
                    or checkpoint["id"] != request.continuation.get("checkpointId")
                    or checkpoint["unitId"] != str(request.unitId) or checkpoint["taskId"] != str(request.taskId)
                    or not set(request.input["params"]["requirements"]).issubset(checkpoint["remaining"])):
                raise HTTPException(409)
        db.execute("""update import_execution set snapshot=snapshot-'output'-'pause'
            where created_at<now()-interval '24 hours' and snapshot ? 'output'""")
        digest = hashlib.sha256(json.dumps(request.model_dump(mode="json"), sort_keys=True).encode()).hexdigest()
        new = db.execute("""insert into import_execution(id,snapshot,request_hash) values(%s,%s,%s)
            on conflict do nothing""", (request.attemptId,Jsonb(snapshot),digest)).rowcount
        if not new:
            existing = db.execute("select request_hash,cleared from import_execution where id=%s",
                                  (request.attemptId,)).fetchone()
            if existing != (digest, False):
                raise HTTPException(409)
    if not new:
        prior = load(request.attemptId)
        if request.inputHash != prior["inputHash"]:
            raise HTTPException(409)
        return prior
    background.add_task(run,request)
    return snapshot


@router.get("/executions/{attempt}")
def poll(attempt: UUID):
    return load(attempt)


@router.delete("/executions/{attempt}/payload")
def cleanup(attempt: UUID):
    live.discard(attempt)
    initialize()
    with database() as db:
        db.execute("update import_execution set snapshot=snapshot-'output'-'pause',cleared=true where id=%s",(attempt,))
    return Response(status_code=204)
