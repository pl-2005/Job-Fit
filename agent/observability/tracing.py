"""Explicit spans instead of serializing graph state, request arguments or exceptions."""
import logging
from contextlib import asynccontextmanager, contextmanager
from contextvars import ContextVar
from datetime import UTC, datetime
from functools import wraps
from uuid import uuid4

import httpx
from langsmith import tracing_context

from .config import Settings
from .exporter import Exporter

log = logging.getLogger(__name__)
_current = ContextVar("jobfit_span", default=None)
_exporter = None


@asynccontextmanager
async def lifespan(app):
    global _exporter
    settings = Settings.read()
    if settings:
        try:
            _exporter = Exporter(settings)
        except Exception:
            log.warning("LangSmith worker could not start")
    try:
        yield
    finally:
        worker, _exporter = _exporter, None
        if worker:
            worker.close()


def failure(error):
    if isinstance(error, httpx.HTTPStatusError):
        return "http_" + str(error.response.status_code)
    if isinstance(error, httpx.TransportError):
        return "transport"
    if isinstance(error, ValueError):
        return "invalid_data"
    return "execution_failed"


@contextmanager
def span(name, kind="chain", *, root=False):
    worker = _exporter
    parent = None if root else _current.get()
    if worker is None or (parent is None and not root):
        yield None
        return
    runs = parent[0] if parent else []
    now, ident = datetime.now(UTC), uuid4()
    order = now.strftime("%Y%m%dT%H%M%S%fZ") + str(ident)
    run = dict(id=ident, name=name, run_type=kind, inputs={}, outputs={}, start_time=now,
               trace_id=ident, dotted_order=order, extra={"metadata": {}})
    if parent:
        previous = parent[1]
        run.update(parent_run_id=previous["id"], trace_id=previous["trace_id"],
                   dotted_order=previous["dotted_order"] + "." + order)
    runs.append(run)
    token = _current.set((runs, run))
    try:
        yield run
    except Exception as error:
        run["error"] = failure(error)
        raise
    finally:
        _current.reset(token)
        run["end_time"] = datetime.now(UTC)
        if root:
            try:
                worker.submit(runs)
            except Exception:
                log.warning("LangSmith trace skipped")


@contextmanager
def attempt(request):
    # LANGSMITH_TRACING also enables LangChain callbacks. Never let them capture raw state.
    with tracing_context(enabled=False), span(request.operation, root=True) as run:
        metadata = {}
        if run:
            metadata = run["extra"]["metadata"]
            metadata.update(task_id=str(request.taskId), unit_id=str(request.unitId),
                            attempt_id=str(request.attemptId), operation=request.operation,
                            continuation=bool(request.continuation))
        yield metadata
        if run and metadata.get("reason"):
            run["error"] = metadata["reason"]


def node(fn):
    """Instrument the named LangGraph step, keeping its original signature and name."""
    @wraps(fn)
    def invoke(state):
        with span(fn.__name__):
            return fn(state)
    return invoke
