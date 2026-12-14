"""Replay synthetic responses through the real graph. Never upload supplied generations."""
import argparse
import json
from contextlib import closing
from datetime import UTC, datetime
from hashlib import sha256
from pathlib import Path
from types import SimpleNamespace
from uuid import uuid4

from langsmith import tracing_context

from observability.config import Settings
from resume_agent import run_resume

REQUIRED = "00000000-0000-4000-8000-000000000001"
MISSING = "00000000-0000-4000-8000-000000000002"
FACT = "00000000-0000-4000-8000-000000000003"
JD = "Required: Python. Preferred: SQL."
FACTS = {"revisionId": FACT, "label": "Python"}
REQUIREMENTS = [{"id": REQUIRED, "quote": "Python"}, {"id": MISSING, "quote": "SQL"}]
DATASET = "job-fit-synthetic-v1"


def sample():
    refs = [{"factRevisionId": FACT, "fieldPaths": ["/label"]}]
    return {
        "job_analyze": {"languageHint": "en", "requirements": [
            {"quote": "Python", "category": "required"}, {"quote": "SQL", "category": "preferred"}]},
        "evidence_lookup": {"evidence": [dict(**refs[0], requirementId=REQUIRED, explanation="Python")],
                            "gaps": [{"requirementId": MISSING, "reason": "SQL"}]},
        **{lang: {"sections": [{"text": text, "refs": refs}], "missing": []}
           for lang, text in (("zh-CN", "技能：Python"), ("en", "Skills: Python"))},
    }


def replay(responses):
    results, versions = {}, {}
    for case in sample():
        operation = "resume_generate" if case in ("en", "zh-CN") else case
        materials = {"job_analyze": {"jd": JD}, "evidence_lookup": {"summary": REQUIREMENTS},
                     "resume_generate": {"fact": FACTS}}[operation]
        request = SimpleNamespace(operation=operation, input={"kind": operation, "params": {"language": case}},
                                  materials=[SimpleNamespace(kind=k) for k in materials])

        def send(instructions, text, **options):
            versions[case] = sha256(instructions.encode()).hexdigest()[:16]
            return json.dumps(responses[case])

        def read(ref):
            value = materials[ref.kind]
            return (value if isinstance(value, str) else json.dumps(value)).encode()

        with tracing_context(enabled=False):
            results[case] = run_resume(SimpleNamespace(request=request, send=send, read=read))
    return results, versions


def score(results):
    requirements = results["job_analyze"]["requirements"]
    lookup = results["evidence_lookup"]
    metrics = {
        "jd_extraction": sorted((r["quote"], r["category"]) for r in requirements)
                         == [("Python", "required"), ("SQL", "preferred")],
        "evidence_match": [(e["requirementId"], e["factRevisionId"], e["fieldPaths"])
                           for e in lookup["evidence"]] == [(REQUIRED, FACT, ["/label"])],
        "gap_detection": [g["requirementId"] for g in lookup["gaps"]] == [MISSING],
    }
    for lang in ("zh-CN", "en"):
        draft = results[lang]
        refs = draft["factRefs"]
        metrics["citations_" + lang] = all(
            r["factRevisionId"] == FACT and r["fieldPaths"] == ["/label"] for r in refs)
        # This fixture authorizes exactly one skill. Use a strict oracle, not a semantic judge.
        metrics["facts_" + lang] = [s["text"] for s in draft["body"]["sections"]] == [
            sample()[lang]["sections"][0]["text"]]
    metrics["bilingual"] = metrics["facts_zh-CN"] and metrics["facts_en"]
    return {k: int(v) for k, v in metrics.items()}


def publish(client, project, metrics, versions, start, end):
    if client.has_dataset(dataset_name=DATASET):
        dataset = client.read_dataset(dataset_name=DATASET)
    else:
        dataset = client.create_dataset(DATASET)
    inputs = dict(jd=JD, fact=FACTS, requirements=REQUIREMENTS)
    reference = {k: 1 for k in metrics}
    example = next((e for e in client.list_examples(dataset_id=dataset.id)
                    if e.inputs == inputs and e.outputs == reference), None)
    if example is None:
        example = client.create_example(inputs=inputs, reference_outputs=reference, dataset_id=dataset.id)
    experiment = client.create_project(project + "-replay-" + uuid4().hex[:10],
        reference_dataset_id=dataset.id, metadata={"prompt_versions": versions},
        num_examples=1, evaluator_keys=list(metrics))
    rid = uuid4()
    client.create_run(name="synthetic_replay", project_name=experiment.name, run_type="chain",
                      id=rid, trace_id=rid, dotted_order=start.strftime("%Y%m%dT%H%M%S%fZ")+str(rid),
                      reference_example_id=example.id, inputs={}, outputs={}, start_time=start, end_time=end,
                      extra={"metadata": {"prompt_versions": versions}})
    for key, value in metrics.items():
        client.create_feedback(run_id=rid, session_id=experiment.id, key=key, score=value)
    client.update_project(experiment.id, end_time=datetime.now(UTC))
    print(experiment.name)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--responses", type=Path, help="JSON responses for the fixed synthetic cases")
    parser.add_argument("--sample", action="store_true", help="Print the response template")
    parser.add_argument("--publish", action="store_true", help="Write the synthetic dataset and numeric scores")
    args = parser.parse_args()
    if args.sample:
        print(json.dumps(sample(), ensure_ascii=False, indent=2))
        return
    try:
        responses = json.loads(args.responses.read_text(encoding="utf-8-sig")) if args.responses else sample()
        start = datetime.now(UTC)
        results, versions = replay(responses)
        metrics = score(results)
        end = datetime.now(UTC)
    except (ValueError, KeyError, TypeError, OSError):
        parser.error("Invalid replay file or response schema")
    print(json.dumps({"scores": metrics, "prompt_versions": versions}))
    if args.publish:
        settings = Settings.read()
        if not settings:
            parser.error("Configure LangSmith and enable tracing first")
        try:
            with closing(settings.client()) as client:
                publish(client, settings.project, metrics, versions, start, end)
        except Exception:
            parser.error("LangSmith experiment failed. Check credentials and dataset/project permissions.")
    return int(not all(metrics.values()))


if __name__ == "__main__":
    raise SystemExit(main())
