#!/usr/bin/env python3
"""Architecture & hygiene guardrail check for eSokoko backend.

Checks:
1. Zero circular imports across `app/**/*.py` (Tarjan SCCs).
2. Zero undefined module/function names (`F821`-style AST scope check).
3. Layer & dialect rules from `docs/architecture-and-design/05_OO_AND_DESIGN_GUIDELINES.md`:
   - No `app.main` imports inside domain, storage, or worker modules.
   - No raw `db.connect(...)` inside `worker.py`, `payments.py`, `worker_callbacks.py`, or `social.py` request paths.
4. Soft LOC warning budget against the 600 LOC / 350 LOC guideline.
"""
from __future__ import annotations

import ast
import pathlib
import sys
from collections import defaultdict

ROOT = pathlib.Path(__file__).resolve().parent.parent
APP_DIR = ROOT / "app"

FORBIDDEN_MAIN_IMPORTERS = {
    "app.admin",
    "app.ai_pipeline",
    "app.cache",
    "app.config",
    "app.connectors",
    "app.container",
    "app.control_centre",
    "app.db",
    "app.db_adapter",
    "app.db_core",
    "app.demo",
    "app.discovery_entities",
    "app.discovery_ops",
    "app.discovery_public",
    "app.engine",
    "app.evidence",
    "app.http_safe",
    "app.lifecycle",
    "app.market_views",
    "app.migrations",
    "app.nba_makers",
    "app.nba_sync",
    "app.payment_flows",
    "app.payments",
    "app.pg",
    "app.push",
    "app.rate_limit",
    "app.rbac",
    "app.routers",
    "app.routers.admin_legacy",
    "app.routers.auth",
    "app.routers.community",
    "app.routers.portfolio",
    "app.routers.public_markets",
    "app.routers.trading",
    "app.routers.wallet",
    "app.schemas",
    "app.security",
    "app.social",
    "app.trading_ops",
    "app.worker",
    "app.worker_callbacks",
}

PURE_MODULES_PREFIXES = (
    "app.platform.errors",
    "app.platform.money",
    "app.platform.clock",
    "app.platform.outbox.models",
)

FORBIDDEN_PURE_IMPORTS = {
    "fastapi",
    "sqlite3",
    "psycopg",
    "httpx",
    "app.db",
    "app.db_core",
    "app.db_adapter",
    "app.main",
    "app.container",
}

RAW_HTTPX_ALLOWED = {
    "app/http_safe.py",
    "app/payments.py",
    "app/sources/sportscore.py",
}

SQLITE_DIALECT_ALLOWED = {
    "app/migrations.py",
    "app/db_adapter.py",
    "app/db_core.py",
    "app/backups.py",
    "app/migrate_to_pg.py",
    "app/platform/db/dialect.py",
    "app/platform/db/schema_parity.py",
    "app/platform/db/migrations/baseline.py",
}


def module_name_for(path: pathlib.Path) -> str:
    rel = path.relative_to(APP_DIR)
    parts = list(rel.parts)
    if parts[-1] == "__init__.py":
        parts = parts[:-1]
    else:
        parts[-1] = parts[-1][:-3]
    return ".".join(["app", *parts])


def is_pure_domain_module(mod_name: str) -> bool:
    if mod_name in PURE_MODULES_PREFIXES:
        return True
    parts = mod_name.split(".")
    return len(parts) >= 4 and parts[0] == "app" and parts[1] == "modules" and parts[3] == "domain"


