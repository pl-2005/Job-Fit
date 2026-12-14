import unittest
from types import SimpleNamespace
from unittest.mock import patch
from uuid import uuid4

import httpx

import executions


class ConnectionTest(unittest.TestCase):
    def test_gateway_timeout_preserves_a_specific_failure(self):
        request = httpx.Request("POST", "https://example.invalid/responses")
        response = httpx.Response(522, request=request)
        req = SimpleNamespace(operation="resume_revise", attemptId=uuid4(), confirmationId=uuid4(),
                              inputHash="hash", route={"modelId": "test"})
        with (
            patch.object(executions, "save") as save,
            patch.object(executions, "run_resume", lambda execution: execution.send("revise")),
            patch.object(executions.registry, "resolve", side_effect=[req.route, "key"]),
            patch.object(executions.registry, "input_limit", return_value=None),
            patch.object(httpx.Client, "get") as get,
            patch.object(executions.protocols, "generate", side_effect=httpx.HTTPStatusError(
                "model gateway timed out", request=request, response=response)),
            self.assertLogs("executions"),
        ):
            get.return_value.raise_for_status.return_value.json.return_value = dict(
                confirmationId=str(req.confirmationId), inputHash=req.inputHash, route=req.route)
            executions.execute(req, {})
            save.assert_called_with(req, "failed", code="MODEL_GATEWAY_UNAVAILABLE")

    def test_only_first_connection_failure_is_safe_to_retry(self):
        for failure, previous, expected in [
            (httpx.ConnectError, False, "failed"),
            (httpx.ConnectTimeout, False, "failed"),
            (httpx.PoolTimeout, False, "failed"),
            (httpx.ReadTimeout, False, "unknown"),
            (httpx.WriteError, False, "unknown"),
            (httpx.ConnectError, True, "unknown"),
        ]:
            req = SimpleNamespace(operation="job_analyze", attemptId=uuid4(), confirmationId=uuid4(),
                                  inputHash="hash", route={"modelId": "test"})

            def run(execution):
                if previous:
                    execution.send("first")
                execution.send("analyze")

            with (
                self.subTest(failure=failure, previous=previous),
                patch.object(executions, "save") as save,
                patch.object(executions, "run_resume", run),
                patch.object(executions.registry, "resolve", side_effect=[req.route, "key", "key"]),
                patch.object(executions.registry, "input_limit", return_value=None),
                patch.object(httpx.Client, "get") as get,
                patch.object(executions.protocols, "generate",
                             side_effect=(["ok"] if previous else []) + [failure("private")]),
                self.assertLogs("executions") as logs,
            ):
                get.return_value.raise_for_status.return_value.json.return_value = dict(
                    confirmationId=str(req.confirmationId), inputHash=req.inputHash, route=req.route)
                executions.execute(req, {})
                self.assertNotIn("private", str(logs.output))
                if expected == "failed":
                    save.assert_called_with(req, "failed", code="MODEL_CONNECTION_FAILED")
                else:
                    save.assert_called_with(req, "unknown")
