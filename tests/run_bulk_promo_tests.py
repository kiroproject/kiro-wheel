"""Bulk ticket grants (bulk.py) and tickets for promo code activations (promo.py) on a throwaway PostgreSQL.

Core (bot.*, db.*) is replaced by small fakes, bulk.py / promo.py / logic.py / storage.py run unchanged and the real
migration SQL (0001, 0006) creates the plugin tables. Core tables users / subscriptions / promo_codes /
promo_code_activations are faked with the real column names (only the columns the plugin touches).
A last section loads the real package __init__ against stubbed Core to check wiring and message text.

Run:  python tests/run_bulk_promo_tests.py     (needs: pgserver sqlalchemy[asyncio] asyncpg; aiohttp for the smoke part)
"""

from __future__ import annotations

import asyncio
import importlib
import importlib.util
import sys
import tempfile
import types
from pathlib import Path
from types import SimpleNamespace
from typing import Any
from unittest.mock import MagicMock

import pgserver
from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker, create_async_engine

BACKEND = Path(__file__).resolve().parents[1] / "backend"
PASSED = 0


class ExtensionError(ValueError):
    pass


class Migration:
    def __init__(self, id, description, upgrade):
        self.id, self.description, self.upgrade = id, description, upgrade


def mod(name: str, **attrs: Any) -> types.ModuleType:
    m = types.ModuleType(name)
    m.__dict__.update(attrs)
    sys.modules[name] = m
    return m


def install_stubs() -> None:
    for name in ("bot", "bot.plugins", "bot.plugins.extensions", "bot.services",
                 "bot.services.subscription_service_impl", "db", "db.migrator"):
        mod(name)
    mod("bot.plugins.extensions.rewards", Reward=object, grant=None)
    mod("bot.plugins.extensions.contracts", ExtensionError=ExtensionError)
    mod("bot.services.promo_code_service", PromoCodeService=object)
    mod("bot.services.promo_effects", PromoEffects=object)
    mod("bot.services.subscription_service_impl.trial_traffic_reset", reset_trial_traffic_for_paid_activation=None)
    dal = mod("db.dal", user_dal=object, subscription_dal=object)
    sys.modules["db"].dal = dal
    mod("db.migrator.engine", Migration=Migration)
    package = types.ModuleType("kiro_wheel")
    package.__path__ = [str(BACKEND / "kiro_wheel")]
    sys.modules["kiro_wheel"] = package


install_stubs()
logic = importlib.import_module("kiro_wheel.logic")
storage = importlib.import_module("kiro_wheel.storage")
bulk = importlib.import_module("kiro_wheel.bulk")
promo = importlib.import_module("kiro_wheel.promo")
WheelError = logic.WheelError


def ok(cond: bool, label: str) -> None:
    global PASSED
    if not cond:
        raise AssertionError(label)
    PASSED += 1
    print(f"  ok  {label}")


async def raises(coro, code: str, label: str) -> None:
    try:
        await coro
    except WheelError as exc:
        ok(exc.code == code, f"{label} -> {code}" + ("" if exc.code == code else f" (got {exc.code})"))
        return
    raise AssertionError(f"{label}: no error, expected {code}")


DDL = [
    "CREATE TABLE users (user_id BIGINT PRIMARY KEY, telegram_id BIGINT, username TEXT, minishop_id TEXT, is_banned BOOLEAN)",
    """CREATE TABLE subscriptions (
        subscription_id SERIAL PRIMARY KEY, user_id BIGINT, panel_user_uuid TEXT, traffic_limit_bytes BIGINT, provider TEXT, status_from_panel TEXT, tariff_key TEXT,
        end_date TIMESTAMPTZ NOT NULL, is_active BOOLEAN DEFAULT TRUE)""",
    "CREATE TABLE promo_codes (promo_code_id SERIAL PRIMARY KEY, code TEXT UNIQUE NOT NULL)",
    """CREATE TABLE promo_code_activations (
        activation_id SERIAL PRIMARY KEY, promo_code_id INT NOT NULL, user_id BIGINT NOT NULL,
        activated_at TIMESTAMPTZ DEFAULT now())""",
]