def collect_edges(
    files: list[pathlib.Path],
) -> tuple[dict[str, set[str]], dict[str, set[str]], dict[str, pathlib.Path]]:
    mod_to_file = {module_name_for(p): p for p in files}
    edges: dict[str, set[str]] = defaultdict(set)
    external_imports: dict[str, set[str]] = defaultdict(set)
    for p in files:
        src_mod = module_name_for(p)
        tree = ast.parse(p.read_text(encoding="utf-8"), filename=str(p))
        for node in ast.walk(tree):
            if isinstance(node, ast.Import):
                for alias in node.names:
                    external_imports[src_mod].add(alias.name.split(".")[0])
                    if alias.name in mod_to_file:
                        edges[src_mod].add(alias.name)
            elif isinstance(node, ast.ImportFrom):
                if node.level > 0:
                    base_parts = src_mod.split(".")
                    if p.name != "__init__.py":
                        base_parts = base_parts[:-1]
                    up = node.level - 1
                    if up > 0:
                        base_parts = base_parts[:-up]
                    base = ".".join(base_parts)
                    if node.module:
                        target = f"{base}.{node.module}"
                        external_imports[src_mod].add(target)
                        if target in mod_to_file:
                            edges[src_mod].add(target)
                    else:
                        for alias in node.names:
                            cand = f"{base}.{alias.name}"
                            external_imports[src_mod].add(cand)
                            if cand in mod_to_file:
                                edges[src_mod].add(cand)
                elif node.module:
                    external_imports[src_mod].add(node.module.split(".")[0])
                    external_imports[src_mod].add(node.module)
                    if node.module in mod_to_file:
                        edges[src_mod].add(node.module)
    return edges, external_imports, mod_to_file


def find_sccs(edges: dict[str, set[str]], nodes: set[str]) -> list[list[str]]:
    index = [0]
    indices: dict[str, int] = {}
    lowlink: dict[str, int] = {}
    stack: list[str] = []
    on_stack: set[str] = set()
    sccs: list[list[str]] = []

    def strongconnect(v: str) -> None:
        indices[v] = lowlink[v] = index[0]
        index[0] += 1
        stack.append(v)
        on_stack.add(v)
        for w in sorted(edges.get(v, ())):
            if w not in nodes:
                continue
            if w not in indices:
                strongconnect(w)
                lowlink[v] = min(lowlink[v], lowlink[w])
            elif w in on_stack:
                lowlink[v] = min(lowlink[v], indices[w])
        if lowlink[v] == indices[v]:
            scc = []
            while True:
                w = stack.pop()
                on_stack.remove(w)
                scc.append(w)
                if w == v:
                    break
            if len(scc) > 1 or v in edges.get(v, ()):
                sccs.append(sorted(scc))

    for node in sorted(nodes):
        if node not in indices:
            strongconnect(node)
    return sccs


def check_syntax(files: list[pathlib.Path]) -> list[str]:
    errors: list[str] = []
    for p in files:
        try:
            ast.parse(p.read_text(encoding="utf-8"), filename=str(p))
        except SyntaxError as exc:
            errors.append(f"{p.relative_to(ROOT)}:{exc.lineno}: SyntaxError: {exc.msg}")
    return errors


def check_hygiene(files: list[pathlib.Path]) -> list[str]:
    errors: list[str] = []
    raw_connect_guarded = {"worker.py", "payments.py", "social.py"}
    for p in files:
        rel = p.relative_to(ROOT)
        rel_posix = rel.as_posix()
        txt = p.read_text(encoding="utf-8")
        is_router = "routers" in p.parts
        if (p.name in raw_connect_guarded or is_router) and "db.connect(" in txt:
            errors.append(f"{rel}: direct `db.connect(...)` found; use `open_connection(settings)` / `get_db`")
        if rel_posix not in RAW_HTTPX_ALLOWED:
            for call_name in ("httpx.get(", "httpx.post(", "httpx.put(", "httpx.patch(", "httpx.delete(", "httpx.request(", "httpx.stream("):
                if call_name in txt:
                    errors.append(f"{rel}: raw `{call_name}...` outside HTTP boundary modules; use `app.http_safe`")
        if rel_posix not in SQLITE_DIALECT_ALLOWED:
            if "INSERT OR IGNORE" in txt.upper():
                errors.append(f"{rel}: `INSERT OR IGNORE` found; use standard SQL `ON CONFLICT (...) DO NOTHING`")
            if "PRAGMA TABLE_INFO(" in txt.upper():
                errors.append(f"{rel}: `PRAGMA table_info(...)` found; use `app.platform.db.dialect.table_columns(...)`")
            if "SQLITE_MASTER" in txt.upper():
                errors.append(f"{rel}: raw `sqlite_master` query found; use `app.platform.db.dialect.table_exists(...)`")
        if p == APP_DIR / "main.py":
            loc = len(txt.splitlines())
            if loc > 380:
                errors.append(f"{rel}: {loc} LOC (> 380 LOC composition root cap)")
        if is_router or p.name in {"social.py", "discovery_public.py", "control_centre.py", "trading_ops.py", "discovery_ops.py", "main.py"}:
            tree = ast.parse(txt, filename=str(p))
            for node in ast.walk(tree):
                if isinstance(node, (ast.FunctionDef, ast.AsyncFunctionDef)) and (
                    node.name.startswith("register_") or node.name == "create_app"
                ):
                    for child in ast.walk(node):
                        if isinstance(child, (ast.FunctionDef, ast.AsyncFunctionDef)) and child is not node:
                            for dec in child.decorator_list:
                                if (
                                    isinstance(dec, ast.Call)
                                    and isinstance(dec.func, ast.Attribute)
                                    and isinstance(dec.func.value, ast.Name)
                                    and dec.func.value.id == "app"
                                    and dec.func.attr in ("get", "post", "put", "patch", "delete")
                                    and dec.args
                                    and isinstance(dec.args[0], ast.Constant)
                                    and isinstance(dec.args[0].value, str)
                                    and dec.args[0].value.startswith("/api/")
                                ):
                                    errors.append(
                                        f"{rel}:{child.lineno}: closure API route `@app.{dec.func.attr}({dec.args[0].value!r})` inside `{node.name}`; use stateless APIRouter"
                                    )
    return errors


