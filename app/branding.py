"""Application branding loaded from the supplied brand configuration."""
import json
from pathlib import Path

BRAND_DIRECTORY = Path(__file__).resolve().parent.parent / "esekoko-brand"
BRAND_LOGO_DIRECTORY = BRAND_DIRECTORY / "logo"

with (BRAND_DIRECTORY / "brand.json").open(encoding="utf-8") as brand_file:
    BRAND = json.load(brand_file)
