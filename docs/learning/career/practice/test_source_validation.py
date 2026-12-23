import pytest

from sth_client import invoke


@pytest.mark.parametrize(
    ("title", "body", "expected_code"),
    [
        ("北港渡船", "", "operation_invalid_input"),
        ("北港渡船", "   ", "operation_invalid_input"),
        ("   ", "北港渡船的末班时间是晚上十点。", "operation_invalid_input"),
        ("a" * 301, "北港渡船的末班时间是晚上十点。", "operation_invalid_input"),
        ("北港渡船", "a" * 100001, "operation_invalid_input"),
        ("北港渡船", "文本\0末尾", "source_invalid_text"),
    ],
)
def test_rejects_invalid_source(title, body, expected_code):
    response, _ = invoke(
        "source.create",
        {
            "kind": "setting",
            "title": title,
            "body": body,
        },
    )

    assert response.status_code == 400
    assert response.json()["code"] == expected_code
