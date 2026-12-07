import os
from functools import lru_cache
from uuid import UUID

import jwt
from fastapi import Depends, HTTPException
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer


def issuer():
    return os.environ["SUPABASE_URL"].rstrip("/") + "/auth/v1"


def auth_endpoint():
    return (os.getenv("SUPABASE_AUTH_INTERNAL_URL") or issuer()).rstrip("/")


@lru_cache
def keys():
    return jwt.PyJWKClient(auth_endpoint() + "/.well-known/jwks.json", timeout=5)


def identity(
    token: HTTPAuthorizationCredentials = Depends(HTTPBearer(auto_error=False)),
):
    if token is None or token.scheme.lower() != "bearer":
        raise HTTPException(401, "请先登录")
    try:
        key = keys().get_signing_key_from_jwt(token.credentials)
        claims = jwt.decode(
            token.credentials,
            key.key,
            algorithms=["ES256", "RS256"],
            issuer=issuer(),
            audience="authenticated",
            options={"require": ["exp", "sub", "iss", "aud", "email"]},
        )
        return UUID(claims["sub"]), claims["email"]
    except jwt.PyJWKClientConnectionError:
        raise HTTPException(503, "认证服务暂时不可用")
    except (jwt.PyJWTError, ValueError, TypeError):
        raise HTTPException(401, "身份验证失败")
