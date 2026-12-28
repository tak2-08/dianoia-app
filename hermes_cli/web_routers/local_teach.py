"""hermes-local: making skills by showing (the user's actions or a video), and the notes kept after tasks."""

from __future__ import annotations

from fastapi import APIRouter
from pydantic import BaseModel

from hermes_cli.web_routers.local_center import _Refused, _run_screen

router = APIRouter(prefix="/api/local/center/teach", tags=["local-teach"])


@router.get("")
async def teach_state():
    from browser import teach

    return teach.state()


@router.post("/start")
async def teach_start():
    def _run():
        from browser import space_browser, teach

        teach.start()
        space_browser.ensure("user")
        return teach.state()

    return await _run_screen(_run)


@router.post("/stop")
async def teach_stop():
    from browser import teach

    return {"steps": teach.stop()}


class Video(BaseModel):
    path: str
    provider: str = ""
    model: str = ""
    language: str = "ko"


@router.post("/video")
async def teach_video(body: Video):
    def _run():
        from tools.video_steps import steps_from_video

        try:
            lines, frames = steps_from_video(body.path, body.language, body.provider, body.model)
        except ValueError as exc:
            raise _Refused(str(exc), "bad_video") from exc
        return {"steps": lines, "frames": frames}

    return await _run_screen(_run)


@router.get("/notes")
async def notes():
    def _run():
        from agent import playbooks

        return {"enabled": playbooks.enabled(), "notes": playbooks.all_notes()}

    return await _run_screen(_run)


class Note(BaseModel):
    id: str


@router.post("/notes/remove")
async def note_remove(body: Note):
    def _run():
        from agent import playbooks

        playbooks.remove(body.id)
        return {"ok": True}

    return await _run_screen(_run)


class Switch(BaseModel):
    on: bool


@router.put("/notes/enabled")
async def note_switch(body: Switch):
    def _run():
        from hermes_cli.config import load_config, save_config

        config = load_config()
        config.setdefault("playbooks", {})["enabled"] = body.on
        save_config(config)
        return {"enabled": body.on}

    return await _run_screen(_run)
