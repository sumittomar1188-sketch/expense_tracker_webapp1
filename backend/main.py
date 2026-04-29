import datetime
import hashlib
import json
import os
from pathlib import Path
import re
import secrets
import sqlite3
import urllib.error
import urllib.parse
import urllib.request
from typing import Dict, Generator, List

from fastapi import Depends, FastAPI, Header, HTTPException, status
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse
from pydantic import BaseModel

BASE_DIR = Path(__file__).resolve().parent
PROJECT_ROOT = BASE_DIR.parent
FRONTEND_DIR = PROJECT_ROOT / "frontend"
DATABASE_FILE = BASE_DIR / "database.db"
GOOGLE_CLIENT_ID = os.getenv("GOOGLE_CLIENT_ID", "")

app = FastAPI(title="Expense Tracker API")
app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=False,
    allow_methods=["*"],
    allow_headers=["*"],
)

class SignupRequest(BaseModel):
    username: str
    email: str
    password: str


class LoginRequest(BaseModel):
    username_or_email: str
    password: str


class GoogleLoginRequest(BaseModel):
    id_token: str


class ExpenseCreate(BaseModel):
    name: str
    amount: int
    category: str
    date: str


class Expense(ExpenseCreate):
    id: int


def get_db() -> Generator[sqlite3.Connection, None, None]:
    connection = sqlite3.connect(str(DATABASE_FILE), check_same_thread=False)
    connection.row_factory = sqlite3.Row
    try:
        yield connection
    finally:
        connection.close()


def hash_password(password: str, salt: bytes | None = None) -> str:
    salt = salt or secrets.token_bytes(16)
    pwd_hash = hashlib.pbkdf2_hmac("sha256", password.encode("utf-8"), salt, 100000)
    return f"{salt.hex()}${pwd_hash.hex()}"


def verify_password(password: str, stored_hash: str) -> bool:
    try:
        salt_hex, expected_hash = stored_hash.split("$", 1)
    except ValueError:
        return False

    salt = bytes.fromhex(salt_hex)
    actual_hash = hashlib.pbkdf2_hmac("sha256", password.encode("utf-8"), salt, 100000)
    return secrets.compare_digest(actual_hash.hex(), expected_hash)


def normalize_email(email: str) -> str:
    return email.strip().lower()


def validate_email(email: str) -> bool:
    return bool(re.fullmatch(r"[^@\s]+@[^@\s]+\.[^@\s]+", email.strip()))


def validate_expense_date(date_value: str) -> str:
    date_text = date_value.strip()
    try:
        datetime.date.fromisoformat(date_text)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail="Date must be in YYYY-MM-DD format") from exc
    return date_text


def normalize_category(category: str) -> str:
    return re.sub(r"\s+", " ", category.strip())


def build_category_totals(rows: List[sqlite3.Row]) -> Dict[str, int]:
    normalized_totals: Dict[str, Dict[str, object]] = {}

    for row in rows:
        raw_category = row["category"] or ""
        clean_category = normalize_category(str(raw_category))
        if not clean_category:
            continue

        key = clean_category.lower()
        amount = int(row["amount"])
        existing = normalized_totals.get(key)

        if existing is None:
            normalized_totals[key] = {
                "category": clean_category.title(),
                "total": amount,
            }
        else:
            existing["total"] = int(existing["total"]) + amount

    return {
        str(value["category"]): int(value["total"])
        for value in normalized_totals.values()
    }


def create_session(db: sqlite3.Connection, user_id: int) -> str:
    token = secrets.token_urlsafe(32)
    cursor = db.cursor()
    cursor.execute(
        "INSERT INTO sessions (token, user_id, created_at) VALUES (?, ?, ?)",
        (token, user_id, datetime.datetime.utcnow().isoformat()),
    )
    db.commit()
    return token


def get_user_by_token(db: sqlite3.Connection, token: str) -> sqlite3.Row | None:
    cursor = db.cursor()
    cursor.execute(
        "SELECT users.* FROM users JOIN sessions ON users.id = sessions.user_id WHERE sessions.token = ?",
        (token,),
    )
    return cursor.fetchone()


def get_user_by_username(db: sqlite3.Connection, username: str) -> sqlite3.Row | None:
    cursor = db.cursor()
    cursor.execute("SELECT * FROM users WHERE username = ?", (username.strip().lower(),))
    return cursor.fetchone()