async def main() -> None:
    server = pgserver.get_server(tempfile.mkdtemp())
    engine = create_async_engine(server.get_uri().replace("postgresql://", "postgresql+asyncpg://"))
    factory = async_sessionmaker(engine, class_=AsyncSession, expire_on_commit=False)
    async with engine.begin() as conn:
        for stmt in DDL:
            await conn.exec_driver_sql(stmt)
        await conn.run_sync(storage._upgrade_0001)
        await conn.run_sync(storage._upgrade_0006)
        await conn.run_sync(storage._upgrade_0006)  # idempotent

    async def q(sql, **params):
        async with factory() as s:
            return (await s.execute(text(sql), params)).mappings().all()

    async def exec_(sql, **params):
        async with factory() as s:
            await s.execute(text(sql), params)
            await s.commit()

    async def credits(uid) -> int:
        rows = await q("select spins from ext_kiro_wheel_credits where user_id=:u", u=uid)
        return int(rows[0]["spins"]) if rows else 0

    async def credits_all(user_ids, value) -> bool:
        return all([await credits(u) == value for u in user_ids])

    async def count(table) -> int:
        return int((await q(f"select count(*) as n from {table}"))[0]["n"])

    cfg = {**storage.DEFAULT_CONFIG, "enabled": True, "max_bonus_spins": 5}

    # ------------------------------------------------------------ users
    users = [
        # id, telegram, username, minishop, banned
        (1, 100001, "alice", "ms_a1", None),   # no subscription, NULL is_banned
        (2, 100002, "Bob", "ms_b2", False),    # trial
        (3, 100003, "carol", "ms_c3", False),  # paid
        (4, 100004, None, "ms_d4", False),     # paid (second tariff)
        (5, 100005, "evil", "ms_e5", True),    # banned
        (6, 100006, "frank", "ms_f6", None),   # expired subscription -> none
        (7, 100007, "gina", "ms_g7", False),   # inactive subscription -> none
    ]
    for u in users:
        await exec_("insert into users values (:a, :b, :c, :d, :e)", a=u[0], b=u[1], c=u[2], d=u[3], e=u[4])
    sub = "insert into subscriptions (user_id, provider, status_from_panel, tariff_key, end_date, is_active) values (:u, :p, :s, :t, now() + :d * interval '1 day', :a)"
    await exec_(sub, u=2, p="trial", s="TRIAL", t=None, d=5, a=True)
    await exec_(sub, u=3, p="yookassa", s="ACTIVE", t="start", d=5, a=True)
    await exec_(sub, u=4, p="yookassa", s="ACTIVE", t="family", d=5, a=True)
    await exec_(sub, u=5, p="yookassa", s="ACTIVE", t="start", d=5, a=True)
    await exec_(sub, u=6, p="yookassa", s="ACTIVE", t="start", d=-2, a=True)
    await exec_(sub, u=7, p="yookassa", s="ACTIVE", t="start", d=5, a=False)

    print("bulk: audiences and dry run")
    plan = await bulk.run(factory, cfg, {"audience": "all", "spins": 2, "dry_run": True})
    ok(plan["dry_run"] and plan["matched"] == 6, "dry run all: banned excluded, NULL is_banned counted (6 of 7)")
    ok(len(plan["sample"]) == 6 and "@alice" in plan["sample"] and "id 4" in plan["sample"], "dry run sample holds labels")
    ok(plan["total_spins"] == 12, "dry run reports total tickets")
    ok(await count("ext_kiro_wheel_grants") == 0 and await count("ext_kiro_wheel_credits") == 0
       and await count("ext_kiro_wheel_batches") == 0, "dry run writes nothing")

    async def ids(audience, **extra):
        async with factory() as s:
            plan = await bulk.resolve_recipients(s, audience, extra.get("refs", []))
        return sorted(u["user_id"] for u in plan["users"])

    ok(await ids("none") == [1, 6, 7], "segment none = no active subscription (expired / inactive / never)")
    ok(await ids("trial") == [2], "segment trial")
    ok(await ids("paid") == [3, 4], "segment paid (banned user 5 excluded)")
    async with factory() as s:
        same = True
        for uid, seg in {1: "none", 2: "trial", 3: "paid", 4: "paid", 6: "none", 7: "none"}.items():
            same = same and (await logic.user_segment(s, uid))["segment"] == seg
    ok(same, "set-based segments agree with logic.user_segment per user")

    print("bulk: validation")
    await raises(bulk.run(factory, cfg, {"audience": "all", "spins": 0}), "invalid_spins", "0 tickets")
    await raises(bulk.run(factory, cfg, {"audience": "all", "spins": 101}), "invalid_spins", "101 tickets")
    await raises(bulk.run(factory, cfg, {"audience": "all", "spins": "x"}), "invalid_spins", "non-numeric tickets")
    await raises(bulk.run(factory, cfg, {"audience": "vip", "spins": 1}), "invalid_audience", "unknown audience")
    await raises(bulk.run(factory, cfg, {"audience": "list", "spins": 1, "refs": []}), "no_recipients", "empty list")
    await raises(bulk.run(factory, cfg, {"audience": "list", "spins": 1, "refs": [str(i) for i in range(5001)]}),
                 "too_many_refs", "more than 5000 refs")
    await raises(bulk.run(factory, cfg, {"audience": "all", "spins": 1, "batch_id": "bad id!"}), "invalid_batch_id", "bad client batch id")
    await raises(bulk.run(factory, cfg, {"audience": "list", "spins": 1, "refs": ["@nobody"]}), "no_recipients", "real run with nobody matched")

    print("bulk: refs resolver")
    refs = ["ms_c3", "@Alice", "bob", "100004", "3", "@nobody", "999999", "ms_zzz", "evil", "", " 100006 "]
    async with factory() as s:
        found, unresolved = await bulk.resolve_refs(s, bulk.split_refs(refs))
    ok(found["ms_c3"]["user_id"] == 3 and found["@Alice"]["user_id"] == 1 and found["bob"]["user_id"] == 2,
       "ms_ id, @username and plain username (case-insensitive) resolve")
    ok(found["100004"]["user_id"] == 4 and found["100006"]["user_id"] == 6, "numeric telegram id resolves (whitespace trimmed)")
    ok(found["3"]["user_id"] == 3, "numeric internal user id resolves")
    ok(unresolved == ["@nobody", "999999", "ms_zzz"], f"unresolved refs reported in order: {unresolved}")
    out = await bulk.run(factory, cfg, {"audience": "list", "refs": "ms_c3 3 @alice\nevil, @nobody", "spins": 1, "dry_run": True})
    ok(out["matched"] == 2 and out["banned_skipped"] == 1 and out["unresolved"] == ["@nobody"],
       "list: duplicates merged, banned skipped and counted, unresolved returned (free-text refs accepted)")
    async with factory() as s:
        ok(await bulk.resolve_user_id(s, "@evil") == 5 and await bulk.resolve_user_id(s, "") is None
           and await bulk.resolve_user_id(s, "ms_a1") == 1, "single resolver (used by the one-user grant) still finds banned users")

    print("bulk: real grant and idempotency")
    first = await bulk.run(factory, cfg, {"audience": "all", "spins": 2, "comment": "  hi\n there  ", "batch_id": "retry-1"})
    ok(first["granted"] == 6 and first["already"] == 0 and first["batch_id"] == "retry-1", "first run grants all 6")
    ok(sorted(first["granted_ids"]) == [1, 2, 3, 4, 6, 7] and first["comment"] == "hi there", "granted ids returned; comment normalised")
    ok(await credits(5) == 0 and await credits_all((1, 2, 3, 4, 6, 7), 2), "credits written; banned user got none")
    ok((await q("select reason, key from ext_kiro_wheel_grants where user_id=1"))[0]["key"] == "bulk:retry-1:1", "ledger key bulk:{batch}:{user}, reason bulk")
    ok((await q("select reason from ext_kiro_wheel_grants where user_id=1"))[0]["reason"] == "bulk", "reason is 'bulk'")
    second = await bulk.run(factory, cfg, {"audience": "all", "spins": 2, "batch_id": "retry-1"})
    ok(second["granted"] == 0 and second["already"] == 6 and second["granted_ids"] == [], "same batch_id again grants nothing")
    ok(await credits_all((1, 2, 3, 4, 6, 7), 2), "credits unchanged after the retry")
    row = (await q("select * from ext_kiro_wheel_batches where batch_id='retry-1'"))[0]
    ok((row["matched"], row["granted"], row["skipped"], row["kind"], row["audience"], row["comment"]) == (6, 6, 0, "bulk", "all", "hi there"),
       "batch row: matched 6, granted 6, skipped 0")
    auto = await bulk.run(factory, cfg, {"audience": "trial", "spins": 1})
    ok(len(auto["batch_id"]) == 16 and auto["granted"] == 1 and await credits(2) == 3, "server-generated 16-char batch id, second batch adds")
    big = "x" * 500
    ok(len((await bulk.run(factory, cfg, {"audience": "trial", "spins": 1, "comment": big}))["comment"]) == 200, "comment limited to 200 chars")
    async with factory() as s:
        hist = await bulk.history(s)
    ok(len(hist) == 3 and hist[0]["audience"] == "trial" and hist[-1]["batch_id"] == "retry-1", "history: newest first")

    print("bulk: cap")
    await exec_("delete from ext_kiro_wheel_credits")
    await exec_("insert into ext_kiro_wheel_credits (user_id, spins) values (3, 4), (4, 1)")
    capped = await bulk.run(factory, cfg, {"audience": "paid", "spins": 3, "batch_id": "cap-1"})
    ok(await credits(3) == 5 and await credits(4) == 4, "cap 5 clips user 3 (4+3 -> 5), user 4 gets 1+3")
    ok(capped["clipped"] == 1 and capped["granted"] == 2, "clipped counted")
    ok((await q("select spins from ext_kiro_wheel_grants where key='bulk:cap-1:3'"))[0]["spins"] == 3, "ledger keeps the full amount")
    await bulk.run(factory, cfg, {"audience": "paid", "spins": 3, "batch_id": "cap-2", "ignore_cap": True})
    ok(await credits(3) == 8 and await credits(4) == 7, "ignore_cap adds past the limit")

    print("bulk: notifications")
    sent: list[int] = []

    async def send(tg: int) -> None:
        if tg == 100002:
            raise RuntimeError("blocked by user")
        sent.append(tg)

    res = await bulk.notify_many(factory, [1, 2, 3, 99], send, per_second=1000)
    ok(res == {"sent": 2, "failed": 1} and sorted(sent) == [100001, 100003], "notify_many: failures swallowed, unknown users skipped")

    # ------------------------------------------------------------ promo
    print("promo: mapping validation")
    await exec_("insert into promo_codes (code) values ('Spring'), ('WINTER'), ('NEWYEAR')")
    async with factory() as s:
        try:
            await promo.upsert_mapping(s, {"code": "ghost", "spins": 1})
            ok(False, "unknown code must be rejected")
        except WheelError as exc:
            ok(exc.code == "promo_not_found", "unknown code -> promo_not_found")
        for bad, code in (({"code": "spring", "spins": 0}, "invalid_spins"), ({"code": "spring", "spins": 101}, "invalid_spins"),
                          ({"code": "  "}, "invalid_promo_code"), ({"code": "a b", "spins": 1}, "invalid_promo_code")):
            try:
                await promo.upsert_mapping(s, bad)
                ok(False, f"{bad} must fail")
            except WheelError as exc:
                ok(exc.code == code, f"{bad} -> {code}")
        saved = await promo.upsert_mapping(s, {"code": " spring ", "spins": 3, "note": "  весна "})
        await s.commit()
    ok(saved["code"] == "SPRING" and saved["ignore_cap"] is True and saved["active"] is True, "code stored upper-case, defaults ignore_cap=True active=True")
    ok((await q("select code from ext_kiro_wheel_promo"))[0]["code"] == "SPRING", "row stored upper-case; matched against mixed-case Core code")
    async with factory() as s:
        await promo.upsert_mapping(s, {"code": "winter", "spins": 2, "ignore_cap": False})
        await promo.upsert_mapping(s, {"code": "newyear", "spins": 1})
        await s.commit()

    pay = lambda uid, code_id: exec_("insert into promo_code_activations (promo_code_id, user_id) values (:c, :u)", c=code_id, u=uid)  # noqa: E731
    await exec_("delete from ext_kiro_wheel_credits")
    await exec_("delete from ext_kiro_wheel_grants")
    # activation before the link existed (1 hour ago) must never pay
    await exec_("insert into promo_code_activations (promo_code_id, user_id, activated_at) values (1, 1, now() - interval '1 hour')")

    notices: list[list[tuple[int, str, int]]] = []

    async def notify(items):
        notices.append(list(items))

    print("promo: sync")
    r0 = await promo.sync_promo_tickets(factory, cfg, notify)
    ok(r0["granted"] == 0 and notices == [] and await count("ext_kiro_wheel_grants") == 0, "activation before linking is ignored")
    await pay(2, 1)  # SPRING by user 2 (3 tickets)
    await pay(3, 2)  # WINTER by user 3 (2, capped)
    await exec_("insert into ext_kiro_wheel_credits (user_id, spins) values (3, 5), (2, 5)")
    r1 = await promo.sync_promo_tickets(factory, cfg, notify)
    ok(r1["granted"] == 2 and r1["spins"] == 5 and r1["codes"] == ["SPRING", "WINTER"], "first sync grants both new activations")
    ok(await credits(2) == 8, "SPRING ignores the cap (5 + 3 = 8)")
    ok(await credits(3) == 5, "WINTER honours the cap (5 stays 5)")
    ok(sorted(notices[0]) == [(2, "SPRING", 3), (3, "WINTER", 2)], "notify gets (user, code, tickets) for new grants")
    g = (await q("select reason, key from ext_kiro_wheel_grants where user_id=2"))[0]
    ok(g["reason"] == "promo" and g["key"].startswith("promo:"), "ledger row promo:{activation_id}, reason promo")
    r2 = await promo.sync_promo_tickets(factory, cfg, notify)
    ok(r2["granted"] == 0 and len(notices) == 1 and await credits(2) == 8, "second run: nothing granted, nobody notified twice")

    await pay(4, 1)
    await pay(4, 3)  # same user, two different codes -> both
    r3 = await promo.sync_promo_tickets(factory, cfg, notify)
    ok(r3["granted"] == 2 and await credits(4) == 4, "user with two codes gets both (3 + 1)")
    await pay(4, 1)  # same code again by the same user (a second activation row) -> its own grant
    await promo.sync_promo_tickets(factory, cfg, notify)
    ok(await credits(4) == 7, "every activation row pays once")

    print("promo: inactive, re-activation, disabled plugin")
    async with factory() as s:
        await promo.upsert_mapping(s, {"code": "WINTER", "spins": 2, "ignore_cap": False, "active": False})
        await s.commit()
    await pay(1, 2)
    ok((await promo.sync_promo_tickets(factory, cfg, notify))["granted"] == 0 and await credits(1) == 0, "inactive link pays nothing")
    async with factory() as s:
        await promo.upsert_mapping(s, {"code": "WINTER", "spins": 2, "ignore_cap": False, "active": True})
        await s.commit()
    ok((await promo.sync_promo_tickets(factory, cfg, notify))["granted"] == 0, "turning a link back on does not pay the idle period retroactively")
    await pay(1, 2)
    ok((await promo.sync_promo_tickets(factory, cfg, notify))["granted"] == 1 and await credits(1) == 2, "activation after re-enabling pays")
    await pay(5, 1)
    off = await promo.sync_promo_tickets(factory, {**cfg, "enabled": False}, notify)
    ok(off.get("skipped") == "disabled" and await credits(5) == 0, "disabled plugin: nothing granted")
    on = await promo.sync_promo_tickets(factory, None, notify)  # loads config itself; DB config row absent -> disabled default
    ok(on.get("skipped") == "disabled", "config loaded from the database when not passed (default: wheel off)")
    await exec_("insert into ext_kiro_wheel_config (id, data) values (1, cast(:d as jsonb))", d='{"enabled": true, "max_bonus_spins": 5}')
    ok((await promo.sync_promo_tickets(factory, None, notify))["granted"] == 1 and await credits(5) == 3, "enabled later: the pending activation is paid then")

    print("promo: concurrency")
    for uid in range(100, 120):
        await exec_("insert into users values (:a, :b, :c, :d, false)", a=uid, b=uid + 500000, c=f"u{uid}", d=f"ms_{uid}")
        await pay(uid, 3)  # NEWYEAR, 1 ticket
    notices.clear()
    results = await asyncio.gather(*(promo.sync_promo_tickets(factory, cfg, notify) for _ in range(4)))
    ok(sum(r["granted"] for r in results) == 20, f"4 concurrent runs grant 20 in total ({[r['granted'] for r in results]})")
    ok(sum(len(n) for n in notices) == 20 and len({t[0] for n in notices for t in n}) == 20, "each recipient notified exactly once")
    ok(await credits_all(range(100, 120), 1), "no double credit")

    print("promo: stats, delete, event scheduling")
    async with factory() as s:
        listing = {m["code"]: m for m in await promo.list_mappings(s)}
    ok(listing["SPRING"]["in_shop"] and listing["SPRING"]["activations"] == 4 and listing["SPRING"]["granted"] == 12,
       f"stats from Core + ledger: {listing['SPRING']}")
    ok(listing["NEWYEAR"]["granted"] == 21, "ledger total per code")
    await exec_("delete from promo_codes where code='WINTER'")
    async with factory() as s:
        ok(not {m["code"]: m for m in await promo.list_mappings(s)}["WINTER"]["in_shop"], "link to a code removed from Minishop is flagged")
        ok(await promo.delete_mapping(s, "newyear") and not await promo.delete_mapping(s, "newyear"), "delete mapping")
        await s.commit()
    ok("NEWYEAR" not in [m["code"] for m in await promo_list(factory)], "mapping removed")
    await pay(6, 1)
    notices.clear()
    tasks: list[asyncio.Task] = []
    promo.schedule_sync(lambda: factory, notify, lambda c: tasks.append(asyncio.ensure_future(c)), delay=0.05)
    await asyncio.gather(*tasks)
    ok(await credits(6) == 3 and len(notices) == 1, "event hook: delayed sync pays the new activation")

    def boom():
        raise RuntimeError("no factory")

    tasks.clear()
    promo.schedule_sync(boom, notify, lambda c: tasks.append(asyncio.ensure_future(c)), delay=0)
    await asyncio.gather(*tasks)
    ok(True, "event hook never raises")

    await engine.dispose()
    server.cleanup()
    smoke_real_package()
    print(f"\n{PASSED} checks passed")


