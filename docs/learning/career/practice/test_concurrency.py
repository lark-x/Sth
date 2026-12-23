from concurrent.futures import ThreadPoolExecutor
from threading import Barrier

import pytest

from sth_client import invoke


TEN = "北港渡船的末班时间是晚上十点。"
ELEVEN = "北港渡船的末班时间是晚上十一点。"
NINE = "北港渡船的末班时间是晚上九点。"


@pytest.mark.parametrize("round_number", range(5))
def test_only_one_concurrent_revision_wins(source, round_number):
    source_id = source["sourceId"]
    barrier = Barrier(2)

    def submit(body):
        barrier.wait(timeout=5)
        response, _ = invoke(
            "source.revise",
            {
                "sourceId": source_id,
                "expectedRevision": 1,
                "body": body,
            },
        )
        return response

    with ThreadPoolExecutor(max_workers=2) as pool:
        futures = [
            pool.submit(submit, ELEVEN),
            pool.submit(submit, NINE),
        ]
        responses = [future.result(timeout=10) for future in futures]

    assert sorted(response.status_code for response in responses) == [200, 409]

    success = next(response for response in responses if response.status_code == 200)
    failure = next(response for response in responses if response.status_code == 409)
    winner = success.json()["result"]

    assert winner["sourceId"] == source_id
    assert winner["revision"] == 2
    assert winner["body"] in {ELEVEN, NINE}
    assert failure.json()["code"] == "source_revision_conflict"

    current_response, _ = invoke(
        "source.read",
        {"sourceId": source_id},
        transient=True,
    )
    assert current_response.status_code == 200
    current = current_response.json()["result"]
    assert current["revision"] == 2
    assert current["body"] == winner["body"]

    history_response, _ = invoke(
        "source.history",
        {"sourceId": source_id},
        transient=True,
    )
    assert history_response.status_code == 200
    revisions = [
        item["revision"]
        for item in history_response.json()["result"]["items"]
    ]
    assert revisions == [2, 1]

    original_response, _ = invoke(
        "source.read",
        {"sourceId": source_id, "revision": 1},
        transient=True,
    )
    assert original_response.status_code == 200
    assert original_response.json()["result"]["body"] == TEN
