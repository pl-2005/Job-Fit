import os

DEFAULTS = {
    "DB_HOST": "127.0.0.1",
    "DB_PORT": "5432",
    "AGENT_DB": "jobfit_agent",
    "AGENT_USER": "jobfit_agent",
    "AGENT_PASSWORD": "",
    "AGENT_PORT": "8000",
    "BUSINESS_URL": "",
    "BACKEND_PORT": "8080",
}

# Keep existing libpq-based launch configurations working.
ALIASES = {
    "DB_HOST": "PGHOST",
    "DB_PORT": "PGPORT",
    "AGENT_DB": "PGDATABASE",
    "AGENT_USER": "PGUSER",
    "AGENT_PASSWORD": "PGPASSWORD",
}


def agent_config() -> dict[str, str]:
    """Read process environment only; scripts/start-agent.ps1 injects .env values."""
    settings = dict(DEFAULTS)
    for key in settings:
        value = os.getenv(key)
        if not value and key in ALIASES:
            value = os.getenv(ALIASES[key])
        if value:
            settings[key] = value
    if not settings["BUSINESS_URL"]:
        settings["BUSINESS_URL"] = "http://127.0.0.1:" + settings["BACKEND_PORT"]
    return settings
