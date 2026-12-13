
# AI Intelligent Review Auto-Response Generation Agent

## Project Overview

This project is a prototype that helps businesses prepare responses to customer reviews.

It analyses customer review sentiment, generates a draft response, checks similarity against previous replies, identifies selected sensitive topics, and sends the response to a human approval inbox.

The application is developed using FastAPI and SQLite. It includes a browser interface, CSV/Excel bulk upload, and Excel report export.

## Main Features

- Generate responses for individual customer reviews.
- Process multiple reviews through CSV and Excel uploads.
- Classify reviews as Positive, Negative, Mixed, or Neutral.
- Generate responses using business and brand context.
- Compare new responses with previous replies.
- Detect selected legal complaints and refund requests.
- Identify possible personal or confidential information.
- Approve or reject generated responses.
- Store review and response history in SQLite.
- Export response records to Excel.

## Technologies Used

- Python
- FastAPI
- SQLite
- Pandas
- OpenPyXL
- HTML
- CSS
- JavaScript
- Pytest
- Ollama (Optional)

## Demo Mode and Ollama Mode

The application supports two modes.

**Demo Mode**

The default `APP_MODE=demo` uses phrase-based sentiment rules and predefined response templates. It does not call an AI language model.

**Ollama Mode**

The optional `APP_MODE=ollama` uses a locally installed Ollama model to generate customer responses.

If Ollama is unavailable, the application falls back to demo response templates.

The similarity check uses Python's `difflib.SequenceMatcher`. It is a lexical text comparison and does not use semantic embeddings.

This prototype does not publish responses to Google Business Profile.

## Installation and Setup

### Windows PowerShell

Open PowerShell inside the project folder.

Create a virtual environment:

```powershell
python -m venv .venv
```

Allow script execution for the current terminal session:

```powershell
Set-ExecutionPolicy -Scope Process -ExecutionPolicy Bypass
```

Activate the virtual environment:

```powershell
.venv\Scripts\Activate.ps1
```

Install dependencies:

```powershell
python -m pip install --upgrade pip
pip install -r requirements.txt
```

### macOS / Linux

Create a virtual environment:

```bash
python3 -m venv .venv
```

Activate it:

```bash
source .venv/bin/activate
```

Install dependencies:

```bash
python -m pip install --upgrade pip
pip install -r requirements.txt
```

## Run the Application

Start the FastAPI server:

```bash
uvicorn app.main:app --reload
```

Open the application in your browser:

- Browser Interface: http://127.0.0.1:8000
- API Documentation: http://127.0.0.1:8000/docs
- Health Check: http://127.0.0.1:8000/health

To stop the application, press `Ctrl + C` in the terminal.

## How to Use the Application

### 1. Generate a Single Response

1. Open the browser interface.
2. Enter the business name and brand name.
3. Select the business category.
4. Enter the customer review.
5. Click Generate Reply.
6. Review the sentiment and generated response.

### 2. Bulk Review Upload

The application supports:

- CSV files
- Excel `.xlsx` files
- Excel `.xls` files

The required review-text column can use one of these names:

- `Review Text`
- `review`
- `text`
- `customer review`

Optional columns:

- Review ID
- Business Name
- Brand Name
- Category
- Rating
- Language

The application processes each review and generates a response.

### 3. Approval Workflow

Generated responses are displayed in the Approval Inbox.

A user can:

- Approve a generated response.
- Reject a generated response.
- Refresh the response history.

All generated responses initially have a `PENDING` approval status.

Approval only updates the status in the local application. It does not publish the response to Google Business Profile.

### 4. Excel Report Export

The application provides an option to download the response history as an Excel report.

The export endpoint is:

`http://127.0.0.1:8000/export`

## API Endpoints

| Method | Endpoint | Description |
|---|---|---|
| GET | `/` | Browser interface |
| GET | `/health` | Application health and mode |
| POST | `/api/generate` | Generate a single response |
| POST | `/api/upload` | Process CSV/Excel reviews |
| GET | `/api/responses` | Retrieve response history |
| POST | `/api/responses/{id}/approve` | Approve a response |
| POST | `/api/responses/{id}/reject` | Reject a response |
| GET | `/export` | Download Excel report |

## Project Architecture

```text
Customer Reviews
       |
       v
Browser / CSV / Excel Upload
       |
       v
    FastAPI
       |
       v
Sentiment Classification
       |
       v
   Guardrail Checks
       |
       v
 Response Generation
       |
       +-------------------+
       |                   |
       v                   v
 Demo Templates       Ollama Model
       |                   |
       +---------+---------+
                 |
                 v
       Similarity Checking
                 |
                 v
          SQLite Database
                 |
                 v
       Human Approval Inbox
                 |
          +------+------+
          |             |
          v             v
       Approve        Reject
          |
          v
      Excel Export

No live Google Business Profile publishing
```

## Guardrails and Human Review

The application checks for selected sensitive topics, including:

- Legal complaints.
- Refund and compensation requests.
- Possible personal or confidential information.

When a matching phrase is detected, the response record is marked as `FLAGGED`, and the reason is returned.

Every generated response remains pending until a human approves or rejects it.

These are basic prototype safeguards, not a complete legal or privacy review system.

## Automated Testing

The project includes automated tests using Pytest.

Run the tests:

```powershell
pytest -v
```

The tests cover:

- Positive sentiment.
- Negative sentiment.
- Mixed sentiment.
- Neutral sentiment.
- Negation handling.
- Complaint identification.
- Legal and refund guardrails.
- Response generation.
- Approval and rejection APIs.
- Health endpoint.
- Excel export.

The current local test run completed with 17 passed tests and 1 deprecation warning.

## Current Limitations

- Demo mode uses predefined response templates.
- Demo sentiment classification uses phrase-based rules.
- Demo responses are primarily English-oriented.
- Ollama requires a locally installed model and running service.
- Similarity checking uses lexical text comparison, not semantic embeddings.
- Guardrails use a limited set of keywords.
- Authentication and role-based access control are not implemented.
- There is no live Google Business Profile API integration.
- Responses are not automatically published to Google.

## Future Improvements

- Integrate a trained sentiment analysis model.
- Improve complaint and attribute extraction.
- Add semantic similarity using embeddings.
- Improve multilingual response generation.
- Add user authentication and role-based permissions.
- Implement a detailed audit trail.
- Integrate Google Business Profile API with secure authentication and explicit publishing confirmation.

## Assessment Summary

This project demonstrates a working prototype for customer review sentiment classification, automated draft response generation, response similarity checking, sensitive-topic detection, bulk processing, and human approval management.

The current implementation is intended as an assessment prototype and not a production-ready Google Business Profile publishing system.
