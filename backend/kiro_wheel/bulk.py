"""Bulk ticket grants: audience resolving, chunked idempotent grants, history, throttled notifications.

The grants themselves go through ``logic.add_bonus_spins`` (the same ledger and cap rules as every other
source of bonus spins), one idempotency key per recipient: ``bulk:{batch_id}:{user_id}``. Re-sending a
request with the same ``batch_id`` therefore grants nothing twice.
"""

from __future__ import annotations

import asyncio
import logging
import re
import uuid
from collections.abc import Awaitable, Callable
from typing import Any

from sqlalchemy import text

from .logic import SEGMENT_LABELS, SEGMENTS, WheelError, add_bonus_spins

logger = logging.getLogger(__name__)

# "all" = every non-banned user, none/trial/paid = the wheel segments (see logic.user_segment), list = explicit refs.
AUDIENCES = ("all", *SEGMENTS, "list")
AUDIENCE_LABELS = {"all": "все пользователи", "list": "список", **SEGMENT_LABELS}
MAX_REFS = 5000
MAX_RECIPIENTS = 20000
CHUNK = 500
COMMENT_MAX = 200
UNCAPPED = 1_000_000
NOTIFY_PER_SECOND = 15
HISTORY_LIMIT = 20
_BATCH_ID = re.compile(r"^[0-9A-Za-z_-]{1,32}$")
_BIGINT_MAX = 2**63 - 1

# Background tasks must be referenced, otherwise the loop may garbage-collect them mid-flight.
_TASKS: set[asyncio.Task] = set()


def spawn(coro: Awaitable[Any]) -> asyncio.Task:
    task = asyncio.ensure_future(coro)
    _TASKS.add(task)
    task.add_done_callback(_TASKS.discard)
    return task


# Segment per user, derived exactly as logic.user_segment does it for one user (latest active subscription:
# no subscription / trial without tariff / paid), but for everybody in one statement. A NULL is_banned
# means "not banned" (nullable column in Core).
_RECIPIENTS_SQL = """
with act as (
    select distinct on (user_id) user_id, provider, status_from_panel, tariff_key
    from subscriptions
    where is_active and end_date > now()
    order by user_id, end_date desc
)
select u.user_id, u.username,
    case
        when a.user_id is null then 'none'
        when btrim(coalesce(a.tariff_key, '')) = ''
             and (lower(btrim(coalesce(a.provider, ''))) = 'trial'
                  or upper(btrim(coalesce(a.status_from_panel, ''))) = 'TRIAL') then 'trial'
        else 'paid'
    end as segment
from users u
left join act a on a.user_id = u.user_id
where not coalesce(u.is_banned, false)
order by u.user_id
"""


def label_of(row: Any) -> str:
    username = str(row["username"] or "").strip()
    return f"@{username}" if username else f"id {row['user_id']}"


def parse_spins(raw: Any) -> int:
    try:
        spins = int(raw or 0)
    except (TypeError, ValueError):
        raise WheelError("invalid_spins") from None
    if not 1 <= spins <= 100:
        raise WheelError("invalid_spins")
    return spins


def clean_comment(raw: Any) -> str:
    return " ".join(str(raw or "").split())[:COMMENT_MAX]


def clean_batch_id(raw: Any) -> str:
    value = str(raw or "").strip()
    if not value:
        return uuid.uuid4().hex[:16]
    if not _BATCH_ID.match(value):
        raise WheelError("invalid_batch_id")
    return value


def split_refs(raw: Any) -> list[str]:
    """Refs from a JSON array or a free-form text (one per line / comma / space), deduplicated, order kept."""
    if isinstance(raw, str):
        items: list[Any] = re.split(r"[\s,;]+", raw)
    elif isinstance(raw, list):
        items = raw
    else:
        items = []
    seen: dict[str, None] = {}
    for item in items:
        ref = str(item).strip()
        if ref:
            seen.setdefault(ref)
    if len(seen) > MAX_REFS:
        raise WheelError("too_many_refs")
    return list(seen)


