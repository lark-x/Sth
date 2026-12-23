from uuid import uuid4

from sth_client import get_receipt, invoke


TEN = "北港渡船的末班时间是晚上十点。"
ELEVEN = "北港渡船的末班时间是晚上十一点。"


def test_receipt_and_replay_create():
    step_id = str(uuid4())
    title = f"北港渡船-{step_id}"
    create_input = {
        "kind": "setting",
        "title": title,
        "body": TEN,
    }

    response, _ = invoke("source.create", create_input, step_id=step_id)
    assert response.status_code == 200
    created = response.json()
    assert created["replayed"] is False
    original = created["result"]

    receipt_response = get_receipt("source.create", step_id)
    assert receipt_response.status_code == 200
    receipt_body = receipt_response.json()
    assert receipt_body["replayed"] is True
    assert receipt_body["result"] == original

    replay_response, _ = invoke("source.create", create_input, step_id=step_id)
    assert replay_response.status_code == 200
    replayed = replay_response.json()
    assert replayed["replayed"] is True
    assert replayed["result"] == original

    search_response, _ = invoke(
        "source.search",
        {"query": title},
        transient=True,
    )
    assert search_response.status_code == 200
    assert len(search_response.json()["result"]["items"]) == 1

    conflict_response, _ = invoke(
        "source.create",
        {**create_input, "body": ELEVEN},
        step_id=step_id,
    )
    assert conflict_response.status_code == 409
    assert conflict_response.json()["code"] == "operation_step_conflict"


def test_receipt_keeps_original_result_after_revision():
    step_id = str(uuid4())
    create_input = {
        "kind": "setting",
        "title": f"北港渡船-{step_id}",
        "body": TEN,
    }

    create_response, _ = invoke(
        "source.create",
        create_input,
        step_id=step_id,
    )
    assert create_response.status_code == 200
    source_id = create_response.json()["result"]["sourceId"]

    revise_response, _ = invoke(
        "source.revise",
        {
            "sourceId": source_id,
            "expectedRevision": 1,
            "body": ELEVEN,
        },
    )
    assert revise_response.status_code == 200

    receipt_response = get_receipt("source.create", step_id)
    assert receipt_response.status_code == 200
    receipt_result = receipt_response.json()["result"]
    assert receipt_result["revision"] == 1
    assert receipt_result["body"] == TEN

    current_response, _ = invoke(
        "source.read",
        {"sourceId": source_id},
        transient=True,
    )
    assert current_response.status_code == 200
    assert current_response.json()["result"]["revision"] == 2
    assert current_response.json()["result"]["body"] == ELEVEN
