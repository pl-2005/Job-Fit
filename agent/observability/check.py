"""Verify a synthetic JD graph, the custom protocol adapter and remote ingestion."""
import asyncio
import json
from contextlib import closing
from types import SimpleNamespace

import httpx

from model_settings import protocols
from resume_agent import run_resume
from .config import Settings
from .tracing import capture, lifespan, span


def emit():
    request = SimpleNamespace(operation="job_analyze", input={"kind": "job_analyze", "params": {}},
                              materials=[SimpleNamespace(kind="jd")])
    target = dict(protocol="openai_responses", upstreamModelId="jobfit-synthetic", endpoint="https://mock.invalid")
    response = {"output": [{"content": [{"type": "output_text", "text": json.dumps({
        "languageHint": "en", "requirements": [{"quote": "Python", "category": "required"}]})}]}],
        "usage": {"input_tokens": 2, "output_tokens": 1}}

    def send(instructions, text, **options):
        with httpx.Client(transport=httpx.MockTransport(lambda req: httpx.Response(200, json=response))) as client:
            return protocols.generate(client, target, "synthetic-local-key", instructions, text, **options)

    with span("jobfit_smoke", root=True) as root:
        if root is None:
            raise RuntimeError("exporter disabled")
        capture("inputs", {"request": request.input, "jd": "Required: Python."})
        result = run_resume(SimpleNamespace(request=request, read=lambda ref: b"Required: Python.", send=send))
        capture("outputs", result)
    return str(root["id"])


async def verify(client, project, trace, level):
    runs = [r async for r in client.runs.query(
        project_ids=[str(project.id)], trace_id=trace, page_size=5,
        selects=["ID", "NAME", "PARENT_RUN_IDS", "STATUS", "INPUTS", "OUTPUTS", "TOTAL_TOKENS"])]
    by_name = {r.name: r for r in runs}
    if len(runs) != 5 or set(by_name) != {"jobfit_smoke", "LangGraph", "analyze", "openai_responses", "validate_result"}:
        return False
    node, llm = by_name["analyze"], by_name["openai_responses"]
    graph = by_name["LangGraph"]
    validation = by_name["validate_result"]
    tree = (graph.parent_run_ids == [trace] and node.parent_run_ids == [trace, graph.id]
            and llm.parent_run_ids == validation.parent_run_ids == [trace, graph.id, node.id])
    if not tree or llm.total_tokens != 3 or any((r.status or "").lower() != "success" for r in runs):
        return False
    if level == "metadata":
        return all(not r.inputs and not r.outputs for r in runs)
    if not all(r.inputs and r.outputs for r in runs if r is not validation) or not validation.outputs:
        return False
    return all(("Python" in json.dumps(data)) == (level == "full")
               for data in (node.inputs, node.outputs, llm.inputs, llm.outputs))


async def main():
    settings = Settings.read()
    if not settings:
        raise SystemExit("LangSmith disabled or misconfigured.")
    async with lifespan(None):
        trace = emit()
        print("Synthetic trace", trace)
        with closing(settings.client()) as client:
            for delay in (2, 3, 5, 8):
                await asyncio.sleep(delay)
                if client.has_project(project_name=settings.project):
                    project = client.read_project(project_name=settings.project)
                    if await verify(client, project, trace, settings.level):
                        print(f"Verified native graph, {settings.level} payloads and 3 synthetic tokens.")
                        return
        raise SystemExit("Could not verify the trace. Check project, ingestion and read permissions.")


if __name__ == "__main__":
    try:
        asyncio.run(main())
    except Exception as error:
        raise SystemExit(f"LangSmith check failed ({type(error).__name__}). Check region, workspace and key.") from None
