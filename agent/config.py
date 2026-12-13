import os
from pathlib import Path


def agent_config() -> dict[str, str]:
    settings = {
        "DB_HOST": "127.0.0.1",
        "DB_PORT": "5432",
        "AGENT_DB": "jobfit_agent",
        "AGENT_USER": "jobfit_agent",
        "AGENT_PASSWORD": "",
        "AGENT_PORT": "8000",
        "BUSINESS_URL": "",
        "BACKEND_PORT": "8080",
        "AGENT_TOKEN": "",
        "BUSINESS_TOKEN": "",
        "EXTRACT_MODEL": "",
        "EXTRACT_KEY": "",
        "EXTRACT_ENDPOINT": "",
        "OCR_MODEL": "",
        "OCR_KEY": "",
        "OCR_ENDPOINT": "",
    }
    env = Path(__file__).resolve().parents[1] / ".env"
    if env.is_file():
        for line in env.read_text(encoding="utf-8-sig").splitlines():
            key, _, value = line.partition("=")
            if key in settings and value.strip():
                settings[key] = value.strip().strip("'")

    # Keep existing libpq-based launch configurations working.
    aliases = {
        "DB_HOST": "PGHOST",
        "DB_PORT": "PGPORT",
        "AGENT_DB": "PGDATABASE",
        "AGENT_USER": "PGUSER",
        "AGENT_PASSWORD": "PGPASSWORD",
    }
    for key in settings:
        override = os.getenv(key)
        if not override and key in aliases:
            override = os.getenv(aliases[key])
        if override:
            settings[key] = override
    if not settings["BUSINESS_URL"]:
        settings["BUSINESS_URL"] = "http://127.0.0.1:" + settings["BACKEND_PORT"]
    return settings