def get_user_by_email(db: sqlite3.Connection, email: str) -> sqlite3.Row | None:
    cursor = db.cursor()
    cursor.execute("SELECT * FROM users WHERE email = ?", (normalize_email(email),))
    return cursor.fetchone()


def get_user_by_username_or_email(db: sqlite3.Connection, identifier: str) -> sqlite3.Row | None:
    identifier = identifier.strip()
    if validate_email(identifier):
        return get_user_by_email(db, identifier)
    return get_user_by_username(db, identifier.lower())


def get_token_from_header(authorization: str | None = Header(None)) -> str:
    if not authorization:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Missing authorization header")
    scheme, _, token = authorization.partition(" ")
    if scheme.lower() != "bearer" or not token:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Invalid authorization header")
    return token


def get_current_user(token: str = Depends(get_token_from_header), db: sqlite3.Connection = Depends(get_db)) -> sqlite3.Row:
    user = get_user_by_token(db, token)
    if user is None:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Invalid or expired token")
    return user


def verify_google_token(id_token: str) -> Dict[str, str]:
    if not GOOGLE_CLIENT_ID:
        raise HTTPException(status_code=status.HTTP_500_INTERNAL_SERVER_ERROR, detail="Google sign-in is not configured")

    url = f"https://oauth2.googleapis.com/tokeninfo?id_token={urllib.parse.quote(id_token)}"
    try:
        with urllib.request.urlopen(url) as response:
            payload = json.load(response)
    except urllib.error.HTTPError:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Unable to verify Google token")

    if payload.get("aud") != GOOGLE_CLIENT_ID:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Google token audience mismatch")
    if payload.get("email_verified") not in ("1", "true", True):
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Google email address is not verified")

    return {
        "email": normalize_email(payload.get("email", "")),
        "name": payload.get("name", ""),
    }


def init_db() -> None:
    if not DATABASE_FILE.exists():
        DATABASE_FILE.touch()

    with sqlite3.connect(str(DATABASE_FILE)) as connection:
        connection.execute(
            """
            CREATE TABLE IF NOT EXISTS users (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                username TEXT NOT NULL UNIQUE,
                email TEXT NOT NULL UNIQUE,
                password_hash TEXT NOT NULL,
                created_at TEXT NOT NULL
            )
            """
        )
        connection.execute(
            """
            CREATE TABLE IF NOT EXISTS sessions (
                token TEXT PRIMARY KEY,
                user_id INTEGER NOT NULL,
                created_at TEXT NOT NULL,
                FOREIGN KEY (user_id) REFERENCES users(id)
            )
            """
        )

        cursor = connection.cursor()
        cursor.execute(
            "SELECT name FROM sqlite_master WHERE type='table' AND name='expenses'"
        )
        if cursor.fetchone():
            cursor.execute("PRAGMA table_info(expenses)")
            column_names = [row[1] for row in cursor.fetchall()]
            if "user_id" not in column_names:
                connection.execute("ALTER TABLE expenses ADD COLUMN user_id INTEGER NOT NULL DEFAULT 0")
        else:
            connection.execute(
                """
                CREATE TABLE IF NOT EXISTS expenses (
                    id INTEGER PRIMARY KEY AUTOINCREMENT,
                    name TEXT NOT NULL,
                    amount INTEGER NOT NULL,
                    category TEXT NOT NULL,
                    date TEXT NOT NULL,
                    user_id INTEGER NOT NULL DEFAULT 0,
                    FOREIGN KEY (user_id) REFERENCES users(id)
                )
                """
            )
        connection.commit()


@app.on_event("startup")
def startup_event() -> None:
    init_db()


def row_to_dict(row: sqlite3.Row) -> Dict[str, object]:
    return {key: row[key] for key in row.keys()}


@app.get("/config")
def get_public_config() -> Dict[str, str]:
    return {"google_client_id": GOOGLE_CLIENT_ID}


@app.post("/signup")
def signup(signup: SignupRequest, db: sqlite3.Connection = Depends(get_db)) -> Dict[str, object]:
    username = signup.username.strip().lower()
    email = normalize_email(signup.email)
    password = signup.password.strip()

    if not username or not email or not password:
        raise HTTPException(status_code=400, detail="Username, email, and password are required")
    if not validate_email(email):
        raise HTTPException(status_code=400, detail="Invalid email address")
    if len(password) < 6:
        raise HTTPException(status_code=400, detail="Password must be at least 6 characters")
    if get_user_by_username(db, username):
        raise HTTPException(status_code=400, detail="Username is already taken")
    if get_user_by_email(db, email):
        raise HTTPException(status_code=400, detail="Email is already registered")

    password_hash = hash_password(password)
    cursor = db.cursor()
    cursor.execute(
        "INSERT INTO users (username, email, password_hash, created_at) VALUES (?, ?, ?, ?)",
        (username, email, password_hash, datetime.datetime.utcnow().isoformat()),
    )
    db.commit()
    user_id = cursor.lastrowid
    token = create_session(db, user_id)
    return {"token": token, "username": username, "email": email}


