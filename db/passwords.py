"""Interactive first setup and in-place rotation of the two local application logins."""

import os
import secrets
import sys
from contextlib import ExitStack
from getpass import getpass
from pathlib import Path

import psycopg

ROLES = {"BUSINESS_PASSWORD": "jobfit_business", "AGENT_PASSWORD": "jobfit_agent"}
DOCKER = "POSTGRES_PASSWORD"


def prompt(keys):
    while True:
        mode = input("密码方式 [1] 自定义  [2] 随机生成  [Q] 取消：").strip().lower()
        if mode == "q":
            print("已取消，配置未修改。")
            raise SystemExit(2)
        if mode == "2":
            return {key: secrets.token_hex(24) for key in keys}
        if mode == "1":
            break

    passwords = {}
    for key in keys:
        label = ROLES.get(key, "Docker postgres")
        while True:
            value = getpass(f"{label} 新密码（输入隐藏）：")
            if not value.strip() or not value.isprintable() or any(c in value for c in ("'", "\\", "${")):
                print("请使用可打印字符，密码不能为空，不能包含单引号、反斜杠或 Spring 占位符。")
            elif value != getpass("再次输入确认："):
                print("两次输入不一致，请重试。")
            else:
                passwords[key] = value
                break
    return passwords


def connect(role, password):
    return psycopg.connect(host=os.getenv("DB_HOST", "127.0.0.1"), port=os.getenv("DB_PORT", "5432"),
                           dbname=role, user=role,
                           password=password, connect_timeout=5, autocommit=True)


def rotate(env):
    lines = env.read_text(encoding="utf-8-sig").splitlines()
    old = {}
    for key in (DOCKER, *ROLES):
        values = [line.split("=", 1)[1] for line in lines if line.startswith(key + "=")]
        if len(values) != 1 or not values[0].strip("'"):
            raise SystemExit(f"请先检查 .env 中的 {key}。")
        old[key] = values[0].strip("'")

    print("仅修改两个 Job-Fit 应用账号，保留数据库、管理员密码和 Docker 管理员配置。")
    new = prompt(ROLES)
    pending = env.with_name(".env.pending")
    with ExitStack() as stack:
        # Authenticate both logins first. Keep the sessions open for rollback.
        sessions = {key: stack.enter_context(connect(role, old[key]))
                    for key, role in ROLES.items()}
        with pending.open("x", encoding="utf-8") as output:
            for line in lines:
                key = line.partition("=")[0]
                print(f"{key}='{new[key]}'" if key in new else line, file=output)

        changed = []
        try:
            for key, role in ROLES.items():
                changed.append(key)
                sessions[key].pgconn.change_password(role.encode(), new[key].encode())
                with connect(role, new[key]):
                    pass
            pending.replace(env)
        except (Exception, KeyboardInterrupt):
            failed = []
            for key in reversed(changed):
                try:
                    sessions[key].pgconn.change_password(ROLES[key].encode(), old[key].encode())
                except psycopg.Error:
                    failed.append(ROLES[key])
            if failed:
                raise SystemExit(f"请核对 {failed} 的密码，旧值在 .env，新值在 .env.pending。")
            pending.unlink()
            raise


def main():
    env = Path(".env")
    if sys.argv[1] == "setup":
        values = prompt([DOCKER, *ROLES])
        template = Path(".env.example").read_text(encoding="utf-8").splitlines()
        with env.open("x", encoding="utf-8") as output:
            for line in template:
                key = line.partition("=")[0]
                print(f"{key}='{values[key]}'" if key in values else line, file=output)
    elif sys.argv[1] == "reconfigure":
        rotate(env)


if __name__ == "__main__":
    try:
        main()
    except (KeyboardInterrupt, EOFError):
        print("已取消操作。")
        sys.exit(2)
    except psycopg.Error:
        sys.exit("修改失败，请检查 PostgreSQL 连接设置和 .env 中的现有应用密码。")
    except OSError as error:
        sys.exit(f"无法写入或读取配置，请检查 {error.filename} 是否存在及其权限。")
