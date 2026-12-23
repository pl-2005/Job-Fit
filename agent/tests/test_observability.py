"""No external services, DB or provider credentials required."""
import json
import os
import unittest
from concurrent.futures import ThreadPoolExecutor
from contextlib import contextmanager
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from threading import Thread
from types import SimpleNamespace
from unittest.mock import patch
from uuid import uuid4

import httpx
from fastapi.testclient import TestClient

import executions
from main import app
from model_settings import protocols
from observability import attempt, tracing
from observability.config import Settings
from observability.usage import normalize
from resume_agent import run_resume


@contextmanager
def collector(status=200, level="metadata"):
    records = []

    class Handler(BaseHTTPRequestHandler):
        def log_message(self, *args):
            pass

        def do_POST(self):
            body = self.rfile.read(int(self.headers["Content-Length"]))
            records.append((self.path, self.headers.get("x-api-key"), json.loads(body)))
            self.send_response(status)
            self.end_headers()
            self.wfile.write(b"{}")

    with ThreadingHTTPServer(("127.0.0.1", 0), Handler) as server:
        thread = Thread(target=server.serve_forever, daemon=True)
        thread.start()
        try:
            with patch.dict(os.environ, {"LANGSMITH_TRACING": "true", "LANGSMITH_TRACE_LEVEL":level, "LANGSMITH_PROJECT": "test",
                            "LANGSMITH_API_KEY": "test-key", "LANGSMITH_WORKSPACE_ID": "",
                            "LANGSMITH_ENDPOINT": f"http://127.0.0.1:{server.server_port}"}):
                with TestClient(app):
                    yield records
        finally:
            server.shutdown()
            thread.join()


def request(kind="job_analyze"):
    return SimpleNamespace(operation=kind, taskId=uuid4(), unitId=uuid4(), attemptId=uuid4(),
                           input={"kind": kind, "params": {"roundId": str(uuid4())}},
                           materials=[SimpleNamespace(kind="jd")], continuation=None)


def generate(protocol, response):
    target = dict(protocol=protocol, upstreamModelId="example-1", endpoint="https://private.invalid")
    with httpx.Client(transport=httpx.MockTransport(lambda req: httpx.Response(200, json=response))) as client:
        return protocols.generate(client, target, "private-key", "private-instructions", "private-body")


