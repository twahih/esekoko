"""Shared pytest configuration.

Production defaults to ISOKO_SEED_DEMO=0 (no silent demo market seeding on backend boot).
Most legacy pytest suites instantiate Settings(db_path=..., mode="play") expecting seeded
launch markets, games, and observations, so we opt into ISOKO_SEED_DEMO=1 by default here.
Clean-startup tests explicitly pass Settings(..., seed_demo=0).
"""
import os

os.environ.setdefault("ISOKO_SEED_DEMO", "1")
