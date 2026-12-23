from sth_client import invoke


TEN = "北港渡船的末班时间是晚上十点。"
ELEVEN = "北港渡船的末班时间是晚上十一点。"
NINE = "北港渡船的末班时间是晚上九点。"


def test_revise_source(source):
    source_id = source["sourceId"]

    response, _ = invoke(
        "source.revise",
        {
            "sourceId": source_id,
            "expectedRevision": 1,
            "body": ELEVEN,
        },
    )

    assert response.status_code == 200
    result = response.json()["result"]
    assert result["sourceId"] == source_id
    assert result["revision"] == 2
    assert result["title"] == source["title"]
    assert result["body"] == ELEVEN

    read_response, _ = invoke(
        "source.read",
        {"sourceId": source_id},
        transient=True,
    )

    assert read_response.status_code == 200
    read_result = read_response.json()["result"]
    assert read_result["revision"] == 2
    assert read_result["body"] == ELEVEN


def test_reject_stale_revision(source):
    source_id = source["sourceId"]

    revise_response, _ = invoke(
        "source.revise",
        {
            "sourceId": source_id,
            "expectedRevision": 1,
            "body": ELEVEN,
        },
    )
    assert revise_response.status_code == 200

    stale_response, _ = invoke(
        "source.revise",
        {
            "sourceId": source_id,
            "expectedRevision": 1,
            "body": NINE,
        },
    )

    assert stale_response.status_code == 409
    assert stale_response.json()["code"] == "source_revision_conflict"

    current_response, _ = invoke(
        "source.read",
        {"sourceId": source_id},
        transient=True,
    )
    assert current_response.status_code == 200
    current = current_response.json()["result"]
    assert current["revision"] == 2
    assert current["body"] == ELEVEN

    history_response, _ = invoke(
        "source.read",
        {"sourceId": source_id, "revision": 1},
        transient=True,
    )
    assert history_response.status_code == 200
    history = history_response.json()["result"]
    assert history["revision"] == 1
    assert history["body"] == TEN
