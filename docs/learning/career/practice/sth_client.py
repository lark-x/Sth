import os
from uuid import uuid4

import requests


BASE_URL = os.environ["STH_TEST_URL"].rstrip("/")


def invoke(operation_id, input_data, step_id=None, transient=False):
    payload = {
        "operationId": operation_id,
        "stepId": step_id or str(uuid4()),
        "input": input_data,
    }
    if transient:
        payload["transient"] = True

    response = requests.post(
        f"{BASE_URL}/api/web/invoke",
        json=payload,
        timeout=5,
    )
    return response, payload


def get_receipt(operation_id, step_id):
    return requests.post(
        f"{BASE_URL}/api/web/receipt",
        json={
            "operationId": operation_id,
            "stepId": step_id,
        },
        timeout=5,
    )