async def resolve_refs(session: Any, refs: list[str]) -> tuple[dict[str, dict[str, Any]], list[str]]:
    """ref -> user row (user_id, username, is_banned), plus the refs that match nobody.

    Forms: ``ms_...`` (minishop id), ``@username`` / ``username``, a number (internal user id or Telegram id;
    the internal id wins when both exist).
    """
    ms: list[str] = []
    names: dict[str, str] = {}
    nums: dict[str, int] = {}
    for ref in refs:
        if ref.startswith("ms_"):
            ms.append(ref)
        elif ref.lstrip("@") and not ref.lstrip("@").lstrip("-").isdigit():
            names[ref] = ref.lstrip("@").lower()
        else:
            digits = ref.lstrip("@")
            try:
                number = int(digits)
            except ValueError:
                continue
            if abs(number) <= _BIGINT_MAX:
                nums[ref] = number

    cols = "user_id, telegram_id, username, minishop_id, is_banned"
    by_ms: dict[str, Any] = {}
    by_name: dict[str, Any] = {}
    by_uid: dict[int, Any] = {}
    by_tg: dict[int, Any] = {}
    if ms:
        rows = (
            await session.execute(
                text(f"select {cols} from users where minishop_id = any(cast(:v as text[]))"), {"v": ms}
            )
        ).mappings().all()
        by_ms = {r["minishop_id"]: r for r in rows}
    if names:
        rows = (
            await session.execute(
                text(f"select {cols} from users where lower(username) = any(cast(:v as text[]))"),
                {"v": sorted(set(names.values()))},
            )
        ).mappings().all()
        by_name = {str(r["username"]).lower(): r for r in rows}
    if nums:
        values = sorted(set(nums.values()))
        rows = (
            await session.execute(
                text(
                    f"select {cols} from users where user_id = any(cast(:v as bigint[])) "
                    "or telegram_id = any(cast(:v as bigint[]))"
                ),
                {"v": values},
            )
        ).mappings().all()
        for r in rows:
            by_uid[int(r["user_id"])] = r
            if r["telegram_id"] is not None:
                by_tg.setdefault(int(r["telegram_id"]), r)

    found: dict[str, dict[str, Any]] = {}
    unresolved: list[str] = []
    for ref in refs:
        row = None
        if ref in nums:
            row = by_uid.get(nums[ref]) or by_tg.get(nums[ref])
        elif ref in names:
            row = by_name.get(names[ref])
        elif ref.startswith("ms_"):
            row = by_ms.get(ref)
        if row is None:
            unresolved.append(ref)
        else:
            found[ref] = dict(row)
    return found, unresolved


async def resolve_user_id(session: Any, ref: str) -> int | None:
    """One admin-typed reference -> internal user id (banned users included: the single grant allows them)."""
    found, _ = await resolve_refs(session, [ref.strip()] if ref.strip() else [])
    row = next(iter(found.values()), None)
    return int(row["user_id"]) if row else None


async def resolve_recipients(session: Any, audience: str, refs: list[str]) -> dict[str, Any]:
    """Recipients of a bulk grant: ``users`` [{user_id, label}], ``unresolved`` refs, ``banned`` skipped count."""
    if audience not in AUDIENCES:
        raise WheelError("invalid_audience")
    unresolved: list[str] = []
    banned = 0
    users: list[dict[str, Any]] = []
    if audience == "list":
        found, unresolved = await resolve_refs(session, refs)
        seen: set[int] = set()
        for row in found.values():
            uid = int(row["user_id"])
            if uid in seen:
                continue
            seen.add(uid)
            if row["is_banned"]:
                banned += 1
                continue
            users.append({"user_id": uid, "label": label_of(row)})
    else:
        rows = (await session.execute(text(_RECIPIENTS_SQL))).mappings().all()
        users = [
            {"user_id": int(r["user_id"]), "label": label_of(r)}
            for r in rows
            if audience == "all" or r["segment"] == audience
        ]
    if len(users) > MAX_RECIPIENTS:
        raise WheelError("too_many_recipients")
    return {"users": users, "unresolved": unresolved, "banned": banned}


def _summary(plan: dict[str, Any]) -> dict[str, Any]:
    users = plan["users"]
    return {
        "matched": len(users),
        "sample": [u["label"] for u in users[:10]],
        "unresolved": plan["unresolved"][:50],
        "unresolved_count": len(plan["unresolved"]),
        "banned_skipped": plan["banned"],
    }


