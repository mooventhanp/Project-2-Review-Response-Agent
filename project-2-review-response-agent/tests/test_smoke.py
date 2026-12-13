import importlib
import sys
from pathlib import Path

from fastapi.testclient import TestClient

# Make the project root importable when pytest is run from the project folder.
sys.path.insert(0, str(Path(__file__).resolve().parents[1]))


def load_app(tmp_path, monkeypatch):
    """Load the application with an isolated SQLite database for each test."""
    module = importlib.import_module("app.main")
    monkeypatch.setattr(module, "DB", str(tmp_path / "test.sqlite3"))
    return module, TestClient(module.app)


def test_health_endpoint(tmp_path, monkeypatch):
    module, client = load_app(tmp_path, monkeypatch)

    response = client.get("/health")

    assert response.status_code == 200
    assert response.json()["status"] == "ok"
    assert response.json()["mode"] in ("demo", "ollama")


def test_positive_sentiment():
    from app.main import sentiment

    assert sentiment("Excellent product and friendly staff") == "Positive"


def test_negative_sentiment_and_negation():
    from app.main import sentiment

    assert sentiment(
        "The product quality was poor and customer support was not helpful."
    ) == "Negative"


def test_mixed_sentiment():
    from app.main import sentiment

    assert sentiment(
        "The staff were friendly, but the delivery was very slow."
    ) == "Mixed"


def test_neutral_sentiment():
    from app.main import sentiment

    assert sentiment("I visited the store yesterday.") == "Neutral"


def test_negative_rating_is_negative():
    from app.main import sentiment

    assert sentiment("The experience was okay.", rating=1) == "Negative"


def test_positive_rating_is_positive():
    from app.main import sentiment

    assert sentiment("The experience was okay.", rating=5) == "Positive"


def test_complaint_details_identify_delivery_and_support():
    from app.main import complaint_details

    issues = complaint_details(
        "The delivery was late and customer support was not helpful."
    )

    assert "the delivery delay" in issues
    assert "the service you received" in issues


def test_guardrails_flag_legal_and_refund_requests():
    from app.main import guardrails

    status, reason = guardrails(
        "I will file a lawsuit and demand a refund."
    )

    assert status == "FLAGGED"
    assert "legal or sensitive complaint" in reason
    assert "Refund or compensation request" in reason


def test_generate_response_creates_pending_record(tmp_path, monkeypatch):
    module, client = load_app(tmp_path, monkeypatch)

    response = client.post(
        "/api/generate",
        json={
            "business_name": "Test Store",
            "brand_name": "Test Brand",
            "category": "retail",
            "review_text": (
                "The product quality was poor and customer support was not helpful."
            ),
            "rating": 1,
            "language": "English",
        },
    )

    assert response.status_code == 200
    body = response.json()
    assert body["sentiment"] == "Negative"
    assert body["approval_status"] == "PENDING"
    assert body["publishing_status"] == "NOT_PUBLISHED"
    assert body["guardrail_status"] == "PASSED"
    assert "product quality" in body["generated_response"].lower()


def test_legal_and_refund_review_is_flagged(tmp_path, monkeypatch):
    module, client = load_app(tmp_path, monkeypatch)

    response = client.post(
        "/api/generate",
        json={
            "review_text": (
                "I will file a lawsuit against this store and demand a refund."
            )
        },
    )

    assert response.status_code == 200
    body = response.json()
    assert body["sentiment"] == "Negative"
    assert body["guardrail_status"] == "FLAGGED"
    assert "legal or sensitive complaint" in body["guardrail_reason"]
    assert "Refund or compensation request" in body["guardrail_reason"]
    assert body["approval_status"] == "PENDING"


def test_approval_and_rejection_endpoints(tmp_path, monkeypatch):
    module, client = load_app(tmp_path, monkeypatch)

    first = client.post(
        "/api/generate",
        json={"review_text": "Excellent service and friendly staff."},
    )
    second = client.post(
        "/api/generate",
        json={"review_text": "The product was damaged and poor."},
    )

    assert first.status_code == 200
    assert second.status_code == 200

    approved_id = first.json()["id"]
    rejected_id = second.json()["id"]

    approve_response = client.post(
        f"/api/responses/{approved_id}/approve"
    )
    reject_response = client.post(
        f"/api/responses/{rejected_id}/reject"
    )

    assert approve_response.status_code == 200
    assert approve_response.json()["approval_status"] == "APPROVED"
    assert approve_response.json()["publishing_status"] == "NOT_PUBLISHED"

    assert reject_response.status_code == 200
    assert reject_response.json()["approval_status"] == "REJECTED"

    records = client.get("/api/responses").json()
    statuses = {record["id"]: record["approval_status"] for record in records}

    assert statuses[approved_id] == "APPROVED"
    assert statuses[rejected_id] == "REJECTED"


def test_rejects_empty_review(tmp_path, monkeypatch):
    module, client = load_app(tmp_path, monkeypatch)

    response = client.post(
        "/api/generate",
        json={"review_text": ""},
    )

    assert response.status_code in (400, 422)


def test_excel_export_endpoint(tmp_path, monkeypatch):
    module, client = load_app(tmp_path, monkeypatch)

    generated = client.post(
        "/api/generate",
        json={"review_text": "The staff were friendly and helpful."},
    )
    assert generated.status_code == 200

    response = client.get("/export")

    assert response.status_code == 200
    assert "spreadsheetml" in response.headers["content-type"]


def test_response_list_endpoint(tmp_path, monkeypatch):
    module, client = load_app(tmp_path, monkeypatch)

    created = client.post(
        "/api/generate",
        json={"review_text": "The delivery was very slow."},
    )
    assert created.status_code == 200

    response = client.get("/api/responses")

    assert response.status_code == 200
    assert isinstance(response.json(), list)
    assert any(row["id"] == created.json()["id"] for row in response.json())
