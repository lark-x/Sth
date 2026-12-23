import requests
import os
from uuid import uuid4

BASE_URL = os.environ.get("STH_BASE_URL","'http://127.0.0.1:12345'")

def invoke(
    operation_id: str,
    input_data: dict,
    *,
    transient: bool = False,
)-> tuple[requests.Response, str]:
    step_id = str(uuid4())
    payload = {
        "operationId": operation_id,
        "stepId": step_id,
        "input": input_data,
    }

    if transient:
        payload["transient"] = True

    res = requests.post(
        url=f"{BASE_URL}/api/web/invoke",
        json=payload,
        timeout=5,
    )
    return res, step_id


def test_health():
    res = requests.get(
        url=f"{base_url}/api/health",
        timeout=5,
    )
    assert res.status_code == 200

    data = res.json()

    assert data["name"] == "Sth"
    assert data["status"] == "ok"

def test_post():
    payload = {
        "operationId": "source.create",
        "stepId": "day2-create-002",
        "input": {
            "kind": "setting",
            "title": "南港灯塔",
            "body": "南港灯塔每天晚上八点亮灯。"
        }
    }
    res = requests.post(
        url=f"{base_url}/api/web/invoke",
        json=payload,
        timeout=5,
    )
    assert res.status_code == 200

    data = res.json()
    source_id = data["result"]["sourceId"]
    assert isinstance(source_id, str)
    assert source_id.strip() != ""

    assert data["operationId"] == payload["operationId"]
    assert data["stepId"] == payload["stepId"]
    assert data["replayed"] is False
    assert data["result"]["revision"] == 1
    assert data["result"]["kind"] == payload["input"]["kind"]
    assert data["result"]["title"] == payload["input"]["title"]
    assert data["result"]["body"] == payload["input"]["body"]

    step_id = str(uuid4())
    read_payload = {
        "operationId": "source.read",
        "stepId": step_id,
        "transient": True,
        "input":{
            "sourceId":source_id
        }
    }
    res_read = requests.post(
        url=f"{base_url}/api/web/invoke",
        json=read_payload,
        timeout=5,
    )
    assert res_read.status_code == 200

    read_data = res_read.json()

    assert read_data["result"]["sourceId"] == source_id 
    assert read_data["result"]["revision"] == 1
    assert read_data["result"]["kind"] == "setting"
    assert read_data["result"]["title"] == payload["input"]["title"]
    assert read_data["result"]["body"] == payload["input"]["body"]

def test_A_B():

    create_res, create_step_id = invoke(
        "source.create",
        {
        "kind": "setting",
        "title": "南港渡船",
        "body": "南港渡船的末班时间是晚上八点。",
        }
        ,
    )
    assert create_res.status_code == 200

    create_data = create_res.json()
    assert create_data["stepId"] == create_step_id
    source_id = create_data["result"]["sourceId"]

    revise_res_A, revise_stepId_A = invoke(
        "source.revise",
        {
            "sourceId": source_id,
            "expectedRevision" : 1,
            "body":"南港渡船的末班时间是晚上九点。"
        }
    )
    assert revise_res_A.status_code == 200

    revise_data_A = revise_res_A.json()
    assert revise_data_A["stepId"] == revise_stepId_A
    assert revise_data_A["result"]["sourceId"] == source_id

    revise_res_B, revise_stepId_B = invoke(
        "source.revise",
        {
            "sourceId": source_id,
            "expectedRevision" : 1,
            "body":"南港渡船的末班时间是晚上十一点。"
        }
    )
    assert revise_res_B.status_code == 409
    assert revise_res_B.json()["code"] == "source_revision_conflict"

    read_res, read_stepId = invoke(
        "source.read",
        {
            "sourceId": source_id,
        },
        transient=True,
    )

    assert read_res.status_code == 200
    read_data = read_res.json()
    assert read_data["result"]["Revision"] == 2
    assert read_data["result"]["body"] == "南港渡船的末班时间是晚上九点。"

    read_history_res, read_history_stepId = invoke(
        "source.read",
        {
            "sourceId": source_id,
            "Revision" : 1,
        },
        transient=True,
    )
    assert read_history_res.status_code == 200
    read_history_data = read_history_res.json()
    assert read_history_data["result"]["Revision"] == 1
    assert read_history_data["result"]["body"] == "南港渡船的末班时间是晚上八点。"
    