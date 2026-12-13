
import os
import io
import sqlite3
import re
import difflib
from datetime import datetime, timezone
from typing import Optional

import pandas as pd
import requests
from fastapi import FastAPI, UploadFile, File, HTTPException
from fastapi.responses import FileResponse, StreamingResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel


#  CONFIGURATION

DB = os.getenv("DATABASE_PATH", "responses.db")
MODE = os.getenv("APP_MODE", "demo").lower()
OLLAMA_URL = os.getenv("OLLAMA_URL", "http://localhost:11434")
OLLAMA_MODEL = os.getenv("OLLAMA_MODEL", "llama3.2")
THRESHOLD = float(os.getenv("UNIQUENESS_THRESHOLD", "0.72"))

BASE_DIR = os.path.dirname(os.path.abspath(__file__))

app = FastAPI(
    title="GBP Intelligent Review Response Agent",
    version="2.0.0"
)

app.mount(
    "/static",
    StaticFiles(directory=os.path.join(BASE_DIR, "static")),
    name="static"
)


#  DATABASE

def db():
    con = sqlite3.connect(DB)
    con.row_factory = sqlite3.Row

    con.execute(
        """
        CREATE TABLE IF NOT EXISTS responses(
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            review_id TEXT,
            business_name TEXT,
            brand_name TEXT,
            category TEXT,
            review_text TEXT,
            sentiment TEXT,
            response TEXT,
            uniqueness_score REAL,
            guardrail_status TEXT,
            approval_status TEXT,
            publishing_status TEXT,
            language TEXT,
            created_at TEXT
        )
        """
    )

    con.commit()
    return con


#  REQUEST MODEL

class ReviewIn(BaseModel):
    review_id: Optional[str] = None
    business_name: str = "Demo Store"
    brand_name: str = "Demo Brand"
    category: str = "retail"
    review_text: str
    rating: Optional[float] = None
    language: str = "English"
    brand_tone: str = "warm, professional and concise"


#  SENTIMENT ANALYSIS

POSITIVE_PHRASES = [
    "good", "great", "excellent", "friendly", "helpful",
    "quick", "fast", "clean", "love", "amazing",
    "delicious", "satisfied", "perfect", "comfortable",
    "polite", "professional", "recommend", "wonderful",
    "on time", "smooth", "fantastic", "awesome"
]

NEGATIVE_PHRASES = [
    "not helpful", "unhelpful", "not good",
    "not satisfied", "not happy", "not friendly",
    "not clean", "not worth", "poor", "bad",
    "terrible", "rude", "slow", "delayed",
    "late", "dirty", "expensive", "refund",
    "disappointed", "worst", "damaged", "broken",
    "faulty", "unprofessional", "missing",
    "never arrived", "waste of money", "long wait",
    "waiting time", "low quality", "poor quality"
]


def has_phrase(text: str, phrase: str) -> bool:
    return re.search(
        r"(?<!\w)" + re.escape(phrase) + r"(?!\w)",
        text
    ) is not None


def sentiment(text, rating=None):
    t = re.sub(r"\s+", " ", str(text).lower()).strip()

    negative_hits = [
        phrase for phrase in NEGATIVE_PHRASES
        if has_phrase(t, phrase)
    ]

    positive_hits = []

    for phrase in POSITIVE_PHRASES:
        if not has_phrase(t, phrase):
            continue

        negation_pattern = (
            r"\b(?:not|never|no longer|isn't|wasn't|aren't|weren't|"
            r"don't|doesn't|didn't)\s+(?:\w+\s+){0,2}"
            + re.escape(phrase) + r"\b"
        )

        if not re.search(negation_pattern, t):
            positive_hits.append(phrase)

    if positive_hits and negative_hits:
        return "Mixed"

    if negative_hits or (
        rating is not None and 0 < rating <= 2
    ):
        return "Negative"

    if positive_hits or (
        rating is not None and rating >= 4
    ):
        return "Positive"

    return "Neutral"