async def promo_list(factory):
    async with factory() as s:
        return await promo.list_mappings(s)


def smoke_real_package() -> None:
    """Load the real __init__ against stubbed Core: wiring (routes, jobs, event) and the HTML-escaped messages."""
    try:
        import aiohttp  # noqa: F401
        from aiohttp import web
    except ImportError:
        print("  skip  real package smoke (aiohttp not installed)")
        return

    class Loose(types.ModuleType):
        def __getattr__(self, name):
            if name.startswith("__"):
                raise AttributeError(name)
            value = MagicMock(name=f"{self.__name__}.{name}")
            setattr(self, name, value)
            return value

    class Rec:
        def __init__(self, **kw):
            self.__dict__.update(kw)

    class Plugin:
        pass

    subscriptions: list[tuple[str, Any]] = []
    saved = {k: sys.modules.get(k) for k in list(sys.modules) if k.startswith(("bot", "kiro_wheel_real"))}
    for name in ("bot", "bot.app", "bot.app.web", "bot.app.web.context", "bot.app.web.session", "bot.infra", "bot.infra.events",
                 "bot.plugins", "bot.plugins.extensions", "bot.plugins.extensions.contracts", "bot.plugins.spec"):
        sys.modules[name] = Loose(name)
    sys.modules["bot.infra.events"].PROMO_CODE_APPLIED = "promo_code.applied"
    sys.modules["bot.infra.events"].subscribe = lambda ev, h: subscriptions.append((ev, h))
    c = sys.modules["bot.plugins.extensions.contracts"]
    c.JobHandler, c.DurableSubscription, c.ExtensionContributions = Rec, Rec, Rec
    sp = sys.modules["bot.plugins.spec"]
    sp.Plugin, sp.WEB_SCOPE_WEBAPP, sp.PluginContext = Plugin, "webapp", object
    # logic/storage were stubbed for the DB tests above; the real package reuses those stubs for Core services
    spec = importlib.util.spec_from_file_location(
        "kiro_wheel_real", BACKEND / "kiro_wheel" / "__init__.py", submodule_search_locations=[str(BACKEND / "kiro_wheel")]
    )
    real = importlib.util.module_from_spec(spec)
    sys.modules["kiro_wheel_real"] = real
    spec.loader.exec_module(real)

    plugin = real.plugin
    ok(plugin.version == "1.11.0", "KiroWheelPlugin.version is 1.11.0")
    defaults = sys.modules["kiro_wheel_real.storage"].DEFAULT_CONFIG
    options = {"layout": "native", "width": 85, "ratio": "16/9", "format": "jpeg", "visible": False, "top": "#ffffff"}
    saved = real.clean_config({"banner_options": options}, defaults)
    ok(real._theme(saved)["banner_options"] == options, "banner options reach the public theme")
    ok(real.clean_config({"enabled": True}, saved)["banner_options"] == options, "unrelated changes preserve banner")
    ok(real._theme(defaults)["banner_options"] == {}, "old banners keep original rendering")
    for bad in [{"width": 101}, {"quality": 0}, {"height": True}, {"visible": "false"},
                {"ratio": "bad"}, {"top": "url(x)"}, {"format": "svg"}, {"action": "x"*33}, {"unknown": 1}]:
        try:
            real.clean_config({"banner_options": bad}, defaults)
        except real.WheelError as exc:
            ok(exc.code == "invalid_banner", f"rejected invalid banner {bad}")
        else:
            raise AssertionError(bad)
    ctx = SimpleNamespace(require_session_factory=lambda: None)
    plugin.setup(ctx)
    ok(subscriptions and subscriptions[0][0] == "promo_code.applied", "setup() subscribes to promo_code.applied")
    ext = plugin.extensions(ctx)
    jobs = {j.id: j for j in ext.jobs}
    ok(jobs["promo-tickets-sync"].interval_seconds == 60 and "payment-spins" in jobs, "periodic job promo-tickets-sync (60 s) declared next to payment-spins")
    ok(ext.permissions == frozenset({"rewards.days", "rewards.traffic", "rewards.balance"}), "permissions unchanged")
    app = web.Application()
    plugin.setup_web(ctx, app, scope="webapp")
    routes = {(r.method, getattr(r.resource, "canonical", "")) for r in app.router.routes()}
    for want in (("POST", "/api/admin/kiro-wheel/spins/bulk"), ("GET", "/api/admin/kiro-wheel/spins/bulk/history"),
                 ("GET", "/api/admin/kiro-wheel/promo"), ("POST", "/api/admin/kiro-wheel/promo"),
                 ("DELETE", "/api/admin/kiro-wheel/promo/{code}")):
        ok(want in routes, f"route {want[0]} {want[1]}")
    msg, as_html = real._spins_message(5, "bulk", "<b>акция</b> & ко")
    ok(as_html and "&lt;b&gt;акция&lt;/b&gt; &amp; ко" in msg and "5 бонусных вращений" in msg, "bulk message: comment is HTML-escaped")
    msg, as_html = real._spins_message(2, "promo", "A<B")
    ok(as_html and "<code>A&lt;B</code>" in msg and "+2 билета" in msg, "promo message: code escaped, plural form")
    msg, as_html = real._spins_message(1, "admin")
    ok(not as_html and "Вам подарок" in msg, "single admin grant message unchanged (plain text)")
    ok(not real._spins_message(1, "payment")[1], "payment message unchanged (plain text)")
    ok([real._tickets_word(n) for n in (1, 2, 5, 11, 21, 12)] == ["билет", "билета", "билетов", "билетов", "билет", "билетов"], "ticket plural forms")

    for k in [k for k in sys.modules if k.startswith(("bot", "kiro_wheel_real"))]:
        del sys.modules[k]
    sys.modules.update({k: v for k, v in saved.items() if v is not None})


asyncio.run(main())
