"""Only finalized, credential-filtered runs cross the worker boundary."""
import logging
from queue import Full, Queue, ShutDown
from threading import Thread

log = logging.getLogger(__name__)


class Exporter:
    def __init__(self, settings):
        self.settings = settings
        self.queue = Queue(maxsize=128)
        self.worker = Thread(target=self._deliver, name="langsmith-export", daemon=True)
        self.worker.start()

    def submit(self, runs):
        try:
            self.queue.put_nowait(runs)
        except (Full, ShutDown):
            log.warning("LangSmith queue unavailable, dropping trace")

    def close(self):
        self.queue.shutdown()
        self.worker.join(timeout=3)

    def _deliver(self):
        client = None
        try:
            while True:
                runs = self.queue.get()
                try:
                    if client is None:
                        client = self.settings.client()
                    for run in runs:
                        client.create_run(project_name=self.settings.project, **run)
                except Exception:
                    # SDK exceptions can contain response bodies and request URLs.
                    log.warning("LangSmith export failed, dropping remaining runs")
        except ShutDown:
            if client:
                client.close()
