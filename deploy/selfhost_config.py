"""Generate the secrets for a new invite-only COFATE installation."""

import argparse
import json
import os
import secrets
import time
from pathlib import Path
from urllib.parse import urlsplit
from uuid import uuid4

import jwt
from cryptography.fernet import Fernet
from cryptography.hazmat.primitives.asymmetric import ec


def make_config(origin, port):
    hostname = urlsplit(origin)
    if (
        hostname.hostname is None
        or hostname.username is not None
        or hostname.path or hostname.query or hostname.fragment
        or (hostname.scheme != "https"
            and not (hostname.scheme == "http" and hostname.hostname in ("127.0.0.1", "localhost")))
    ):
        raise ValueError("Use a site origin with HTTPS, or a loopback address for local testing")
    if not 1 <= port <= 65535:
        raise ValueError("Invalid loopback port")

    key = ec.generate_private_key(ec.SECP256R1())
    jwk = json.loads(jwt.algorithms.ECAlgorithm.to_jwk(key))
    jwk.update(kid=str(uuid4()), alg="ES256", key_ops=["sign", "verify"])
    passwords = {role: secrets.token_urlsafe(36) for role in ("ADMIN", "API", "WORKER", "AUTH")}
    now = int(time.time())

    def token(role):
        return jwt.encode(
            {"role": role, "iss": "supabase", "iat": now, "exp": now + 31536000},
            key, algorithm="ES256", headers={"kid": jwk["kid"]},
        )

    return {
        **{f"COFATE_DB_{role}_PASSWORD": password for role, password in passwords.items()},
        "MIGRATION_DATABASE_URL": f"postgresql+psycopg://postgres:{passwords['ADMIN']}@database/cofate",
        "DATABASE_URL": f"postgresql+psycopg://cofate_api:{passwords['API']}@database/cofate",
        "WORKER_DATABASE_URL": f"postgresql+psycopg://cofate_simulator:{passwords['WORKER']}@database/cofate",
        "COFATE_AUTH_JWT_SECRET": secrets.token_urlsafe(48),
        "COFATE_AUTH_JWT_KEYS": json.dumps([jwk], separators=(",", ":")),
        "COFATE_VAULT_KEY": Fernet.generate_key().decode("ascii"),
        "SUPABASE_URL": origin,
        "SUPABASE_SERVICE_ROLE_KEY": token("service_role"),
        "VITE_SUPABASE_PUBLISHABLE_KEY": token("anon"),
        "COFATE_HTTP_PORT": str(port),
    }


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("origin")
    parser.add_argument("output", type=Path)
    parser.add_argument("--port", type=int, default=8080)
    args = parser.parse_args()
    values = make_config(args.origin, args.port)
    fd = os.open(args.output, os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600)
    with os.fdopen(fd, "w", encoding="utf-8", newline="\n") as result:
        for key, value in values.items():
            # Single quotes keep JSON signing keys literal in Compose dotenv files.
            result.write(f"{key}='{value}'\n")
