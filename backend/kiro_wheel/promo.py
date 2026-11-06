"""Tickets for Minishop promo code activations.

The owner creates a promo code in Minishop (Core rejects codes without an effect, so it carries some real one)
and links it here to N wheel tickets. Core tables are only read (raw SQL, like ``users`` elsewhere in the plugin).

Granting is ledger-driven instead of event-driven: ``sync_promo_tickets`` looks for activations of linked codes
that have no ``promo:{activation_id}`` row in the grants ledger yet. The in-process event ``promo_code.applied``
and a 60 second job only decide *when* it runs, so a lost event or a crash never loses or doubles a grant.
"""

from __future__ import annotations

import asyncio
import logging
import time
from collections.abc import Awaitable, Callable
from typing import Any

from sqlalchemy import text

from .logic import WheelError, add_bonus_spins

logger = logging.getLogger(__name__)

UNCAPPED = 1_000_000
BATCH = 200
NOTE_MAX = 200
CODE_MAX = 64
LOCK_KEY = "kiro-wheel-promo-sync"

# (user_id, code, spins) of freshly granted activations, delivered after the commit.
Notify = Callable[[list[tuple[int, str, int]]], Awaitable[None]]

_PENDING_SQL = """
select a.activation_id, a.user_id, upper(pc.code) as code, m.spins, m.ignore_cap
from promo_code_activations a
join promo_codes pc on pc.promo_code_id = a.promo_code_id
join ext_kiro_wheel_promo m on upper(pc.code) = m.code
where m.active
  and a.activated_at >= m.created_at
  and not exists (
      select 1 from ext_kiro_wheel_grants g where g.key = 'promo:' || cast(a.activation_id as text)
  )
order by a.activation_id
limit :n
"""


def clean_code(raw: Any) -> str:
    code = str(raw or "").strip().upper()
    if not code or len(code) > CODE_MAX or any(ch.isspace() for ch in code):
        raise WheelError("invalid_promo_code")
    return code


async def list_mappings(session: Any) -> list[dict[str, Any]]:
    rows = (
        await session.execute(
            text(
                """
                select m.code, m.spins, m.ignore_cap, m.active, m.note, m.created_at,
                    exists (select 1 from promo_codes pc where upper(pc.code) = m.code) as in_shop,
                    (select count(*) from promo_code_activations a
                        join promo_codes pc on pc.promo_code_id = a.promo_code_id
                        where upper(pc.code) = m.code and a.activated_at >= m.created_at) as activations,
                    (select coalesce(sum(g.spins), 0) from ext_kiro_wheel_grants g
                        join promo_code_activations a on g.key = 'promo:' || cast(a.activation_id as text)
                        join promo_codes pc on pc.promo_code_id = a.promo_code_id
                        where upper(pc.code) = m.code) as granted
                from ext_kiro_wheel_promo m
                order by m.created_at desc, m.code
                """
            )
        )
    ).mappings().all()
    return [
        {
            "code": r["code"],
            "spins": int(r["spins"]),
            "ignore_cap": bool(r["ignore_cap"]),
            "active": bool(r["active"]),
            "note": r["note"] or "",
            "created_at": r["created_at"].isoformat(),
            "in_shop": bool(r["in_shop"]),
            "activations": int(r["activations"]),
            "granted": int(r["granted"]),
        }
        for r in rows
    ]


