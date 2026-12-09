"""Real plugin HTTP + persisted binding; only Hermes profile access is supplied here."""
import importlib
import json
import os
import sys
import types
from pathlib import Path

fixture = json.loads(sys.stdin.buffer.read().decode('utf-8'))
config = types.ModuleType("hermes_cli.config")
config.get_env_value = lambda name: os.environ.get(name)
constants = types.ModuleType("hermes_constants")
constants.get_hermes_home = lambda: fixture["home"]
sys.modules["hermes_cli"] = types.ModuleType("hermes_cli")
sys.modules["hermes_cli.config"] = config
sys.modules["hermes_constants"] = constants
sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from hermes_plugin import native, personal_operations as operations

for origin in ["http://10.0.0.1:9321", "http://172.16.0.1", "http://192.168.1.20", "http://[fd00::1]:9321"]:
    assert operations._normalize_origin(origin) == origin
for origin in ["http://sth.local", "http://example.com", "http://172.32.0.1", "http://[fc::1]", "http://[fd::1]", "http://[fc0::1]", "http://[::ffff:192.168.1.1]"]:
    try:
        operations._normalize_origin(origin)
        raise AssertionError(origin)
    except ValueError:
        pass

if fixture.get("code"):
    native.connect(fixture["origin"], fixture["code"])
binding = native.connection()
assert binding and binding["origin"] == fixture["origin"]
status, result = operations._post(binding["origin"], "/invoke", fixture["operation"], binding["token"])
print(json.dumps({"status": status, "value": result}, ensure_ascii=True))
