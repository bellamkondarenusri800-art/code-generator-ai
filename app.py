"""CodeGen AI - Flask backend. API keys stay in .env on the server."""
import os, re, sys
from datetime import datetime, timedelta, timezone
from functools import wraps

import jwt, requests
from bson import ObjectId
from dotenv import load_dotenv
from flask import Flask, jsonify, request, send_from_directory
from pymongo import MongoClient, DESCENDING
from werkzeug.security import check_password_hash, generate_password_hash

load_dotenv()
JWT_SECRET = os.getenv("JWT_SECRET")
MONGODB_URI = os.getenv("MONGODB_URI")
ANTHROPIC_API_KEY = os.getenv("ANTHROPIC_API_KEY")
MODEL = os.getenv("MODEL", "claude-sonnet-5-5")
PORT = int(os.getenv("PORT", 3000))
if not JWT_SECRET or not MONGODB_URI:
    sys.exit("Missing JWT_SECRET or MONGODB_URI in .env")

app = Flask(__name__, static_folder="public", static_url_path="")
db = MongoClient(MONGODB_URI, serverSelectionTimeoutMS=5000).get_default_database(default="codegen-ai")
users, snips = db.users, db.snippets
users.create_index("email", unique=True)
snips.create_index("user")


class ApiError(Exception):
    def __init__(self, message, status=400):
        self.message, self.status = message, status


@app.errorhandler(ApiError)
def on_api_error(e):
    return jsonify(error=e.message), e.status


@app.errorhandler(Exception)
def on_error(e):
    code = getattr(e, "code", 500)
    if code == 500:
        app.logger.exception(e)
    return jsonify(error="Server error. Please try again." if code == 500 else str(e)), code


def now():
    return datetime.now(timezone.utc).replace(tzinfo=None)


def make_session(u):
    token = jwt.encode({"id": str(u["_id"]), "exp": datetime.now(timezone.utc) + timedelta(days=7)}, JWT_SECRET, "HS256")
    return {"token": token, "user": {"name": u["name"], "email": u["email"], "joined": u["createdAt"].isoformat() + "Z"}}


def login_required(f):
    @wraps(f)
    def inner(*a, **k):
        try:
            request.uid = ObjectId(jwt.decode(request.headers.get("Authorization", "").replace("Bearer ", ""), JWT_SECRET, ["HS256"])["id"])
        except Exception:
            raise ApiError("Please log in to continue.", 401)
        return f(*a, **k)
    return inner


def dump(d):
    return {"_id": str(d["_id"]), "prompt": d["prompt"], "language": d["language"], "mode": d["mode"],
            "output": d["output"], "favorite": d.get("favorite", False), "createdAt": d["createdAt"].isoformat() + "Z"}


@app.get("/")
def index():
    return send_from_directory(app.static_folder, "index.html")


# ---------- auth ----------
@app.post("/api/auth/signup")
def signup():
    b = request.get_json(silent=True) or {}
    name, email, pw = (b.get("name") or "").strip(), (b.get("email") or "").strip().lower(), b.get("password") or ""
    if not name or not re.match(r"^\S+@\S+\.\S+$", email):
        raise ApiError("Enter a valid name and email.")
    if len(pw) < 6:
        raise ApiError("Password must be at least 6 characters.")
    if users.find_one({"email": email}):
        raise ApiError("An account with this email already exists.", 409)
    u = {"name": name, "email": email, "password": generate_password_hash(pw), "createdAt": now()}
    u["_id"] = users.insert_one(u).inserted_id
    return jsonify(make_session(u))


@app.post("/api/auth/login")
def login():
    b = request.get_json(silent=True) or {}
    u = users.find_one({"email": (b.get("email") or "").strip().lower()})
    if not u or not check_password_hash(u["password"], b.get("password") or ""):
        raise ApiError("Incorrect email or password.", 401)
    return jsonify(make_session(u))


