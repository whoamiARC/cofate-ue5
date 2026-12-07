"""Exercise the wire protocol with an ephemeral operator-approved local endpoint."""

import json
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from threading import Thread

from test_tenancy import client
from test_tenancy import signing as signing
from test_tenancy import tenant as tenant


def test_custom_stream_and_usage(tenant, monkeypatch):
    seen = []

    class Handler(BaseHTTPRequestHandler):
        def log_message(self, *args):
            pass

        def do_POST(self):
            payload = json.loads(self.rfile.read(int(self.headers["Content-Length"])))
            seen.append((self.path, self.headers["Authorization"], payload))
            if len(seen) == 2:
                self.send_error(401)
                return
            self.send_response(200)
            self.send_header("Content-Type", "text/event-stream")
            self.end_headers()
            for part in [
                {"choices": [{"delta": {"content": "contract"}}]},
                {
                    "choices": [],
                    "usage": {
                        "completion_tokens": 2,
                        "prompt_tokens": 5,
                        "total_tokens": 7,
                    },
                },
            ]:
                self.wfile.write(("data: " + json.dumps(part) + "\n\n").encode())
            self.wfile.write(b"data: [DONE]\n\n")

    server = ThreadingHTTPServer(("127.0.0.1", 0), Handler)
    Thread(target=server.serve_forever, daemon=True).start()
    try:
        url = f"http://127.0.0.1:{server.server_port}/v1"
        monkeypatch.setenv("COFATE_LOCAL_MODEL_ORIGINS", url)
        h = tenant()
        model = client.post(
            "/api/models",
            headers=h,
            json={
                "provider": "协议验收",
                "base_url": url,
                "api_key": "disposable-protocol-fixture",
                "model": "contract-model",
                "input_price": 1,
                "output_price": 2,
            },
        )
        assert model.status_code == 201
        cid = model.json()["id"]
        path = "/api/models/" + cid + "/test"
        assert client.post(path, headers=h).status_code == 200
        failure = client.post(path, headers=h)
        assert failure.status_code == 502 and "401" in failure.text
        history = client.get("/api/models/usage", headers=h).json()
        ok = next(r for r in history["recent"] if r["status"] == "ok")
        assert (
            ok["token_usage"]["total_tokens"] == 7 and float(ok["cost_usd"]) == 0.000009
        )
        assert (
            len(history["recent"]) == 2 and ok["request_id"] and ok["latency_ms"] >= 0
        )
        assert (
            seen[0][0] == "/v1/chat/completions"
            and seen[0][1] == "Bearer disposable-protocol-fixture"
        )
        assert seen[0][2]["stream"] and seen[0][2]["model"] == "contract-model"
        assert "disposable-protocol-fixture" not in json.dumps(history)
    finally:
        server.shutdown()
        server.server_close()
