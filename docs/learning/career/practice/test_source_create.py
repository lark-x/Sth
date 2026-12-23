from sth_client import invoke


def test_create_and_read_source():
    response, _ = invoke(
        "source.create",
        {
            "kind": "setting",
            "title": "北港渡船",
            "body": "北港渡船的末班时间是晚上十点。",
        },
    )

    assert response.status_code == 200
    result = response.json()["result"]
    assert result["revision"] == 1
    assert result["title"] == "北港渡船"
    assert result["body"] == "北港渡船的末班时间是晚上十点。"

    source_id = result["sourceId"]
    read_response, _ = invoke(
        "source.read",
        {"sourceId": source_id},
        transient=True,
    )

    assert read_response.status_code == 200
    read_result = read_response.json()["result"]
    assert read_result["sourceId"] == source_id
    assert read_result["revision"] == 1
    assert read_result["title"] == "北港渡船"
    assert read_result["body"] == "北港渡船的末班时间是晚上十点。"
