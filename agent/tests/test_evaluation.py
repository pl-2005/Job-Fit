import json
import unittest
from contextlib import closing
from datetime import UTC, datetime
from unittest.mock import patch
from urllib.parse import urlsplit
from uuid import uuid4

from requests import Response

from evaluate import publish, replay, sample, score
from observability.config import Settings


class EvaluationTest(unittest.TestCase):
    def test_regression(self):
        responses = sample()
        results, versions = replay(responses)
        self.assertTrue(all(score(results).values()))
        self.assertEqual(len(set(versions.values())), 4)
        responses["zh-CN"]["sections"][0]["text"] += " + SQL"
        responses["evidence_lookup"]["evidence"][0]["fieldPaths"] = ["/title"]
        bad, _ = replay(responses)
        metrics = score(bad)
        for k in ("facts_zh-CN", "bilingual", "evidence_match"):
            self.assertEqual(metrics[k], 0)

    def test_sdk_experiment(self):
        calls = []
        now = datetime.now(UTC)
        dataset, exp = str(uuid4()), str(uuid4())
        session = dict(id=exp, tenant_id=str(uuid4()), reference_dataset_id=dataset)

        def receive(_, req, **kwargs):
            path = urlsplit(req.url).path
            body = json.loads(req.body) if req.body else {}
            calls.append((req.method, path, body))
            reply = {}
            if req.method == "GET":
                reply = {} if path == "/info" else []
            elif path == "/datasets":
                reply = dict(id=dataset, name=body["name"], created_at=now.isoformat())
            elif path == "/examples":
                reply = body
            elif path == "/sessions":
                session.update(name=body["name"])
                reply = session
            elif req.method == "PATCH":
                reply = session
            response = Response()
            response.status_code = 200
            response._content = json.dumps(reply).encode()
            response.request = req
            return response

        responses = sample()
        responses["en"]["sections"][0]["text"] = "private-response"
        results, versions = replay(responses)
        settings = Settings("integration", "http://127.0.0.1:1234", "local")
        with patch("requests.Session.send", receive), closing(settings.client()) as client:
            publish(client, settings.project, score(results), versions, now, now)
        self.assertNotIn("private-response", json.dumps(calls))
        scores = {b["key"]: b["score"] for _, path, b in calls if path == "/feedback"}
        self.assertEqual(scores, score(results))
        run, = [b for _, path, b in calls if path == "/runs"]
        self.assertIn("reference_example_id", run)
        self.assertEqual(run["extra"]["metadata"]["prompt_versions"], versions)
        self.assertEqual(calls[-1][:2], ("PATCH", "/sessions/" + exp))