@app.post("/login")
def login(login_data: LoginRequest, db: sqlite3.Connection = Depends(get_db)) -> Dict[str, object]:
    user = get_user_by_username_or_email(db, login_data.username_or_email)
    if not user or not verify_password(login_data.password, user["password_hash"]):
        raise HTTPException(status_code=401, detail="Invalid username/email or password")
    token = create_session(db, user["id"])
    return {"token": token, "username": user["username"], "email": user["email"]}


@app.post("/google-login")
def google_login(payload: GoogleLoginRequest, db: sqlite3.Connection = Depends(get_db)) -> Dict[str, object]:
    google_data = verify_google_token(payload.id_token)
    email = google_data["email"]
    if not email:
        raise HTTPException(status_code=400, detail="Unable to determine Google email")

    user = get_user_by_email(db, email)
    if user is None:
        username_base = email.split("@", 1)[0]
        username = username_base
        count = 1
        while get_user_by_username(db, username):
            username = f"{username_base}{count}"
            count += 1

        password_hash = hash_password(secrets.token_urlsafe(16))
        cursor = db.cursor()
        cursor.execute(
            "INSERT INTO users (username, email, password_hash, created_at) VALUES (?, ?, ?, ?)",
            (username, email, password_hash, datetime.datetime.utcnow().isoformat()),
        )
        db.commit()
        user = get_user_by_email(db, email)

    token = create_session(db, user["id"])
    return {"token": token, "username": user["username"], "email": user["email"]}


@app.get("/me")
def me(current_user: sqlite3.Row = Depends(get_current_user)) -> Dict[str, object]:
    return {"id": current_user["id"], "username": current_user["username"], "email": current_user["email"]}


@app.post("/logout")
def logout(token: str = Depends(get_token_from_header), db: sqlite3.Connection = Depends(get_db)) -> Dict[str, str]:
    cursor = db.cursor()
    cursor.execute("DELETE FROM sessions WHERE token = ?", (token,))
    db.commit()
    return {"message": "Logged out successfully"}


@app.post("/add-expense")
def add_expense(expense: ExpenseCreate, current_user: sqlite3.Row = Depends(get_current_user), db: sqlite3.Connection = Depends(get_db)) -> Dict[str, object]:
    name = expense.name.strip()
    category = normalize_category(expense.category)
    date_value = validate_expense_date(expense.date)

    if not name or not category:
        raise HTTPException(status_code=400, detail="Name, category, and date are required")
    if expense.amount < 0:
        raise HTTPException(status_code=400, detail="Amount must be zero or greater")

    cursor = db.cursor()
    cursor.execute(
        "INSERT INTO expenses (name, amount, category, date, user_id) VALUES (?, ?, ?, ?, ?)",
        (name, expense.amount, category, date_value, current_user["id"]),
    )
    db.commit()
    new_id = cursor.lastrowid
    return {
        "message": "Expense added successfully",
        "expense": {
            "id": new_id,
            "name": name,
            "amount": expense.amount,
            "category": category,
            "date": date_value,
        },
    }


@app.get("/expenses")
def get_expenses(current_user: sqlite3.Row = Depends(get_current_user), db: sqlite3.Connection = Depends(get_db)) -> List[Dict[str, object]]:
    cursor = db.cursor()
    cursor.execute(
        "SELECT * FROM expenses WHERE user_id = ? OR user_id = 0 ORDER BY id DESC",
        (current_user["id"],),
    )
    rows = cursor.fetchall()
    return [row_to_dict(row) for row in rows]


@app.get("/total")
def get_total(current_user: sqlite3.Row = Depends(get_current_user), db: sqlite3.Connection = Depends(get_db)) -> Dict[str, int]:
    cursor = db.cursor()
    cursor.execute(
        "SELECT SUM(amount) AS total FROM expenses WHERE user_id = ? OR user_id = 0",
        (current_user["id"],),
    )
    row = cursor.fetchone()
    total = row["total"] if row and row["total"] is not None else 0
    return {"total": total}