#  GUARDRAILS 

def guardrails(text):
    t = str(text).lower()
    reasons = []

    if any(w in t for w in [
        "lawyer", "legal notice", "court", "police",
        "lawsuit", "fraud", "medical negligence"
    ]):
        reasons.append(
            "Potential legal or sensitive complaint"
        )

    if any(w in t for w in [
        "refund", "compensation",
        "money back", "free replacement"
    ]):
        reasons.append(
            "Refund or compensation request: do not promise an outcome"
        )

    if any(w in t for w in [
        "account number", "password",
        "credit card", "ssn", "aadhaar"
    ]):
        reasons.append(
            "Possible personal or confidential information"
        )

    return (
        "FLAGGED" if reasons else "PASSED",
        "; ".join(reasons)
    )


# OPTIONAL LOCAL LLM 

def ollama_generate(prompt):
    response = requests.post(
        f"{OLLAMA_URL}/api/generate",
        json={
            "model": OLLAMA_MODEL,
            "prompt": prompt,
            "stream": False
        },
        timeout=90
    )

    response.raise_for_status()

    return response.json()["response"].strip()


#  NEGATIVE ISSUE DETECTION 

def is_negative_clause(clause):
    """
    Check whether a review clause contains a negative statement.
    Positive descriptions such as excellent quality and friendly
    staff should not be treated as complaints.
    """

    negative_cues = [
        "terrible", "worst", "poor", "bad",
        "slow", "delayed", "delay", "late",
        "rude", "dirty", "expensive", "overpriced",
        "disappointed", "unhelpful", "broken",
        "damaged", "faulty", "missing", "wrong",
        "unprofessional", "uncomfortable",
        "long wait", "too long", "waste of money",
        "not good", "not helpful", "not satisfied",
        "not happy", "not friendly", "not clean",
        "not worth", "never arrived",
        "cold", "stale", "undercooked",
        "overcooked", "burnt", "tasteless"
    ]

    clause = clause.lower()

    for cue in negative_cues:
        if not has_phrase(clause, cue):
            continue

        # Avoid treating "not slow" or "not delayed"
        # as a negative complaint.
        if cue in [
            "slow", "delayed", "delay", "late",
            "poor", "bad", "terrible", "rude",
            "dirty", "expensive", "overpriced",
            "broken", "damaged", "faulty"
        ]:
            negated = re.search(
                r"\b(?:not|never|no longer|isn't|wasn't)\s+"
                r"(?:\w+\s+){0,2}" + re.escape(cue) + r"\b",
                clause
            )

            if negated:
                continue

        return True

    return False


def complaint_details(text):
    """
    Extract only topics that appear in negative review clauses.
    """

    clauses = re.split(
        r"[.!?;\n]+|\bbut\b|\bhowever\b|\balthough\b",
        str(text).lower()
    )

    patterns = [
        (
            ["delivery", "shipping", "arrived",
             "parcel", "shipment"],
            "the delivery delay"
        ),
        (
            ["food", "meal", "dish", "cold",
             "stale", "undercooked", "overcooked",
             "burnt", "tasteless"],
            "the cold food"
        ),
        (
            ["product quality", "quality", "damaged",
             "broken", "faulty"],
            "the product quality concern"
        ),
        (
            ["customer support", "customer service",
             "support team", "staff", "employee"],
            "the service you received"
        ),
        (
            ["waiting", "wait", "appointment delay",
             "long queue", "queue"],
            "the waiting time"
        ),
        (
            ["price", "expensive", "cost", "overpriced"],
            "your concern about the price"
        ),
        (
            ["clean", "dirty", "hygiene"],
            "the cleanliness concern"
        ),
        (
            ["order", "wrong item", "missing item"],
            "the issue with your order"
        ),
        (
            ["refund", "compensation", "money back"],
            "your refund or compensation request"
        )
    ]

    issues = []

    for keywords, label in patterns:
        for clause in clauses:

            contains_topic = any(
                keyword in clause for keyword in keywords
            )

            if contains_topic and is_negative_clause(clause):
                if label not in issues:
                    issues.append(label)

                break

    return issues[:3]


