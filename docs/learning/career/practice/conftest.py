import pytest

from sth_client import invoke


@pytest.fixture
def source():
    response, _ = invoke(
        "source.create",
        {
            "kind": "setting",
            "title": "北港渡船",
            "body": "北港渡船的末班时间是晚上十点。",
        },
    )
    assert response.status_code == 200
    return response.json()["result"]

