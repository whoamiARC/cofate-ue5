"""Start one prepacked Unreal world on viewer demand and reclaim it after idle."""

import argparse
import os
from pathlib import Path
import subprocess
import time
from urllib.parse import urlsplit
from uuid import UUID

from dotenv import load_dotenv


def main():
    load_dotenv()
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("exe", type=Path)
    parser.add_argument("--backend", default="http://127.0.0.1:8010")
    parser.add_argument("--signaller", default="ws://127.0.0.1:8888")
    parser.add_argument("--idle", type=int, default=45)
    parser.add_argument("--environment")
    parser.add_argument("--character")
    parser.add_argument("--scene", help="Stable COFATE asset ID expected by the packaged map")
    parser.add_argument("--map", help="Cooked Unreal level package, for example /Game/COFATE/Maps/Dormitory")
    options = parser.parse_args()
    world = UUID(os.environ["COFATE_UNREAL_WORLD_ID"])
    lease = Path(os.environ["COFATE_UNREAL_LEASE_FILE"]).resolve()
    if len(os.environ.get("COFATE_UNREAL_BRIDGE_TOKEN", "")) < 32:
        parser.error("COFATE_UNREAL_BRIDGE_TOKEN is missing or too short")
    if not options.exe.is_file() or not lease.parent.is_dir() or options.idle < 25:
        parser.error(
            "Provide a packaged executable, an existing lease directory and at least 25 idle seconds"
        )
    executable = options.exe.resolve()
    if os.environ.get("COFATE_RENDER_MODE") == "unreal" or options.scene:
        if not options.scene or not options.map or not options.map.startswith("/Game/"):
            parser.error("A native slot requires --scene and --map from the cooked project")
        if any(path and not path.startswith("/Game/") for path in (options.environment, options.character)):
            parser.error("Optional Blueprint overrides must be asset paths under /Game/")
    command = [
        str(executable),
        *([options.map] if options.map else []),
        "-RenderOffscreen",
        "-ForceRes",
        "-ResX=1600",
        "-ResY=900",
        "-AudioMixer",
        f"-PixelStreamingConnectionURL={options.signaller}",
        f"-CofateBackend={options.backend}",
        f"-CofateWorld={world}",
    ]
    local_hosts = {"127.0.0.1", "::1", "localhost"}
    if all(urlsplit(url).hostname in local_hosts for url in (options.backend, options.signaller)):
        command.append("-ini:Engine:[HTTP]:HttpProxyAddress=")
    if options.environment:
        command.append(f"-CofateEnvironment={options.environment}")
    if options.character:
        command.append(f"-CofateCharacter={options.character}")
    if options.scene:
        command.append(f"-CofateScene={options.scene}")

    process = None
    next_start = 0.0
    try:
        while True:
            if process and process.poll() is not None:
                print(f"Unreal renderer exited ({process.returncode}).", flush=True)
                process = None
                next_start = time.monotonic() + 10
            try:
                viewing = time.time() - lease.stat().st_mtime <= options.idle
            except FileNotFoundError:
                viewing = False
            if viewing and not process and time.monotonic() >= next_start:
                process = subprocess.Popen(
                    command,
                    cwd=executable.parent,
                    creationflags=subprocess.CREATE_NO_WINDOW if os.name == "nt" else 0,
                )
                print(f"Started renderer PID {process.pid}.", flush=True)
            if not viewing and process:
                stop(process)
                process = None
                print("Released idle renderer.", flush=True)
            time.sleep(1)
    except KeyboardInterrupt:
        pass
    finally:
        if process:
            stop(process)


def stop(process):
    process.terminate()
    try:
        process.wait(timeout=8)
    except subprocess.TimeoutExpired:
        process.kill()
        process.wait(timeout=5)


if __name__ == "__main__":
    main()
