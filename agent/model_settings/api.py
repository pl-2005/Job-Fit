"""为业务服务提供内部模型设置、供应商目录和能力验证接口。"""

import hashlib
from uuid import UUID, uuid4

from fastapi import APIRouter, Header, Request, Depends
from fastapi.responses import JSONResponse
from pydantic import ValidationError
from psycopg.types.json import Jsonb

from . import catalog, protocols, registry, vault
from .domain import Enable, ModelCheck, ProviderCheck, SettingsError

router = APIRouter(prefix="/internal/v1/agent/settings")


def error(code, message, retry=False):
    return dict(code=code, message=message, traceId=str(uuid4()), retryable=retry)


def settings_error(request, exc):
    return JSONResponse(status_code=exc.status, content=error(exc.code, str(exc)))


def parse(schema, body):
    try:
        return schema.model_validate_json(body)
    except ValidationError:
        raise SettingsError("请检查协议、地址、密钥和模型参数",400) from None


@router.get("")
def get_settings():
    with registry.transaction() as db:
        return registry.snapshot(db)


def command(operation, key, raw, run, network=False):
    """登记请求摘要以支持幂等重放，在事务外执行供应商网络验证。"""
    registry.initialize()
    digest = vault.digest(hashlib.sha256(raw).hexdigest())
    with registry.transaction(write=True) as db:
        db.execute("delete from settings_command where created_at < now()-interval '24 hours'")
        db.execute("delete from model_validation_run where expires_at < now()")
        row = db.execute("select digest,result from settings_command where operation=%s and command_id=%s",
                         (operation,key)).fetchone()
        if row:
            if row["digest"] != digest:
                raise SettingsError("同一操作标识对应的输入已变化",409,"IDEMPOTENCY_CONFLICT")
            if not row["result"]:
                raise SettingsError("验证正在执行，请稍后查看",409,"CHECK_IN_PROGRESS")
            return row["result"]
        result = {} if network else run(db)
        db.execute("insert into settings_command(operation,command_id,digest,result) values(%s,%s,%s,%s)",
                   (operation,key,digest,Jsonb(result)))
    if not network:
        return result
    # Do not hold a database lock while waiting for a model provider.
    try:
        result, stamp = run()
        with registry.transaction(write=True) as db:
            if stamp:
                db.execute("""insert into model_validation_run(id,candidate_hash,checks,expires_at)
                    values(%s,%s,%s,now()+interval '30 minutes')""",
                    (result["validationId"],stamp,Jsonb(result["checks"])))
            db.execute("update settings_command set result=%s where operation=%s and command_id=%s",
                       (Jsonb(result),operation,key))
        return result
    except Exception:
        with registry.transaction(write=True) as db:
            db.execute("delete from settings_command where operation=%s and command_id=%s", (operation,key))
        raise


def candidate_connection(provider_id, candidate):
    with registry.transaction() as db:
        try:
            return registry.connection(db,provider_id,candidate)
        except ValidationError:
            raise SettingsError("请检查供应商名称、协议和 API 基础地址",400) from None


def check_provider(body):
    candidate = parse(ProviderCheck,body)
    provider,key = candidate_connection(candidate.providerId or uuid4(),candidate)
    models = catalog.discover(provider,key)
    if models is None:
        failure = error("PROVIDER_CHECK_FAILED",
                        "无法读取模型列表，请检查地址、密钥或供应商是否支持 GET /models")
        return dict(ok=False, models=[], error=failure), None
    return dict(ok=True, models=models, error=None), None


def check_model(body):
    """验证所选能力，并为结果附上当前连接及模型参数的指纹。"""
    data = parse(ModelCheck,body)
    if getattr(data.provider,"id",data.model.providerId) != data.model.providerId:
        raise SettingsError("供应商与模型不匹配")
    provider,key = candidate_connection(data.model.providerId,data.provider)
    checks = protocols.probe(provider,key,data.model,data.capabilities)
    return dict(validationId=str(uuid4()),checks=checks), registry.fingerprint(provider,key,data.model)


async def payload(request: Request):
    return await request.body()


@router.post("/providers/check")
def provider_check(body: bytes = Depends(payload), idempotency_key: UUID = Header()):
    return command("checkProvider",idempotency_key,body,lambda: check_provider(body),network=True)


@router.post("/models/check")
def model_check(body: bytes = Depends(payload), idempotency_key: UUID = Header()):
    return command("checkModel",idempotency_key,body,lambda: check_model(body),network=True)


@router.put("/models")
def enable(body: bytes = Depends(payload), idempotency_key: UUID = Header()):
    return command("enableSettings",idempotency_key,body,lambda db:registry.activate(db,parse(Enable,body)))
