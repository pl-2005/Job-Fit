"""Collect LangChainTracer's native LangGraph runs locally, including conditional edges."""
from langsmith.run_trees import RunTree

from .privacy import Privacy


class TraceBuffer:
    def __init__(self, settings, root):
        self.privacy = Privacy(settings)
        self.runs = {root["id"]: root}
        self.parent = RunTree(name=root["name"], id=root["id"], run_type="chain",
                              start_time=root["start_time"], dotted_order=root["dotted_order"],
                              session_name=settings.project, client=self)

    def create_run(self, **data):
        # Keep SDK internals, serialized components, runtime environment and callbacks off the wire.
        run = {k: data[k] for k in ("id", "trace_id", "parent_run_id", "dotted_order", "name",
                                    "run_type", "start_time", "inputs")}
        meta = data.get("extra", {}).get("metadata", {})
        run["extra"] = {"metadata": {k: meta[k] for k in
            ("langgraph_step", "langgraph_node", "langgraph_triggers", "langgraph_path") if k in meta}}
        run["outputs"] = {}
        self.runs[run["id"]] = run

    def update_run(self, run_id, **data):
        run = self.runs[run_id]
        for k in ("inputs", "outputs", "end_time", "error"):
            if data.get(k) is not None:
                run[k] = data[k]