async def run(factory: Any, config: dict[str, Any], body: dict[str, Any]) -> dict[str, Any]:
    """Dry run or real grant. The result carries ``granted_ids`` (internal, for the notification step)."""
    audience = str(body.get("audience") or "")
    if audience not in AUDIENCES:
        raise WheelError("invalid_audience")
    spins = parse_spins(body.get("spins"))
    comment = clean_comment(body.get("comment"))
    refs = split_refs(body.get("refs")) if audience == "list" else []
    if audience == "list" and not refs:
        raise WheelError("no_recipients")
    dry_run = bool(body.get("dry_run"))
    ignore_cap = bool(body.get("ignore_cap"))
    cap = UNCAPPED if ignore_cap else int(config["max_bonus_spins"])

    async with factory() as session:
        plan = await resolve_recipients(session, audience, refs)
    summary = _summary(plan)
    if dry_run:
        return {"dry_run": True, "spins": spins, "total_spins": spins * summary["matched"], **summary}
    if not plan["users"]:
        raise WheelError("no_recipients")

    batch_id = clean_batch_id(body.get("batch_id"))
    users = plan["users"]
    async with factory() as session:
        await session.execute(
            text(
                "insert into ext_kiro_wheel_batches (batch_id, kind, audience, spins, comment, matched) "
                "values (:b, 'bulk', :a, :s, :c, :m) "
                "on conflict (batch_id) do update set matched = excluded.matched"
            ),
            {"b": batch_id, "a": audience, "s": spins, "c": comment, "m": len(users)},
        )
        await session.commit()

    granted_ids: list[int] = []
    clipped = 0
    for start in range(0, len(users), CHUNK):
        chunk = [u["user_id"] for u in users[start : start + CHUNK]]
        async with factory() as session:
            before = {}
            if not ignore_cap:
                rows = await session.execute(
                    text("select user_id, spins from ext_kiro_wheel_credits where user_id = any(cast(:u as bigint[]))"),
                    {"u": chunk},
                )
                before = {int(r[0]): int(r[1]) for r in rows}
            done = 0
            for uid in chunk:
                added = await add_bonus_spins(
                    session, uid, spins, key=f"bulk:{batch_id}:{uid}", reason="bulk", cap=cap
                )
                if added:
                    done += 1
                    granted_ids.append(uid)
                    if not ignore_cap and before.get(uid, 0) + spins > cap:
                        clipped += 1
            await session.execute(
                text(
                    "update ext_kiro_wheel_batches set granted = granted + :g, "
                    "skipped = matched - (granted + :g) where batch_id = :b"
                ),
                {"g": done, "b": batch_id},
            )
            await session.commit()
    return {
        "dry_run": False,
        "batch_id": batch_id,
        "spins": spins,
        "granted": len(granted_ids),
        "already": len(users) - len(granted_ids),
        "clipped": clipped,
        "granted_ids": granted_ids,
        "comment": comment,
        **summary,
    }


async def history(session: Any) -> list[dict[str, Any]]:
    rows = (
        await session.execute(
            text(
                "select batch_id, created_at, kind, audience, spins, comment, matched, granted, skipped "
                f"from ext_kiro_wheel_batches order by created_at desc, batch_id limit {HISTORY_LIMIT}"
            )
        )
    ).mappings().all()
    return [
        {
            "batch_id": r["batch_id"],
            "at": r["created_at"].isoformat(),
            "kind": r["kind"],
            "audience": r["audience"],
            "audience_label": AUDIENCE_LABELS.get(r["audience"], r["audience"]),
            "spins": r["spins"],
            "comment": r["comment"],
            "matched": r["matched"],
            "granted": r["granted"],
            "skipped": r["skipped"],
        }
        for r in rows
    ]


async def notify_many(
    factory: Any,
    user_ids: list[int],
    send: Callable[[int], Awaitable[None]],
    *,
    per_second: float = NOTIFY_PER_SECOND,
) -> dict[str, int]:
    """Send ``send(telegram_id)`` to every recipient, throttled. Failures are counted and swallowed."""
    sent = failed = 0
    delay = 1.0 / per_second if per_second > 0 else 0.0
    try:
        for start in range(0, len(user_ids), CHUNK):
            async with factory() as session:
                rows = await session.execute(
                    text("select telegram_id from users where user_id = any(cast(:u as bigint[]))"),
                    {"u": user_ids[start : start + CHUNK]},
                )
                targets = [int(r[0]) for r in rows if r[0]]
            for telegram_id in targets:
                try:
                    await send(telegram_id)
                    sent += 1
                except Exception:  # noqa: BLE001 - delivery never touches the grants
                    failed += 1
                await asyncio.sleep(delay)
    except Exception:  # noqa: BLE001
        logger.warning("kiro-wheel: bulk notification run aborted", exc_info=True)
    logger.info("kiro-wheel: bulk notifications sent=%s failed=%s", sent, failed)
    return {"sent": sent, "failed": failed}