# RESPONSE GENERATION

def generate(item, review_sentiment, history):

    if MODE == "ollama":
        try:
            prompt = f"""
Write one unique, natural customer review response.

Business: {item.business_name}
Brand: {item.brand_name}
Category: {item.category}
Review: {item.review_text}
Sentiment: {review_sentiment}
Language: {item.language}
Brand tone: {item.brand_tone}

Previous replies to avoid copying:
{history[-8:]}

Rules:
- Address only the actual negative concerns.
- Recognise positive feedback accurately.
- Be empathetic for negative feedback.
- Do not invent facts.
- Do not promise refunds or compensation.
- Keep the response under 90 words.
- Respond in the requested language.
"""

            return ollama_generate(prompt)

        except Exception:
            pass

    business = item.business_name
    issues = complaint_details(item.review_text)
    if len(issues) == 1:
        issue_text = issues[0]
    elif len(issues) == 2:
        issue_text = f"{issues[0]} and {issues[1]}"
    elif len(issues) > 2:
        issue_text = ", ".join(issues[:-1]) + ", and " + issues[-1]
    else:
        issue_text = ""

    if review_sentiment == "Positive":

        options = [
            f"Thank you for your kind feedback about {business}. "
            "We're glad you had a good experience and appreciate your support.",

            f"We're happy to hear you had a positive experience at {business}. "
            "Thank you for taking the time to share it.",

            f"Thank you for choosing {business}. "
            "Your positive feedback means a lot to our team."
        ]

    elif review_sentiment == "Negative":

        if issue_text:
            options = [
                f"We're sorry your experience at {business} did not meet "
                f"expectations. We understand your concern about {issue_text}. "
                "Thank you for bringing this to our attention.",

                f"Thank you for sharing your feedback. We're sorry to hear "
                f"about {issue_text} during your experience with {business}. "
                "We appreciate you letting us know.",

                f"We apologise that your experience with {business} was "
                f"disappointing, especially regarding {issue_text}. "
                "Your feedback is important to us."
            ]

        else:
            options = [
                f"We're sorry your experience at {business} did not meet "
                "expectations. Thank you for bringing your concerns to our attention.",

                "We appreciate you sharing this concern. We're sorry for the "
                "frustration you experienced and value your feedback.",

                f"Thank you for letting us know about your experience at {business}. "
                "We understand your disappointment."
            ]

    elif review_sentiment == "Mixed":

        if issue_text:
            options = [
                f"Thank you for your feedback about {business}. We're glad "
                f"some parts of your experience went well, and we're sorry "
                f"about {issue_text}. We appreciate you bringing this to our attention.",

                f"We appreciate you highlighting both the positive and the "
                f"areas that disappointed you, particularly {issue_text}. "
                "Thank you for helping us understand your experience.",

                f"Thank you for sharing a balanced review. We're pleased "
                f"there were positives, and we're sorry about {issue_text}."
            ]

        else:
            options = [
                f"Thank you for recognising the positives and also pointing "
                f"out where {business} fell short. We appreciate the balanced feedback.",

                "We're pleased some parts of your experience went well, and "
                "we're sorry about the aspects that disappointed you.",

                f"Your feedback gives us both encouragement and areas to improve. "
                f"Thank you for sharing it with the {business} team."
            ]

    else:

        options = [
            f"Thank you for sharing your feedback about {business}. "
            "We appreciate you taking the time to let us know.",

            f"We value hearing from customers. Thank you for choosing {business} "
            "and sharing your experience.",

            "Thank you for getting in touch with your feedback. "
            "We appreciate the opportunity to hear from you."
        ]

    seed = sum(
        ord(char)
        for char in item.review_text + item.business_name
    )

    seed += len(history) * 7

    return options[seed % len(options)]


