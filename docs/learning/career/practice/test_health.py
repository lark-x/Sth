import os

import requests


BASE_URL = os.environ["STH_TEST_URL"].rstrip("/")


def test_health():
    response = requests.get(f"{BASE_URL}/api/health", timeout=5)

    assert response.status_code == 200
    body = response.json()
    assert body["name"] == "Sth"
    assert body["status"] == "ok"
