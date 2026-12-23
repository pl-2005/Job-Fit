import json
from types import SimpleNamespace
from unittest import TestCase
from unittest.mock import patch
from uuid import uuid4

import httpx

import executions
from model_settings import protocols
from observability import attempt, capture
from observability.check import emit
from resume_agent import run_resume
from test_observability import collector, generate, request


class TraceLevels(TestCase):
    def test_levels(self):
        for level in ("metadata", "sanitized", "full", "typo"):
            with self.subTest(level=level), collector(level=level) as rows:
                emit()
            root, graph, step, model, validation = [r for _, _, r in rows]
            self.assertEqual(step["extra"]["metadata"]["langgraph_node"], "analyze")
            self.assertEqual(graph["name"], "LangGraph")
            self.assertEqual(model["parent_run_id"], step["id"])
            self.assertEqual(validation["name"], "validate_result")
            self.assertEqual(validation["parent_run_id"], step["id"])
            self.assertEqual(validation["outputs"], {"requirements": 1} if level in ("full", "sanitized") else {})
            for run in (root, graph, step, model):
                for field in ("inputs", "outputs"):
                    self.assertEqual(bool(run[field]), level in ("full", "sanitized"))
                    self.assertEqual("Python" in json.dumps(run[field]), level == "full")
            if level == "full":
                self.assertIn("分析 JD", model["inputs"]["instructions"])
                self.assertEqual(model["inputs"]["input"], "Required: Python.")

    def test_credentials_and_error(self):
        for level in ("full", "sanitized", "metadata"):
            with collector(level=level) as rows:
                with self.assertRaises(ValueError), attempt(request()):
                    capture("inputs", {"apiKey":"hidden-1", "auth": "hidden-2", "mobile": 13800000000, "Authorization":"hidden-3",
                        "messages": ['{"secret":"hidden-4","content":"Alice"}', "Bearer hidden-5",
                                     "https://name:hidden-6@example.org/?access_token=hidden-7"]})
                    generate("anthropic_messages", dict(content=[dict(type="text",
                        text="private-key password=hidden-8 Alice")],headers={"cookie":"hidden-9"}))
                    raise ValueError("invalid field Authorization: Bearer hidden-10 private-key test-key")
            body = json.dumps([r for _,_,r in rows])
            for value in ("hidden-", "private-key", "test-key", "private.invalid"):
                self.assertNotIn(value, body)
            self.assertEqual("Alice" in body, level == "full")
            self.assertEqual("13800000000" in body, level == "full")
            self.assertEqual("ValueError: invalid field" in body, level == "full")

    def test_failed_attempt_and_native_error(self):
        req = request()
        def bad_graph(execution):
            def send(*args, **kwargs):
                return generate("openai_chat_completions", {"choices":[{"message":{"content":"invalid-json"}}]})
            return run_resume(SimpleNamespace(request=req, read=lambda _: b"Python", send=send))
        with (collector(level="full") as rows, patch.object(executions, "save") as save,
              patch.object(executions, "Execution"), patch.object(executions, "run_resume", bad_graph)):
            executions.run(req)
            save.assert_called_with(req, "failed")
        runs = {r["name"]:r for _,_,r in rows}
        for name in ("job_analyze", "LangGraph", "analyze", "validate_result"):
            self.assertIn("ValidationError", runs[name]["error"])
        self.assertIn("invalid-json", str(runs["openai_chat_completions"]["outputs"]))

    def test_http_error(self):
        target = dict(endpoint="https://hidden.invalid",protocol="openai_responses",upstreamModelId="example")
        transport = httpx.MockTransport(lambda _: httpx.Response(400, json={"message":"bad schema private-key"}))
        with collector(level="full") as rows, httpx.Client(transport=transport) as client:
            with self.assertRaises(httpx.HTTPStatusError), attempt(request()):
                protocols.generate(client, target, "private-key", "instructions")
        model = rows[-1][2]
        self.assertIn("400", model["error"])
        self.assertIn("bad schema", model["outputs"]["http_error"])
        self.assertNotIn("private-key", str(rows))
        self.assertNotIn("hidden.invalid", str(rows))

    def test_tool_io(self):
        req = request("evidence_lookup")
        req.materials[0].kind = "summary"
        req.confirmationId = uuid4()
        rid = str(uuid4())
        replies = iter([("search_confirmed_experiences", {"keywords":["Python"],"requirementId":rid}),
                        '{"evidence":[],"gaps":[]}'])
        def respond(message):
            return httpx.Response(200, json=dict(callId=json.loads(message.content)["callId"],
                                                remaining=2, data={"snippet":"Python experience"}))
        with collector(level="full") as rows, attempt(req), httpx.Client(transport=httpx.MockTransport(respond)) as client:
            run_resume(SimpleNamespace(request=req, client=client, url="http://private.invalid",
                read=lambda ref: json.dumps([{"id":rid}]).encode(), send=lambda *a, **kw: next(replies)))
        tool, = [r for _,_,r in rows if r["run_type"] == "tool"]
        self.assertEqual(tool["inputs"]["arguments"]["keywords"], ["Python"])
        self.assertEqual(tool["outputs"]["data"]["snippet"], "Python experience")