# DUPLICATE RESPONSE CHECK

def similarity(first, second):
    first_clean = re.sub(r"\W+", " ", first.lower())
    second_clean = re.sub(r"\W+", " ", second.lower())

    return difflib.SequenceMatcher(
        None, first_clean, second_clean
    ).ratio()


#  MAIN RESPONSE WORKFLOW 

def create_response(item):

    review_sentiment = sentiment(
        item.review_text,
        item.rating
    )

    con = db()

    rows = con.execute(
        """
        SELECT response FROM responses
        WHERE lower(brand_name)=lower(?)
        OR lower(business_name)=lower(?)
        ORDER BY id DESC
        """,
        (item.brand_name, item.business_name)
    ).fetchall()

    history = [
        row["response"] for row in rows
    ]

    reply = generate(
        item,
        review_sentiment,
        history
    )

    highest_similarity = max(
        [
            similarity(reply, old_reply)
            for old_reply in history
        ],
        default=0.0
    )

    if highest_similarity > THRESHOLD and MODE == "ollama":
        try:
            rewritten = ollama_generate(
                "Rewrite this customer reply with the same meaning "
                "but different wording. Do not add facts or promises: "
                + reply
            )
            if rewritten:
                reply = rewritten
                highest_similarity = max(
                    [
                        similarity(reply, old_reply)
                        for old_reply in history
                    ],
                    default=0.0
                )
        except Exception:
            pass

    guard_status, guard_reason = guardrails(
        item.review_text
    )

    approval_status = "PENDING"

    con.execute(
        """
        INSERT INTO responses(
            review_id, business_name, brand_name, category,
            review_text, sentiment, response, uniqueness_score,
            guardrail_status, approval_status, publishing_status,
            language, created_at
        )
        VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?)
        """,
        (
            item.review_id or
            f"REV-{datetime.now().strftime('%H%M%S%f')}",

            item.business_name,
            item.brand_name,
            item.category,
            item.review_text,
            review_sentiment,
            reply,
            round(1 - highest_similarity, 3),
            guard_status,
            approval_status,
            "NOT_PUBLISHED",
            item.language,
            datetime.now(timezone.utc).isoformat()
        )
    )

    con.commit()

    response_id = con.execute(
        "SELECT last_insert_rowid()"
    ).fetchone()[0]

    con.close()

    return {
        "id": response_id,
        "review_id": item.review_id,
        "business_name": item.business_name,
        "brand_name": item.brand_name,
        "sentiment": review_sentiment,
        "generated_response": reply,
        "uniqueness_score": round(
            1 - highest_similarity, 3
        ),
        "guardrail_status": guard_status,
        "guardrail_reason": guard_reason,
        "approval_status": approval_status,
        "publishing_status": "NOT_PUBLISHED",
        "language": item.language,
        "mode": MODE
    }


# FASTAPI HOME 

@app.get("/")
def home():
    return FileResponse(
        os.path.join(BASE_DIR, "templates", "index.html")
    )


#  GENERATE RESPONSE API 

@app.post("/api/generate")
def api_generate(item: ReviewIn):

    if not item.review_text.strip():
        raise HTTPException(
            400,
            "Review text is required"
        )

    return create_response(item)


# BULK UPLOAD API