class TracingTest(unittest.TestCase):
    def test_default_and_invalid(self):
        with patch.dict(os.environ, {}, clear=True):
            self.assertIsNone(Settings.read())
            os.environ["LANGSMITH_TRACING"] = "true"
            with TestClient(app):
                self.assertIsNone(tracing._exporter)
            os.environ.update(LANGSMITH_API_KEY="private-key", LANGSMITH_ENDPOINT="http://remote.invalid")
            self.assertIsNone(Settings.read())

    def test_graph_and_llm_wire(self):
        req = request()
        def send(*args, **kwargs):
            return generate("openai_chat_completions", {
                "choices": [{"message": {"content": json.dumps(dict(languageHint="en",
                    requirements=[dict(category="required", quote="private-jd")]))}}],
                "usage": {"prompt_tokens": 20, "completion_tokens": 5, "private-key": 4}})
        with collector() as records, attempt(req):
            result = run_resume(SimpleNamespace(request=req, read=lambda ref: b"private-jd", send=send))
            self.assertEqual(result["requirements"][0]["quote"], "private-jd")
        self.assertNotIn("private", json.dumps(records))
        self.assertEqual([(p,k) for p,k,_ in records], [("/runs","test-key")]*5)
        root, graph, node, llm, validation = [r for _,_,r in records]
        self.assertEqual(root["session_name"], "test")
        self.assertEqual(root["extra"]["metadata"]["task_id"], str(req.taskId))
        self.assertEqual(node["name"], "analyze")
        self.assertEqual(graph["name"], "LangGraph")
        self.assertEqual(graph["parent_run_id"], root["id"])
        self.assertEqual(node["parent_run_id"], graph["id"])
        self.assertEqual(node["extra"]["metadata"]["langgraph_step"], 1)
        self.assertEqual(llm["parent_run_id"], node["id"])
        self.assertEqual(validation["name"], "validate_result")
        self.assertEqual(validation["parent_run_id"], node["id"])
        self.assertEqual(llm["trace_id"], root["id"])
        self.assertTrue(llm["dotted_order"].startswith(node["dotted_order"]+"."))
        self.assertEqual(llm["inputs"], {})
        self.assertEqual(llm["outputs"], {})
        self.assertEqual(llm["extra"]["metadata"]["usage_metadata"]["total_tokens"], 25)

    def test_paused_and_unknown_are_distinct(self):
        req = request("evidence_lookup")
        with (collector() as records, patch.object(executions, "Execution"),
              patch.object(executions, "save", return_value="awaiting_input"),
              patch.object(executions, "run_resume", side_effect=[{}, httpx.ReadTimeout("private")])):
            executions.run(req)
            req.continuation = {"private": "private"}
            req.attemptId = uuid4()
            executions.run(req)
        self.assertNotIn("private", json.dumps(records))
        first, retry = [r for _, _, r in records]
        self.assertNotIn("error", first)
        self.assertEqual(first["extra"]["metadata"]["phase"], "awaiting_input")
        self.assertEqual(retry["extra"]["metadata"]["phase"], "unknown")
        self.assertEqual(retry["error"], "transport")
        self.assertTrue(retry["extra"]["metadata"]["continuation"])

    def test_tool(self):
        req = request("evidence_lookup")
        req.materials[0].kind = "summary"
        rid = str(uuid4())
        calls = iter([("search_confirmed_experiences", {"keywords":["private-term"], "requirementId":rid}),
                      '{"evidence":[],"gaps":[]}'])
        def respond(message):
            return httpx.Response(200, json=dict(callId=json.loads(message.content)["callId"],
                                                remaining=2, data="private-result"))
        with collector() as records, attempt(req), httpx.Client(transport=httpx.MockTransport(respond)) as client:
            req.confirmationId = uuid4()
            result = run_resume(SimpleNamespace(request=req, client=client, url="http://private.invalid",
                read=lambda ref: json.dumps([{"id":rid}]).encode(), send=lambda *a, **kw: next(calls)))
            self.assertEqual(len(result["gaps"]), 1)
        self.assertNotIn("private", json.dumps(records))
        tool, = [r for _,_,r in records if r["run_type"] == "tool"]
        lookup, = [r for _,_,r in records if r["name"] == "lookup"]
        self.assertEqual(tool["parent_run_id"], lookup["id"])
        self.assertEqual(sum(r["name"] == "decide" for _,_,r in records), 2)
        self.assertEqual(tool["inputs"], {})

    def test_concurrent_usage_and_errors(self):
        def job(index):
            with attempt(request("ocr")):
                if index == 0:
                    return generate("anthropic_messages", dict(content=[dict(type="text",text="private-output")],
                        usage=dict(input_tokens=10, output_tokens=2, cache_read_input_tokens=8)))
                return generate("openai_responses",dict(output=[], usage=dict(input_tokens=10,output_tokens=1)))
        with collector() as records, ThreadPoolExecutor(2) as pool:
            self.assertEqual(list(pool.map(job, range(2))), ["private-output", ""])
            with self.assertRaises(ValueError), attempt(request()):
                raise ValueError("private-error")
        self.assertNotIn("private", json.dumps(records))
        self.assertEqual(len({r["trace_id"] for _,_,r in records}),3)
        self.assertEqual(sorted(r["extra"]["metadata"]["usage_metadata"]["total_tokens"]
                                for _,_,r in records if r["run_type"]=="llm"), [11,20])
        self.assertEqual(records[-1][2]["error"],"invalid_data")
        for usage in (None, {}, {"input_tokens":False,"output_tokens":3}):
            self.assertIsNone(normalize("openai_responses",usage))

    def test_delivery_failure_preserves_business_state(self):
        with collector(403) as records, patch.object(executions, "save", side_effect=lambda r,p,*a:p) as save, \
             patch.object(executions, "Execution"), patch.object(executions, "run_resume", return_value={"ok":True}):
            req = request()
            executions.run(req)
            save.assert_called_with(req,"completed",{"ok":True})
        self.assertTrue(records)
