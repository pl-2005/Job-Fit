from contextlib import contextmanager
from functools import lru_cache
from pathlib import Path
from uuid import uuid4

import psycopg
from psycopg.rows import dict_row
from psycopg.types.json import Jsonb

from . import vault
from .domain import DEFAULTS, REQUIRES, Provider, SettingsError

if "." in __package__:
    from ..config import agent_config
else:
    from config import agent_config


def database():
    config = agent_config()
    return psycopg.connect(host=config["DB_HOST"], port=config["DB_PORT"],
        dbname=config["AGENT_DB"], user=config["AGENT_USER"], password=config["AGENT_PASSWORD"],
        connect_timeout=4, row_factory=dict_row)


@lru_cache(maxsize=1)
def initialize():
    with database() as db:
        db.execute("select pg_advisory_xact_lock(905011)")
        db.execute(Path(__file__).with_name("schema.sql").read_text(encoding="utf8"))
        vault.master_key(create=not db.execute("select 1 from provider_secret limit 1").fetchone())


@contextmanager
def transaction(write=False):
    initialize()
    with database() as db:
        if write:
            db.execute("select pg_advisory_xact_lock(905011)")
        else:
            db.execute("set transaction isolation level repeatable read read only")
        yield db


def existing(db, provider_id):
    return db.execute("""select p.*,s.ciphertext,s.nonce,s.key_version from provider p
        join provider_secret s on s.provider_id=p.id where p.id=%s and retired_at is null""",
        (provider_id,)).fetchone()


def connection(db, provider_id, candidate):
    """合并草稿和已保存连接，仅在协议和地址一致时复用已保存密钥。"""
    row = existing(db, provider_id)
    data = {k:row[k] for k in ("name","endpoint","protocol")} if row else {}
    if candidate:
        data.update(candidate.model_dump(exclude_none=True, exclude={"id","providerId"}))
    provider = Provider(id=provider_id, **data)
    if provider.apiKey:
        key = provider.apiKey.get_secret_value().strip()
        if not key or not key.isascii() or not key.isprintable():
            raise SettingsError("请检查 API Key 格式")
    else:
        if not row or provider.endpoint != row["endpoint"] or provider.protocol != row["protocol"]:
            raise SettingsError("新增供应商或改变协议、地址后必须重新输入 API Key")
        key = vault.decrypt(provider, row)
    return provider, key


def fingerprint(provider, key, model):
    """用带密钥的指纹将能力验证结果绑定到连接、凭据和模型参数。"""
    return vault.digest([provider.id, provider.protocol, provider.endpoint, key, model.upstreamModelId,
                         model.maxInputTokens])


def snapshot(db):
    """返回生效的供应商、模型能力和任务绑定，对凭据仅返回配置状态。"""
    active = db.execute("select revision_no from route_config where active").fetchone()
    providers = [dict(id=str(p["id"]), name=p["name"], endpoint=p["endpoint"], protocol=p["protocol"],
                      keyConfigured=p["configured"]) for p in db.execute("""
        select p.*, s.provider_id is not null as configured from provider p
        left join provider_secret s on p.id=s.provider_id where p.retired_at is null order by name,id""")]
    capabilities = {}
    for c in db.execute("select * from model_capability order by capability"):
        capabilities.setdefault(c["model_id"], []).append(dict(kind=c["capability"], state=c["validation_state"],
            checkedAt=c["checked_at"].isoformat(), limits=c["limits"]))
    models = [dict(id=str(m["id"]),providerId=str(m["provider_id"]),label=m["label"],
                   upstreamModelId=m["upstream_model_id"],maxInputTokens=m["max_input_tokens"],
                   capabilities=capabilities.get(m["id"],[])) for m in db.execute(
                       "select * from provider_model where retired_at is null order by label,id")]
    bindings = [dict(purpose=b["purpose"],modelId=str(b["model_id"])) for b in db.execute(
        "select b.* from route_binding b join route_config c on b.config_id=c.id where c.active order by b.purpose")]
    return dict(activeRevision=active["revision_no"] if active else None, providers=providers, models=models,
                bindings=bindings, capabilitiesByPurpose=[dict(purpose=p,requires=r) for p,r in REQUIRES.items()])


def validated(db, model, provider, secret, previous):
    """合并仍匹配模型参数的验证结果与可沿用的已生效能力。"""
    checks = {}
    stamp = fingerprint(provider,secret,model)
    if model.validationIds:
        for validation_id in model.validationIds:
            verified = db.execute("""select checks from model_validation_run
                where id=%s and candidate_hash=%s and expires_at>now()""",(validation_id,stamp)).fetchone()
            if not verified:
                raise SettingsError("能力验证已过期或配置发生变化，请重新验证",409,"VALIDATION_STALE")
            checks.update({c["kind"]:c for c in verified["checks"]})
    # Keep capabilities verified by the active config when only some were re-checked.
    if previous and previous["providerId"] == str(provider.id) and previous["upstreamModelId"] == model.upstreamModelId:
        old = existing(db, provider.id)
        if (old and old["protocol"] == provider.protocol and old["endpoint"] == provider.endpoint
                and previous["maxInputTokens"] == model.maxInputTokens and vault.decrypt(provider,old) == secret):
            for check in previous["capabilities"]:
                checks.setdefault(check["kind"], check)
    return checks


