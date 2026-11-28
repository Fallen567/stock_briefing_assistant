"""App settings: environment (.env) + the two YAML files in backend/config/."""

from __future__ import annotations

from functools import lru_cache
from pathlib import Path
from typing import Literal

import yaml
from pydantic_settings import BaseSettings, SettingsConfigDict

BACKEND_DIR = Path(__file__).resolve().parent.parent
CONFIG_DIR = BACKEND_DIR / "config"


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_file=BACKEND_DIR / ".env", extra="ignore")

    database_path: Path = BACKEND_DIR / "data" / "app.db"
    frontend_origin: str = "http://localhost:5173"  # allowed by CORS
    log_level: str = "INFO"
    run_scheduler: bool = True  # false = API only (handy while working on the UI)
    eodhd_api_key: str = ""  # optional history source, unused until chosen
    # Daily price history source. "off" (default) fetches none: the psxdata library reuses PSX's
    # anti-bot token (PLAN section 1), so it is opt-in until the student decides (PLAN section 9).
    history_source: Literal["off", "psxdata"] = "off"

    def resolved_db_path(self) -> Path:
        p = Path(self.database_path)
        return p if p.is_absolute() else BACKEND_DIR / p


@lru_cache
def get_settings() -> Settings:
    return Settings()


def load_yaml(name: str, config_dir: Path = CONFIG_DIR) -> dict:
    with open(config_dir / name, encoding="utf-8") as fh:
        return yaml.safe_load(fh)


def load_market_config(config_dir: Path = CONFIG_DIR) -> dict:
    return load_yaml("market.yaml", config_dir)


def load_insights_config(config_dir: Path = CONFIG_DIR) -> dict:
    return load_yaml("insights.yaml", config_dir)
