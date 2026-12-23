"""One buffered native trace per business attempt, with explicit spans for HTTP adapters."""
import logging
import traceback
from contextlib import asynccontextmanager, contextmanager, nullcontext
from contextvars import ContextVar
from datetime import UTC, datetime
from uuid import uuid4

import httpx
from langsmith import get_current_run_tree, tracing_context

from .config import Settings
from .exporter import Exporter
from .native import TraceBuffer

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


def invoke_graph(graph, state):
    # Standalone replay and tests must never inherit an unfiltered default SDK client.
    with nullcontext() if _current.get() else tracing_context(enabled=False):
        return graph.compile().invoke(state)


def capture(field, data):
    current = _current.get()
    if current and current[0].privacy.level != "metadata":
        current[1][field] = data


def protect(key):
    if current := _current.get():
        current[0].privacy.secrets.add(key)


def record_error(error):
    try:
        _record_error(error)
    except Exception:
        log.warning("LangSmith exception details unavailable")


def _record_error(error):
    if current := _current.get():
        buffer, run = current
        run["error"] = failure(error)
        if buffer.privacy.level == "full":
            run["error"] = "".join(traceback.format_exception(error))
            if isinstance(error, httpx.HTTPStatusError):
                run["outputs"]["http_error"] = error.response.text
        elif buffer.privacy.level == "sanitized":
            run["extra"]["metadata"]["error_type"] = type(error).__name__


@contextmanager
def span(name, kind="chain", *, root=False):
    worker = _exporter
    parent = None if root else _current.get()
    if worker is None or (parent is None and not root):
        with tracing_context(enabled=False) if root else nullcontext():
            yield None
        return
    now, ident = datetime.now(UTC), uuid4()
    order = now.strftime("%Y%m%dT%H%M%S%fZ") + str(ident)
    run = dict(id=ident, name=name, run_type=kind, inputs={}, outputs={}, start_time=now,
               trace_id=ident, dotted_order=order, extra={"metadata": {}})
    if root:
        try:
            buffer = TraceBuffer(worker.settings, run)
        except Exception:
            log.warning("LangSmith trace initialization failed")
            with tracing_context(enabled=False):
                yield None
            return
        run["extra"]["metadata"]["trace_level"] = worker.settings.level
        context = tracing_context(enabled=True, parent=buffer.parent, client=buffer)
    else:
        buffer, previous = parent
        tree = get_current_run_tree()
        if tree and previous["id"] == previous["trace_id"]:
            previous = buffer.runs.get(tree.id, previous)
        run.update(parent_run_id=previous["id"], trace_id=previous["trace_id"],
                   dotted_order=previous["dotted_order"] + "." + order)
        buffer.runs[ident] = run
        context = nullcontext()
    token = _current.set((buffer, run))
    try:
        with context:
            yield run
    except Exception as error:
        record_error(error)
        raise
    finally:
        _current.reset(token)
        run["end_time"] = datetime.now(UTC)
        if root:
            try:
                worker.submit(buffer.privacy.prepare(list(buffer.runs.values())))
            except Exception:
                log.warning("LangSmith trace skipped")
            finally:
                buffer.privacy.secrets.clear()
                buffer.runs.clear()


@contextmanager
def tool_span(call):
    with span(call["name"], "tool") as run:
        capture("inputs", call)
        yield run


@contextmanager
def attempt(request):
    with span(request.operation, root=True) as run:
        metadata = {}
        if run:
            metadata = run["extra"]["metadata"]
            metadata.update(task_id=str(request.taskId), unit_id=str(request.unitId),
                            attempt_id=str(request.attemptId), operation=request.operation,
                            continuation=bool(request.continuation))
            capture("inputs", {"input": request.input, "continuation": request.continuation,
                               "materials": [m.model_dump(mode="json") for m in request.materials
                                             if hasattr(m, "model_dump")]})
        yield metadata
        if run and metadata.get("reason") and "error" not in run:
            run["error"] = metadata["reason"]