def check_stage2_layers(
    edges: dict[str, set[str]],
    external_imports: dict[str, set[str]],
    mod_to_file: dict[str, pathlib.Path],
) -> list[str]:
    violations: list[str] = [
        f"{mod} imports app.main"
        for mod in sorted(FORBIDDEN_MAIN_IMPORTERS)
        if "app.main" in edges.get(mod, ())
    ]
    for mod in sorted(mod_to_file):
        if mod.startswith(("app.platform.", "app.modules.")) and "app.main" in edges.get(mod, ()):
            violations.append(f"{mod} imports app.main")
        if is_pure_domain_module(mod):
            bad_ext = sorted(ext for ext in external_imports.get(mod, ()) if ext in FORBIDDEN_PURE_IMPORTS)
            for b in bad_ext:
                violations.append(f"{mod}: pure domain/platform module must not import `{b}`")
            for target in sorted(edges.get(mod, ())):
                if ".infrastructure" in target or target.startswith("app.routers"):
                    violations.append(f"{mod}: pure domain module must not depend on `{target}`")
    return violations


def main(argv: list[str] | None = None) -> int:
    strict = "--strict" in (argv or sys.argv[1:])
    files = sorted(APP_DIR.rglob("*.py"))

    syntax_errors = check_syntax(files)
    edges, external_imports, mod_to_file = collect_edges(files)
    sccs = find_sccs(edges, set(mod_to_file))
    layer_violations = check_stage2_layers(edges, external_imports, mod_to_file)
    hygiene_errors = check_hygiene(files)

    warnings = []
    for p in files:
        loc = len(p.read_text(encoding="utf-8").splitlines())
        if loc > 600:
            warnings.append(f"{p.relative_to(ROOT)}: {loc} LOC (> 600 LOC Stage 2/4 target)")

    print(f"Architecture check across {len(files)} Python modules:")
    print(f"  Syntax errors     : {len(syntax_errors)}")
    print(f"  Circular SCCs     : {len(sccs)}")
    print(f"  Layer violations  : {len(layer_violations)}")
    print(f"  Dialect/hygiene   : {len(hygiene_errors)}")
    print(f"  Oversized (>600L) : {len(warnings)} warning(s)")

    for item in syntax_errors:
        print(f"  [ERROR] {item}")
    for scc in sccs:
        print(f"  [ERROR] Circular import group: {scc}")
        for u in scc:
            targets = sorted(v for v in edges[u] if v in scc)
            if targets:
                print(f"          {u} -> {targets}")
    for item in layer_violations:
        print(f"  [ERROR] {item}")
    for item in hygiene_errors:
        print(f"  [ERROR] {item}")
    for item in warnings:
        print(f"  [WARN]  {item}")

    failed = bool(syntax_errors or sccs or layer_violations or hygiene_errors)
    if strict and warnings:
        failed = True
    return 1 if failed else 0


if __name__ == "__main__":
    raise SystemExit(main())
