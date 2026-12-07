"""World-scoped inspection feed and short-lived Pixel Streaming player grants."""

import asyncio
import hashlib
import hmac
import math
import os
import time
from pathlib import Path
from uuid import UUID

from fastapi import APIRouter, Depends, Header, HTTPException, Request, Response, WebSocket, WebSocketDisconnect
from sqlalchemy import text
from websockets.asyncio.client import connect
from websockets.exceptions import ConnectionClosed

from .catalog import asset, scene_nav
from .generated_scene import GENERATED_SCENE
from .local_unreal import local_unreal
from .resident_visuals import distinct_appearances


def configured_slot():
    """A deployment allocates one native process and signaller to each world."""
    world = os.getenv("COFATE_UNREAL_WORLD_ID")
    secret = os.getenv("COFATE_UNREAL_BRIDGE_TOKEN", "")
    if not world or len(secret) < 32:
        return None
    try:
        return UUID(world), secret.encode()
    except ValueError:
        return None


def signature(secret, world, expires):
    return hmac.new(
        secret, f"cofate-player:{world}:{expires}".encode(), hashlib.sha256
    ).hexdigest()


def valid_player(slot, cookie):
    expiry, _, mac = cookie.partition(".")
    if (
        not slot or not expiry.isascii() or not expiry.isdigit() or len(expiry) > 10
        or len(mac) != 64 or not mac.isascii()
    ):
        return False
    expires = int(expiry)
    return expires >= time.time() and hmac.compare_digest(mac, signature(slot[1], slot[0], expires))


async def relay_local_player(player, port):
    """Keep the private signalling port behind the authenticated workbench."""
    async with connect(f"ws://127.0.0.1:{port}/", proxy=None, open_timeout=3) as peer:
        await player.accept()

        async def toward_renderer():
            while True:
                await peer.send(await player.receive_text())

        async def toward_browser():
            async for message in peer:
                if isinstance(message, str):
                    await player.send_text(message)

        tasks = [asyncio.create_task(toward_renderer()), asyncio.create_task(toward_browser())]
        try:
            done, _ = await asyncio.wait(tasks, return_when=asyncio.FIRST_COMPLETED)
            for task in done:
                task.result()
        finally:
            for task in tasks:
                task.cancel()
            await asyncio.gather(*tasks, return_exceptions=True)


def local_catalogue():
    return os.getenv("COFATE_UNREAL_LOCAL_PLAYER") == "1" and bool(os.getenv("COFATE_UNREAL_LOCAL_CATALOG"))


def local_player_origin(player):
    host = player.headers.get("host")
    return (
        os.getenv("COFATE_UNREAL_LOCAL_PLAYER") == "1"
        and host in ("127.0.0.1:5173", "localhost:5173")
        and player.headers.get("origin") == f"http://{host}"
    )


def add_furniture_contacts(frame):
    """Project model-aligned contacts without exposing the private world state."""
    residents = [a for a in frame["agents"] if a.get("posture") in ("seated", "reclined")]
    if not residents:
        return frame
    try:
        contacts = [
            v for v in scene_nav(frame["asset_id"])["interactions"].values()
            if v.get("posture") in ("seated", "reclined")
        ]
    except (KeyError, TypeError):
        return frame
    for actor in residents:
        contact = next((v for v in contacts if v["posture"] == actor["posture"]
                        and math.dist(v["dock"], actor["position"]) < .06
                        and (v["posture"] == "reclined" or actor.get("seat") == v.get("seat"))), None)
        if contact is None:
            continue
        actor["transfer"] = contact["approach"]
        target = {"typing": "keyboard", "reading": "book"}.get(actor.get("action"))
        if target in contact:
            actor["hand_contact"] = contact[target]
        if contact["posture"] == "reclined":
            x, z = contact["dock"]
            actor["bed"] = contact.get("bed", [x, contact["height"], z])
        if "ladder" in contact:
            actor.update(ladder=contact["ladder"], ladder_heading=contact["ladder_heading"])
    return frame