@app.post("/api/upload")
async def upload(file: UploadFile = File(...)):

    filename = (file.filename or "").lower()

    if not (
        filename.endswith(".xlsx")
        or filename.endswith(".xls")
        or filename.endswith(".csv")
    ):
        raise HTTPException(
            400,
            "Upload Excel or CSV"
        )

    raw = await file.read()

    try:
        if filename.endswith(".csv"):
            df = pd.read_csv(io.BytesIO(raw))
        else:
            df = pd.read_excel(io.BytesIO(raw))

    except Exception as error:
        raise HTTPException(
            400,
            f"Could not read file: {error}"
        )

    columns = {
        str(column).strip().lower(): column
        for column in df.columns
    }

    text_column = next(
        (
            columns[key]
            for key in [
                "review text",
                "review",
                "text",
                "customer review"
            ]
            if key in columns
        ),
        None
    )

    if text_column is None:
        raise HTTPException(
            400,
            "Missing required column: Review Text"
        )

    results = []

    for _, row in df.iterrows():

        review_text = (
            str(row[text_column])
            if pd.notna(row[text_column])
            else ""
        )

        if not review_text.strip():
            continue

        def value(*keys, default=None):
            for key in keys:
                if key in columns and pd.notna(row[columns[key]]):
                    return row[columns[key]]

            return default

        rating_value = value(
            "rating",
            "star rating",
            default=None
        )

        try:
            rating_value = (
                float(rating_value)
                if rating_value is not None
                else None
            )
        except (TypeError, ValueError):
            rating_value = None

        item = ReviewIn(
            review_id=str(
                value("review id", "id", default="")
            ) or None,

            business_name=str(
                value(
                    "business name",
                    "business",
                    default="Demo Store"
                )
            ),

            brand_name=str(
                value(
                    "brand name",
                    "brand",
                    default="Demo Brand"
                )
            ),

            category=str(
                value(
                    "category",
                    "business category",
                    default="retail"
                )
            ),

            review_text=review_text,
            rating=rating_value,

            language=str(
                value("language", default="English")
            )
        )

        results.append(
            create_response(item)
        )

    return {
        "processed": len(results),
        "mode": MODE,
        "results": results
    }


# GET ALL RESPONSES API

@app.get("/api/responses")
def responses():

    con = db()

    rows = con.execute(
        "SELECT * FROM responses ORDER BY id DESC"
    ).fetchall()

    con.close()

    return [
        dict(row) for row in rows
    ]


#  APPROVE RESPONSE API

@app.post("/api/responses/{response_id}/approve")
def approve(response_id: int):

    con = db()

    cursor = con.execute(
        """
        UPDATE responses
        SET approval_status='APPROVED'
        WHERE id=?
        """,
        (response_id,)
    )

    con.commit()
    con.close()

    if not cursor.rowcount:
        raise HTTPException(
            404,
            "Response not found"
        )

    return {
        "id": response_id,
        "approval_status": "APPROVED",
        "publishing_status": "NOT_PUBLISHED",
        "note": (
            "Approval is recorded; live GBP publishing "
            "is not configured."
        )
    }


#  REJECT RESPONSE API

@app.post("/api/responses/{response_id}/reject")
def reject(response_id: int):

    con = db()

    cursor = con.execute(
        """
        UPDATE responses
        SET approval_status='REJECTED'
        WHERE id=?
        """,
        (response_id,)
    )

    con.commit()
    con.close()

    if not cursor.rowcount:
        raise HTTPException(
            404,
            "Response not found"
        )

    return {
        "id": response_id,
        "approval_status": "REJECTED"
    }


#  EXCEL EXPORT API

@app.get("/export")
def export():

    con = db()

    rows = [
        dict(row)
        for row in con.execute(
            "SELECT * FROM responses ORDER BY id"
        )
    ]

    con.close()

    output = io.BytesIO()

    with pd.ExcelWriter(
        output,
        engine="openpyxl"
    ) as writer:

        pd.DataFrame(rows).to_excel(
            writer,
            index=False,
            sheet_name="Response Report"
        )

    output.seek(0)

    return StreamingResponse(
        output,
        media_type=(
            "application/vnd.openxmlformats-officedocument."
            "spreadsheetml.sheet"
        ),
        headers={
            "Content-Disposition":
            "attachment; filename=review_response_report.xlsx"
        }
    )


#  HEALTH CHECK API

@app.get("/health")
def health():

    return {
        "status": "ok",
        "mode": MODE
    }
