"""Single-GPU scheduler for packaged Unreal scenes on the local workbench."""

import json
import logging
import os
import re
import secrets
import shutil
import subprocess
from dataclasses import dataclass
from pathlib import Path
from tempfile import TemporaryDirectory
from threading import Event, RLock, Thread
from time import monotonic
from uuid import UUID, uuid4


log = logging.getLogger(__name__)
HIDDEN = subprocess.CREATE_NO_WINDOW if os.name == "nt" else 0


@dataclass
class Slot:
    world: UUID
    scene: str
    level: str
    client_path: UUID
    secret: bytes
    directory: TemporaryDirectory
    signal: subprocess.Popen
    last_seen: float
    ready: Event
    renderer: subprocess.Popen | None = None
    player_port: int | None = None
    viewers: int = 0


class LocalUnreal:
    def __init__(self):
        self.lock = RLock()
        self.slot = None
        self.shutdown = Event()

    def start(self):
        self.shutdown.clear()
        self.sweeper = Thread(target=self.reap, daemon=True, name="unreal-idle")
        self.sweeper.start()

    def close(self):
        self.shutdown.set()
        with self.lock:
            if self.slot:
                self.release()
        self.sweeper.join(timeout=2)

    def reap(self):
        while not self.shutdown.wait(2):
            with self.lock:
                if self.slot and monotonic() - self.slot.last_seen > 45:
                    self.release()

    def release(self):
        slot, self.slot = self.slot, None
        slot.ready.set()
        for process in (slot.renderer, slot.signal):
            if process is not None and process.poll() is None:
                process.kill()
                process.wait(timeout=5)
        slot.directory.cleanup()

    def acquire(self, world, scene):
        """Return a slot or a user-visible reason the requested map is unavailable."""
        try:
            manifest = Path(os.environ["COFATE_UNREAL_LOCAL_CATALOG"])
            executable = Path(os.environ["COFATE_UNREAL_LOCAL_EXE"]).resolve(strict=True)
            infrastructure = Path(os.environ["COFATE_UNREAL_LOCAL_INFRA"]).resolve(strict=True)
            level = json.loads(manifest.read_text(encoding="utf-8")).get(scene)
            if not level or not re.fullmatch(r"/Game/COFATE/Maps/[A-Za-z0-9_]+", level):
                return None, "这个场景还没有可用的 Unreal 关卡"
            if not executable.is_file() or not infrastructure.is_dir() or not shutil.which("node"):
                raise OSError("packaged renderer, infrastructure or Node unavailable")
        except (OSError, KeyError, ValueError, AttributeError, TypeError):
            log.exception("Invalid local Unreal package settings")
            return None, "本地 Unreal 安装或场景目录不可用"

        with self.lock:
            slot = self.slot
            if slot and (slot.signal.poll() is not None or slot.ready.is_set() and
                         (slot.renderer is None or slot.renderer.poll() is not None)):
                self.release()
                slot = None
            if slot and slot.world == world and slot.scene == scene:
                slot.last_seen = monotonic()
                return slot, ""
            if slot and slot.viewers:
                return None, "Unreal 正在渲染另一个世界，退出那个世界后即可连接"
            if slot:
                self.release()

            directory = TemporaryDirectory(prefix="cofate-unreal-")
            ready = Path(directory.name) / "signalling.json"
            script = Path(__file__).resolve().parents[1] / "deploy" / "run_local_signalling.cjs"
            try:
                signal = subprocess.Popen(
                    ["node", str(script), str(infrastructure), str(ready)],
                    creationflags=HIDDEN,
                )
            except OSError:
                directory.cleanup()
                log.exception("Could not start Unreal signalling")
                return None, "无法启动本地 Unreal 信令"
            slot = Slot(world, scene, level, uuid4(), secrets.token_hex(32).encode(),
                        directory, signal, monotonic(), Event())
            self.slot = slot
            Thread(target=self.launch, args=(slot, executable, ready), daemon=True).start()
            return slot, ""

    def launch(self, slot, executable, ready):
        try:
            deadline = monotonic() + 8
            while not ready.is_file():
                if slot.ready.wait(.1):
                    return
                if slot.signal.poll() is not None or monotonic() >= deadline:
                    raise OSError("local signalling failed to bind")
            ports = json.loads(ready.read_text(encoding="utf-8"))
            with self.lock:
                if self.slot is not slot:
                    return
                environment = dict(os.environ, COFATE_UNREAL_BRIDGE_TOKEN=slot.secret.decode())
                slot.renderer = subprocess.Popen(
                    [
                        str(executable), slot.level, "-RenderOffscreen", "-ForceRes",
                        "-ResX=1600", "-ResY=900", "-AudioMixer", "-CofateStreamBudget",
                        f"-PixelStreamingConnectionURL=ws://127.0.0.1:{int(ports['streamer'])}",
                        "-CofateBackend=http://127.0.0.1:8010",
                        f"-CofateWorld={slot.world}", f"-CofateScene={slot.scene}",
                        "-ini:Engine:[HTTP]:HttpProxyAddress=",
                    ],
                    cwd=executable.parent, env=environment, creationflags=HIDDEN,
                )
                slot.player_port = int(ports["player"])
        except (OSError, ValueError, KeyError):
            log.exception("Could not start local Unreal scene %s", slot.scene)
        finally:
            slot.ready.set()

    def credential(self, world):
        with self.lock:
            return self.slot.secret if self.slot and self.slot.world == world else None

    def heartbeat(self, world):
        with self.lock:
            if not self.slot or self.slot.world != world:
                return False
            self.slot.last_seen = monotonic()
            return True

    def attach(self, handle, authorize):
        with self.lock:
            slot = self.slot
            if not slot or slot.client_path != handle or not authorize((slot.world, slot.secret)):
                return None
            slot.viewers += 1
            return slot

    def detach(self, slot):
        with self.lock:
            slot.viewers -= 1


local_unreal = LocalUnreal()