def routes(transaction, accessible, engine):
    router = APIRouter()

    @router.get("/api/worlds/{wid}/renderer")
    def renderer(wid: UUID, request: Request, response: Response, ctx=Depends(transaction)):
        world = accessible(ctx, wid)
        response.headers["Cache-Control"] = "no-store"
        if world["scene_id"] == GENERATED_SCENE or (asset("scene", world["scene_id"]) or {}).get("web"):
            return {"engine": "web"}
        path = "/unreal-player/"
        slot = None
        reason = "Unreal 串流尚未为此世界提供"
        if world["role"] in ("OWNER", "EDITOR"):
            if local_catalogue():
                scene = ctx[0].scalar(text("""
                    SELECT COALESCE(NULLIF(state->>'asset_id', ''), 'university-dormitory')
                    FROM world_runtime WHERE world_id = :wid
                    """), {"wid": wid})
                allocated, reason = local_unreal.acquire(wid, scene)
                if allocated:
                    slot = (allocated.world, allocated.secret)
                    path = f"/unreal-player/{allocated.client_path}/"
            else:
                slot = configured_slot()
        if not slot or slot[0] != wid:
            if local_catalogue() or os.getenv("COFATE_RENDER_MODE", "preview") == "unreal":
                return {"engine": "unavailable", "reason": reason}
            return {"engine": "web"}
        expires = int(time.time()) + 900
        response.set_cookie(
            "cofate_unreal_slot" if local_catalogue() else "cofate_unreal",
            f"{expires}.{signature(slot[1], wid, expires)}",
            path=path,
            httponly=True,
            secure=not (
                os.getenv("COFATE_UNREAL_ALLOW_HTTP") == "1"
                and request.url.scheme == "http"
                and request.url.hostname in ("127.0.0.1", "localhost", "::1")
            ),
            samesite="strict",
            max_age=900,
        )
        return {"engine": "unreal", "player": path}

    @router.get("/internal/unreal/player-auth", status_code=204)
    def player_auth(request: Request, x_player_cookie: str = Header(default="")):
        slot = configured_slot()
        cookie = x_player_cookie or request.cookies.get("cofate_unreal", "")
        if not valid_player(slot, cookie):
            raise HTTPException(401, "Player session expired")
        return Response(status_code=204)

    @router.websocket("/unreal-player/")
    async def local_player(player: WebSocket):
        if (
            not local_player_origin(player)
            or local_catalogue()
            or not valid_player(configured_slot(), player.cookies.get("cofate_unreal", ""))
        ):
            await player.close(code=1008)
            return
        try:
            await relay_local_player(player, 8880)
            await player.close()
        except WebSocketDisconnect:
            pass
        except (OSError, TimeoutError, ConnectionClosed):
            await player.close(code=1013)

    @router.websocket("/unreal-player/{handle}/")
    async def local_catalogue_player(player: WebSocket, handle: UUID):
        if not local_catalogue() or not local_player_origin(player):
            await player.close(code=1008)
            return
        cookie = player.cookies.get("cofate_unreal_slot", "")
        slot = local_unreal.attach(handle, lambda grant: valid_player(grant, cookie))
        if not slot:
            await player.close(code=1008)
            return
        try:
            await asyncio.to_thread(slot.ready.wait, 9)
            if slot.player_port is None:
                await player.close(code=1013)
                return
            await relay_local_player(player, slot.player_port)
            await player.close()
        except WebSocketDisconnect:
            pass
        except (OSError, TimeoutError, ConnectionClosed):
            await player.close(code=1013)
        finally:
            local_unreal.detach(slot)

    @router.post("/api/worlds/{wid}/renderer/heartbeat", status_code=204)
    def heartbeat(wid: UUID, ctx=Depends(transaction)):
        world = accessible(ctx, wid)
        if local_catalogue():
            if world["role"] not in ("OWNER", "EDITOR") or not local_unreal.heartbeat(wid):
                raise HTTPException(404, "Renderer slot unavailable")
            return Response(status_code=204)
        slot = configured_slot()
        if not slot or slot[0] != wid or world["role"] not in ("OWNER", "EDITOR"):
            raise HTTPException(404, "Renderer slot unavailable")
        lease = os.getenv("COFATE_UNREAL_LEASE_FILE")
        if lease:
            try:
                Path(lease).touch()
            except OSError as exc:
                raise HTTPException(503, "Unreal 调度器租约不可用") from exc
        return Response(status_code=204)

    @router.get("/internal/unreal/{wid}/frame")
    def frame(wid: UUID, response: Response, authorization: str = Header(default="")):
        if local_catalogue():
            secret = local_unreal.credential(wid)
        else:
            slot = configured_slot()
            secret = slot[1] if slot and slot[0] == wid else None
        if (
            not secret
            or not hmac.compare_digest(authorization.encode(), b"Bearer " + secret)
        ):
            raise HTTPException(401, "Renderer credential required")
        with engine.begin() as db:
            db.execute(
                text("SELECT set_config('cofate.renderer_world', :wid, true)"),
                {"wid": str(wid)},
            )
            row = (
                db.execute(
                    text("SELECT * FROM cofate_render_frame(:wid)"), {"wid": wid}
                )
                .mappings()
                .first()
            )
        if not row:
            raise HTTPException(404, "Renderer world is unavailable")
        response.headers["Cache-Control"] = "no-store"
        frame = row["frame"]
        for actor, look in zip(frame["agents"], distinct_appearances(frame["agents"])):
            actor["appearance"] = look
        return add_furniture_contacts(frame)

    return router
