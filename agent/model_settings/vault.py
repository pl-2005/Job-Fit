import hashlib
import hmac
import json
import os
from pathlib import Path

from cryptography.exceptions import InvalidTag
from cryptography.hazmat.primitives.ciphers.aead import AESGCM

from .domain import SettingsError

KEY_FILE = Path(__file__).resolve().parents[1] / ".secrets" / "master-v1.key"


def master_key(create=False):
    try:
        if create:
            KEY_FILE.parent.mkdir(mode=0o700, parents=True, exist_ok=True)
            try:
                with os.fdopen(os.open(KEY_FILE, os.O_CREAT | os.O_EXCL | os.O_WRONLY, 0o600), "wb") as f:
                    f.write(AESGCM.generate_key(bit_length=256))
            except FileExistsError:
                pass
        data = KEY_FILE.read_bytes()
        if len(data) == 32:
            return data
    except OSError:
        pass
    raise SettingsError("无法读取 Agent 主密钥，请检查密钥文件或恢复备份", 503, "KEY_UNAVAILABLE")


def digest(value):
    raw = json.dumps(value, sort_keys=True, default=str, ensure_ascii=False).encode()
    return hmac.new(master_key(), raw, hashlib.sha256).hexdigest()


def aad(provider):
    return json.dumps([str(provider.id), provider.protocol, provider.endpoint]).encode()


def encrypt(provider, secret):
    nonce = os.urandom(12)
    return nonce, AESGCM(master_key()).encrypt(nonce, secret.encode(), aad(provider))


def decrypt(provider, row):
    try:
        if row["key_version"] == 1:
            return AESGCM(master_key()).decrypt(bytes(row["nonce"]), bytes(row["ciphertext"]), aad(provider)).decode()
    except InvalidTag:
        pass
    raise SettingsError("无法解密供应商密钥，请检查主密钥备份", 503, "KEY_UNAVAILABLE")
