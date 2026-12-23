import json
import unittest
from types import SimpleNamespace
from unittest.mock import MagicMock, Mock
from uuid import uuid4

from business_context import Context, public_models


class BusinessContextTest(unittest.TestCase):
    def context(self, purpose, sources):
        self.ref = str(uuid4())
        self.req = SimpleNamespace(operation=purpose, taskId=uuid4(), unitId=uuid4(), confirmationId=uuid4(),
                                   materials=[SimpleNamespace(refId=self.ref)], input={"params": {}})
        self.ex = SimpleNamespace(request=self.req, generate=Mock(), limit=32768, url="http://local", client=Mock())
        self.calls = []

        def post(url, json):
            self.assertEqual(json["name"], "read_context")
            name = json["arguments"]["source"]
            self.calls.append(name)
            data = ({"sources": sources} if name == "catalog" else {"image": "YWJj"} if name == "scan"
                    else dict(matches=[{"label": "匹配内容"}], more=False))
            response = Mock()
            response.raise_for_status.return_value.json.return_value = dict(callId=json["callId"], data=data)
            return response
        self.ex.client.post.side_effect = post
        return Context(self.ex)

    def test_bound_context_and_scope(self):
        ctx = self.context("job_analyze", ["jobs", "company_jobs", "jd_history"])
        self.ex.generate.side_effect = [json.dumps(dict(tool="read_context", arguments=dict(source=s)))
                                        for s in ("jd_history", "identity")] + ["done"]
        self.assertEqual(ctx.send("分析", "JD", {}), "done")
        self.assertEqual(self.calls, ["catalog", "jobs", "jd_history"])
        self.assertIn("匹配内容", self.ex.generate.call_args.args[1])

    def test_scan_bound_to_material(self):
        ctx = self.context("import_extract", ["scan"])
        self.ex.generate.side_effect = [json.dumps(dict(tool="read_context", arguments=dict(source="scan", refId=ref)))
                                        for ref in (self.ref, str(uuid4()))] + ["done"]
        ctx.send("提取", "原文", {})
        self.assertEqual(self.calls, ["catalog", "scan"])
        self.assertEqual(self.ex.generate.call_args.kwargs["image"], b"abc")
        self.assertNotIn("YWJj", self.ex.generate.call_args.args[1])

    def test_native_evidence_tool(self):
        ctx = self.context("evidence_lookup", ["profile_history"])
        final = ("search_confirmed_experiences", {"keywords": ["Java"]})
        self.ex.generate.side_effect = [("read_context", dict(source="profile_history")), final]
        self.assertEqual(ctx.send("核对", "{}", {"tool": [{"name": final[0]}]}), final)
        self.assertEqual(self.calls, ["catalog", "profile_history"])
        self.assertEqual(self.ex.generate.call_args.kwargs["tool"][-1]["name"], "read_context")

    def test_settings_allowlist(self):
        registry = MagicMock()
        registry.snapshot.return_value = dict(providers=[dict(id="p", name="Test", endpoint="secret", apiKey="secret")],
            models=[dict(id="m", label="model", providerId="p", maxInputTokens=1024, capabilities=[])], bindings=[])
        public = public_models(registry)
        self.assertNotIn("secret", json.dumps(public))
        self.assertEqual(public["models"][0]["provider"], "Test")