# ---------- AI ----------
LANGS = ["Python", "Java", "C", "C++", "JavaScript", "HTML", "CSS", "PHP", "SQL"]
RULE = "Return ONLY the resulting code. No markdown fences and no prose outside code comments."
TASKS = {
    "generate": lambda l, t: f"You are an expert {l} engineer. Write complete, clean, efficient, runnable {l} code for the user's requirement, with helpful comments. {RULE}",
    "explain": lambda l, t: f"You are a patient teacher. Explain this {l} code line by line in plain text (numbered, referencing each line), then give a short summary.",
    "fix": lambda l, t: f"You are a {l} debugging expert. Find all bugs in the code and return the fully corrected code. Mark each change with a comment starting with \"FIX:\" describing the problem. {RULE}",
    "optimize": lambda l, t: f"You are a {l} performance expert. Improve this code's efficiency and readability without changing behavior. Add comments starting with \"OPT:\" on key changes. {RULE}",
    "convert": lambda l, t: f"Convert this {l} code to idiomatic {t}, preserving behavior. {RULE}",
    "document": lambda l, t: f"Add thorough comments and docstrings/documentation to this {l} code without changing logic. {RULE}",
}


def ask_ai(system, text):
    if not ANTHROPIC_API_KEY:
        raise ApiError("Server is missing ANTHROPIC_API_KEY.", 500)
    try:
        r = requests.post(
            "https://api.anthropic.com/v1/messages",
            headers={"x-api-key": ANTHROPIC_API_KEY, "anthropic-version": "2023-06-01", "content-type": "application/json"},
            json={"model": MODEL, "max_tokens": 4096, "system": system, "messages": [{"role": "user", "content": text}]},
            timeout=90,
        )
    except requests.RequestException:
        raise ApiError("Could not reach the AI service. Check your internet connection.", 502)
    data = r.json() if r.content else {}
    if not r.ok:
        raise ApiError("AI service error: " + str(data.get("error", {}).get("message", r.status_code)), 502)
    return "".join(c.get("text", "") for c in data.get("content", []))


@app.post("/api/generate")
@login_required
def generate():
    b = request.get_json(silent=True) or {}
    prompt, lang, target, mode = (b.get("prompt") or "").strip(), b.get("language"), b.get("target"), b.get("mode", "generate")
    if not prompt:
        raise ApiError("Please enter your requirements or code first.")
    if len(prompt) > 8000:
        raise ApiError("Input is too long (max 8000 characters).")
    if mode not in TASKS:
        raise ApiError("Unknown mode.")
    if lang not in LANGS or (mode == "convert" and target not in LANGS):
        raise ApiError("Choose a valid language.")
    if mode == "convert" and target == lang:
        raise ApiError("Pick a different target language.")
    out = ask_ai(TASKS[mode](lang, target), prompt).strip()
    if mode != "explain":
        out = re.sub(r"^```[\w+#-]*\n", "", out)
        out = re.sub(r"\n```\s*$", "", out)
    out_lang = target if mode == "convert" else lang
    res = snips.insert_one({"user": request.uid, "prompt": prompt, "language": out_lang, "mode": mode,
                            "output": out, "favorite": False, "createdAt": now()})
    return jsonify(id=str(res.inserted_id), output=out, language=out_lang)


# ---------- history & stats ----------
@app.get("/api/history")
@login_required
def history():
    f = {"user": request.uid}
    if request.args.get("fav"):
        f["favorite"] = True
    q = request.args.get("q")
    if q:
        rx = {"$regex": re.escape(q), "$options": "i"}
        f["$or"] = [{"prompt": rx}, {"language": rx}, {"mode": rx}]
    return jsonify([dump(d) for d in snips.find(f).sort("createdAt", DESCENDING).limit(100)])


def own_id(sid):
    try:
        return ObjectId(sid)
    except Exception:
        raise ApiError("Snippet not found.", 404)


@app.post("/api/history/<sid>/favorite")
@login_required
def favorite(sid):
    d = snips.find_one({"_id": own_id(sid), "user": request.uid})
    if not d:
        raise ApiError("Snippet not found.", 404)
    new = not d.get("favorite", False)
    snips.update_one({"_id": d["_id"]}, {"$set": {"favorite": new}})
    return jsonify(favorite=new)


@app.delete("/api/history/<sid>")
@login_required
def delete(sid):
    snips.delete_one({"_id": own_id(sid), "user": request.uid})
    return jsonify(ok=True)


@app.get("/api/stats")
@login_required
def stats():
    me = {"user": request.uid}
    midnight = now().replace(hour=0, minute=0, second=0, microsecond=0)
    return jsonify(total=snips.count_documents(me), favorites=snips.count_documents({**me, "favorite": True}),
                   today=snips.count_documents({**me, "createdAt": {"$gte": midnight}}))


if __name__ == "__main__":
    print(f"CodeGen AI running at http://localhost:{PORT}")
    app.run(host="0.0.0.0", port=PORT, debug=False)
