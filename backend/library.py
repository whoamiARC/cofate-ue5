import json
from typing import Literal
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException
from pydantic import Field
from sqlalchemy import text

from .catalog import asset
from .life import Strict


class Item(Strict):
    kind: Literal["scene", "character"]
    asset_id: str
    name: str = Field(min_length=1, max_length=100)
    data: dict = Field(default_factory=dict)
    favorite: bool = False


def routes(transaction):
    r = APIRouter(prefix="/api/library")

    @r.get("")
    def items(ctx=Depends(transaction)):
        return (
            ctx[0]
            .execute(
                text(
                    "SELECT id,kind,asset_id,name,data,favorite FROM library_items ORDER BY name"
                )
            )
            .mappings()
            .all()
        )

    def params(d, u):
        if not asset(d.kind, d.asset_id) or len(json.dumps(d.data)) > 24000:
            raise HTTPException(422, "资源不存在或设定过长")
        return {**d.model_dump(), "data": json.dumps(d.data), "u": u["id"]}

    @r.post("", status_code=201)
    def add(d: Item, ctx=Depends(transaction)):
        i = ctx[0].scalar(
            text("""INSERT INTO library_items(owner_id,kind,asset_id,name,data,favorite)
        VALUES(:u,:kind,:asset_id,:name,CAST(:data AS jsonb),:favorite) RETURNING id"""),
            params(d, ctx[1]),
        )
        return {"id": i}

    @r.put("/{i}")
    def update(i: UUID, d: Item, ctx=Depends(transaction)):
        if (
            not ctx[0]
            .execute(
                text(
                    "UPDATE library_items SET kind=:kind,asset_id=:asset_id,name=:name,data=CAST(:data AS jsonb),favorite=:favorite WHERE id=:i"
                ),
                {**params(d, ctx[1]), "i": i},
            )
            .rowcount
        ):
            raise HTTPException(404, "未找到资源")
        return {"id": i}

    @r.delete("/{i}")
    def remove(i: UUID, ctx=Depends(transaction)):
        if (
            not ctx[0]
            .execute(text("DELETE FROM library_items WHERE id=:i"), {"i": i})
            .rowcount
        ):
            raise HTTPException(404, "未找到资源")
        return {"deleted": True}

    return r