async def upsert_mapping(session: Any, body: dict[str, Any]) -> dict[str, Any]:
    code = clean_code(body.get("code"))
    try:
        spins = int(body.get("spins") or 0)
    except (TypeError, ValueError):
        raise WheelError("invalid_spins") from None
    if not 1 <= spins <= 100:
        raise WheelError("invalid_spins")
    ignore_cap = bool(body.get("ignore_cap", True))
    active = bool(body.get("active", True))
    note = " ".join(str(body.get("note") or "").split())[:NOTE_MAX]
    exists = await session.scalar(
        text("select 1 from promo_codes where upper(code) = :c limit 1"), {"c": code}
    )
    if not exists:
        raise WheelError("promo_not_found", 404)
    # created_at is the "linked since" mark: only later activations pay out. It is kept on edits, and moved
    # to now() when a switched-off link is turned on again, so nothing from the idle period pays out at once.
    await session.execute(
        text(
            "insert into ext_kiro_wheel_promo (code, spins, ignore_cap, active, note) "
            "values (:c, :s, :i, :a, :n) "
            "on conflict (code) do update set spins = excluded.spins, ignore_cap = excluded.ignore_cap, "
            "note = excluded.note, active = excluded.active, "
            "created_at = case when not ext_kiro_wheel_promo.active and excluded.active "
            "then now() else ext_kiro_wheel_promo.created_at end"
        ),
        {"c": code, "s": spins, "i": ignore_cap, "a": active, "n": note},
    )
    return {"code": code, "spins": spins, "ignore_cap": ignore_cap, "active": active, "note": note}


async def delete_mapping(session: Any, code: str) -> bool:
    result = await session.execute(
        text("delete from ext_kiro_wheel_promo where code = :c"), {"c": clean_code(code)}
    )
    return result.rowcount == 1


async def sync_promo_tickets(
    factory: Any,
    config: dict[str, Any] | None,
    notify: Notify | None,
    *,
    budget_seconds: float = 40.0,
) -> dict[str, Any]:
    """Grant tickets for every not yet paid activation of a linked, active code. Safe to run any time, anywhere.

    One transaction per batch. A transaction-scoped advisory lock serialises concurrent runs (a second run waits,
    then finds nothing left to do), and the ledger primary key is the final guard. Only a grant that was really
    inserted (``add_bonus_spins`` returned True) is reported to ``notify``.
    """
    if config is None:
        from .storage import load_config

        async with factory() as session:
            config = await load_config(session)
    if not config.get("enabled"):
        return {"skipped": "disabled", "granted": 0}
    cap = int(config["max_bonus_spins"])
    deadline = time.monotonic() + budget_seconds
    granted: list[tuple[int, str, int]] = []
    while True:
        async with factory() as session:
            await session.execute(text("select pg_advisory_xact_lock(hashtext(:k))"), {"k": LOCK_KEY})
            rows = (await session.execute(text(_PENDING_SQL), {"n": BATCH})).mappings().all()
            batch: list[tuple[int, str, int]] = []
            for r in rows:
                added = await add_bonus_spins(
                    session,
                    int(r["user_id"]),
                    int(r["spins"]),
                    key=f"promo:{r['activation_id']}",
                    reason="promo",
                    cap=UNCAPPED if r["ignore_cap"] else cap,
                )
                if added:
                    batch.append((int(r["user_id"]), str(r["code"]), int(r["spins"])))
            await session.commit()
        granted.extend(batch)
        if len(rows) < BATCH or time.monotonic() > deadline:
            break
    if granted and notify is not None:
        try:
            await notify(granted)
        except Exception:  # noqa: BLE001 - delivery never undoes a grant
            logger.warning("kiro-wheel: promo ticket notification skipped", exc_info=True)
    return {
        "granted": len(granted),
        "spins": sum(s for _, _, s in granted),
        "codes": sorted({c for _, c, _ in granted}),
    }


def schedule_sync(
    factory_getter: Callable[[], Any],
    notify: Notify | None,
    spawn: Callable[[Awaitable[Any]], Any],
    delay: float = 2.0,
) -> None:
    """Fire-and-forget run after ``delay`` seconds (the event fires before Core commits). Never raises."""

    async def later() -> None:
        try:
            await asyncio.sleep(delay)
            await sync_promo_tickets(factory_getter(), None, notify)
        except Exception:  # noqa: BLE001
            logger.warning("kiro-wheel: promo ticket sync after event failed", exc_info=True)

    try:
        spawn(later())
    except Exception:  # noqa: BLE001
        logger.warning("kiro-wheel: could not schedule promo ticket sync", exc_info=True)