@app.get("/category/{category_name}")
def get_expenses_by_category(category_name: str, current_user: sqlite3.Row = Depends(get_current_user), db: sqlite3.Connection = Depends(get_db)) -> List[Dict[str, object]]:
    cursor = db.cursor()
    cursor.execute(
        "SELECT * FROM expenses WHERE LOWER(category) = LOWER(?) AND (user_id = ? OR user_id = 0) ORDER BY id DESC",
        (category_name.strip(), current_user["id"]),
    )
    rows = cursor.fetchall()
    return [row_to_dict(row) for row in rows]


@app.delete("/delete/{expense_id}")
def delete_expense(expense_id: int, current_user: sqlite3.Row = Depends(get_current_user), db: sqlite3.Connection = Depends(get_db)) -> Dict[str, str]:
    cursor = db.cursor()
    cursor.execute(
        "SELECT user_id FROM expenses WHERE id = ?",
        (expense_id,),
    )
    row = cursor.fetchone()
    if row is None:
        raise HTTPException(status_code=404, detail="Expense not found")
    if row["user_id"] not in (0, current_user["id"]):
        raise HTTPException(status_code=403, detail="You may only delete your own expenses")

    cursor.execute("DELETE FROM expenses WHERE id = ?", (expense_id,))
    db.commit()
    return {"message": "Expense deleted successfully"}


@app.get("/insights")
def get_insights(current_user: sqlite3.Row = Depends(get_current_user), db: sqlite3.Connection = Depends(get_db)) -> Dict[str, object]:
    cursor = db.cursor()
    cursor.execute(
        "SELECT category, amount FROM expenses WHERE user_id = ? OR user_id = 0",
        (current_user["id"],),
    )
    rows = cursor.fetchall()
    category_totals = build_category_totals(rows)

    cursor.execute(
        "SELECT SUM(amount) AS total FROM expenses WHERE user_id = ? OR user_id = 0",
        (current_user["id"],),
    )
    total_row = cursor.fetchone()
    total_expense = total_row["total"] if total_row and total_row["total"] is not None else 0

    if not category_totals:
        return {
            "total_expense": 0,
            "highest_spending_category": None,
            "lowest_spending_category": None,
            "suggestions": ["No expenses yet. Add your first expense to get insights."],
            "category_totals": {},
        }

    sorted_categories = sorted(
        category_totals.items(),
        key=lambda item: (-item[1], item[0].lower()),
    )
    highest_category, highest_value = sorted_categories[0]
    lowest_category, lowest_value = min(
        category_totals.items(),
        key=lambda item: (item[1], item[0].lower()),
    )

    suggestions: List[str] = []
    category_key = highest_category.lower()
    if "food" in category_key:
        suggestions.append("Food is your highest spending category. Try reducing outside food and cooking more at home.")
    if "shopping" in category_key:
        suggestions.append("Shopping is high. Control unnecessary purchases and stick to a budget list.")
    if "transport" in category_key or "travel" in category_key:
        suggestions.append("Transportation costs are high. Consider carpooling, public transit, or planning trips carefully.")
    if "entertainment" in category_key:
        suggestions.append("Entertainment is expensive right now. Pick a few favorite activities and reduce extras.")
    if total_expense > 5000:
        suggestions.append("Total spending exceeds 5000. Aim to save at least 20% each month.")
    if not suggestions:
        suggestions.append("Review your top category spending and see where you can cut back.")

    return {
        "total_expense": total_expense,
        "highest_spending_category": {"category": highest_category, "amount": highest_value},
        "lowest_spending_category": {"category": lowest_category, "amount": lowest_value},
        "suggestions": suggestions,
        "category_totals": category_totals,
    }


@app.get("/", response_class=FileResponse)
def root() -> FileResponse:
    return FileResponse(FRONTEND_DIR / "index.html")


@app.get("/style.css", response_class=FileResponse)
def style_file() -> FileResponse:
    return FileResponse(FRONTEND_DIR / "style.css")


@app.get("/script.js", response_class=FileResponse)
def script_file() -> FileResponse:
    return FileResponse(FRONTEND_DIR / "script.js")


@app.get("/logo.png", response_class=FileResponse)
def logo_png_file() -> FileResponse:
    return FileResponse(FRONTEND_DIR / "logo.png")


@app.get("/logo.svg", response_class=FileResponse)
def logo_svg_file() -> FileResponse:
    return FileResponse(FRONTEND_DIR / "logo.svg")


# Run this API with:
# uvicorn backend.main:app --reload