def activate(db, request):
    """在同一写事务中校验基线版本及绑定能力，并切换生效配置。"""
    current = snapshot(db)
    if current["activeRevision"] != request.expectedActiveRevision:
        raise SettingsError("生效配置已更新，请重新载入再修改",409,"REVISION_CONFLICT")
    revision = (request.expectedActiveRevision or 0) + 1
    providers = {p.id:connection(db,p.id,p) for p in request.providers}
    models = {m.id:m for m in request.models}
    pairs = {(m.providerId,m.upstreamModelId) for m in request.models}
    bindings = {b.purpose:b.modelId for b in request.bindings}
    if (len(providers)!=len(request.providers) or len(models)!=len(request.models)
            or len(pairs)!=len(models) or len(bindings)!=len(request.bindings)):
        raise SettingsError("供应商、同一供应商的上游模型或任务绑定重复")
    previous = {row["id"]:row for row in current["models"]}
    verified = {}
    for model in models.values():
        if model.providerId not in providers:
            raise SettingsError("模型缺少供应商")
        verified[model.id] = validated(db, model, *providers[model.providerId], previous.get(str(model.id)))

    routes = {}
    for purpose, model_id in bindings.items():
        required = DEFAULTS.get(purpose) or REQUIRES.get(purpose)
        if not required or model_id not in models:
            raise SettingsError("任务用途或模型无效")
        if not all(verified[model_id].get(cap,{}).get("state")=="passed" for cap in required):
            raise SettingsError("所选模型未通过任务所需的能力验证",422,"MODEL_CAPABILITY_REQUIRED")
        m = models[model_id]
        p = providers[m.providerId][0]
        routes[purpose] = dict(configRevision=revision,providerId=str(p.id),providerName=p.name,
            endpoint=p.endpoint,protocol=p.protocol,modelId=str(m.id),modelName=m.label,
            upstreamModelId=m.upstreamModelId)

    db.execute("update provider set retired_at=now() where retired_at is null")
    db.execute("update provider_model set retired_at=now() where retired_at is null")
    db.execute("delete from provider_secret")
    db.execute("delete from model_capability")
    for p,key in providers.values():
        db.execute("""insert into provider(id,name,protocol,endpoint) values(%s,%s,%s,%s)
            on conflict(id) do update set name=excluded.name,protocol=excluded.protocol,
            endpoint=excluded.endpoint,retired_at=null""",(p.id,p.name,p.protocol,p.endpoint))
        nonce, ciphertext = vault.encrypt(p,key)
        db.execute("insert into provider_secret(provider_id,key_version,nonce,ciphertext) values(%s,1,%s,%s)",
                   (p.id,nonce,ciphertext))
    for m in models.values():
        db.execute("""insert into provider_model(id,provider_id,label,upstream_model_id,max_input_tokens)
            values(%s,%s,%s,%s,%s) on conflict(id) do update set provider_id=excluded.provider_id,
            label=excluded.label,upstream_model_id=excluded.upstream_model_id,
            max_input_tokens=excluded.max_input_tokens,retired_at=null""",
            (m.id,m.providerId,m.label,m.upstreamModelId,m.maxInputTokens))
        for c in verified[m.id].values():
            db.execute("insert into model_capability values(%s,%s,%s,%s,%s)",
                (m.id,c["kind"],c["state"],c["checkedAt"],Jsonb(c["limits"])))
    db.execute("update route_config set active=false where active")
    config_id = uuid4()
    db.execute("insert into route_config(id,revision_no,active) values(%s,%s,true)",(config_id,revision))
    for purpose,model_id in bindings.items():
        db.execute("insert into route_binding values(%s,%s,%s,%s)",(config_id,purpose,model_id,Jsonb(routes[purpose])))
    return snapshot(db)


def input_limit(model_id):
    with transaction() as db:
        row = db.execute("select max_input_tokens from provider_model where id=%s and retired_at is null",
                         (model_id,)).fetchone()
        return row["max_input_tokens"] if row else None


def resolve(purpose, expected=None):
    """解析任务绑定或默认路由，只有与确认快照匹配时才返回密钥。"""
    fallback = "interview_media" if purpose=="interview_media" else "default_multimodal" if purpose=="ocr" else "default_text"
    with transaction() as db:
        row = db.execute("""select b.route_snapshot from route_binding b join route_config c on b.config_id=c.id
            where c.active and b.purpose in (%s,%s) order by b.purpose=%s desc limit 1""",
            (purpose,fallback,purpose)).fetchone()
        if not row:
            raise SettingsError("请在模型服务中绑定该任务的模型",422,"MODEL_UNAVAILABLE")
        route = row["route_snapshot"]
        if purpose in ("global_chat", "resume_revise", "chat_compress", "pdf_adjust"):
            model = db.execute("select max_input_tokens from provider_model where id=%s",
                               (route["modelId"],)).fetchone()
            route["maxInputTokens"] = model["max_input_tokens"] or 32768
        passed = db.execute("""select capability from model_capability
            where model_id=%s and validation_state='passed'""", (route["modelId"],)).fetchall()
        if not set(REQUIRES[purpose]).issubset({c["capability"] for c in passed}):
            raise SettingsError("模型缺少该用途所需能力",422,"MODEL_CAPABILITY_REQUIRED")
        if purpose in ("pdf_adjust", "resume_revise", "global_chat", "import_extract") and any(c["capability"] == "ocr" for c in passed):
            route["pdfVision" if purpose == "pdf_adjust" else "imageVision"] = True
        if expected is None:
            return route
        if route != expected:
            raise SettingsError("模型配置已变化，请重新确认发送",409,"CONFIRMATION_STALE")
        return connection(db,route["providerId"],None)[1]
