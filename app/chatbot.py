from __future__ import annotations

import json
import threading
from pathlib import Path
from typing import Optional, List, Dict

import numpy as np
from fastapi import APIRouter, Query
from pydantic import BaseModel
from sentence_transformers import SentenceTransformer

router = APIRouter(tags=["ai"])

# ---------- DTOs ----------
class ChatIn(BaseModel):
    message: str
    page: Optional[str] = None  # کانتکست صفحه (اختیاری)

class ChatOut(BaseModel):
    reply: str
    match: Optional[Dict] = None
    suggestions: Optional[List[Dict]] = None

# ---------- Utils ----------
def normalize_fa(text: str) -> str:
    text = (text or "").strip()
    text = text.replace("ي", "ی").replace("ك", "ک")
    text = " ".join(text.split())
    return text

# ---------- Load FAQ ----------
FAQ_PATH = Path(__file__).resolve().parent / "faq.json"
if not FAQ_PATH.exists():
    raise RuntimeError(f"faq.json not found at: {FAQ_PATH}")

FAQ = json.loads(FAQ_PATH.read_text(encoding="utf-8"))
QUESTIONS = [normalize_fa(item["q"]) for item in FAQ]
ANSWERS = [item["a"] for item in FAQ]

# ---------- Embedding Model ----------
# مدل چندزبانه سبک و مناسب فارسی/RTL
MODEL_NAME = "sentence-transformers/paraphrase-multilingual-MiniLM-L12-v2"  # 384-dim :contentReference[oaicite:2]{index=2}
model = SentenceTransformer(MODEL_NAME)

# encode once (normalized => dot == cosine) :contentReference[oaicite:3]{index=3}
FAQ_EMB = model.encode(QUESTIONS, normalize_embeddings=True)  # shape: (N, dim)

# ---------- Thresholds ----------
# برای embeddingها معمولاً آستانه بالاتر از TF-IDF است
SIM_THRESHOLD = 0.45  # اگر زیاد "نمی‌فهمد" -> 0.40 | اگر جواب اشتباه می‌دهد -> 0.50

# ---------- Usage-based popularity (اختیاری ولی جذاب برای ارائه) ----------
DATA_DIR = Path("data")
DATA_DIR.mkdir(exist_ok=True)
USAGE_PATH = DATA_DIR / "chatbot_usage.json"
_lock = threading.Lock()

def _load_usage() -> Dict[str, int]:
    if not USAGE_PATH.exists():
        return {}
    try:
        return json.loads(USAGE_PATH.read_text(encoding="utf-8"))
    except Exception:
        return {}

USAGE = _load_usage()

def _save_usage() -> None:
    try:
        USAGE_PATH.write_text(json.dumps(USAGE, ensure_ascii=False, indent=2), encoding="utf-8")
    except Exception:
        pass

def bump_usage(question: str) -> None:
    with _lock:
        USAGE[question] = int(USAGE.get(question, 0)) + 1
        _save_usage()

def usage_score(q: str) -> float:
    m = max(USAGE.values()) if USAGE else 1
    return float(USAGE.get(q, 0)) / float(m)

# ---------- Page context (برای پیشنهاد مرتبط با صفحه) ----------
PAGE_CONTEXT = {
    "signpage1.html": "آپلود قرارداد pdf ساخت قرارداد عنوان دسته بندی",
    "signpage2.html": "افزودن طرفین قرارداد شماره موبایل ایمیل اطلاعات طرف",
    "signpage3.html": "احراز هویت کد ملی تاریخ تولد تایید اطلاعات",
    "signpage4.html": "ثبت امضا تصویر امضا png jpg امضا کردن",
    "signpage5.html": "کارتابل قراردادها پیگیری وضعیت کد رهگیری دانلود",
    "profile.html": "پروفایل تغییر اطلاعات رمز عبور",
    "login.html": "ورود مشکل ورود رمز اشتباه",
    "signin.html": "ثبت نام ساخت حساب رمز عبور",
    "landing.html": "راهنما شروع استفاده قرارداد امضا"
}

def embed(text: str) -> np.ndarray:
    v = model.encode([normalize_fa(text)], normalize_embeddings=True)[0]
    return v

def top_k_by_vector(v: np.ndarray, k: int = 8) -> List[Dict]:
    # چون FAQ_EMB نرمال است، dot == cosine :contentReference[oaicite:4]{index=4}
    scores = FAQ_EMB @ v  # shape: (N,)
    idx = np.argsort(-scores)[:k]
    items = []
    for i in idx:
        items.append({"q": QUESTIONS[int(i)], "score": float(scores[int(i)])})
    return items

def rank_suggestions(query: Optional[str], page: Optional[str], limit: int) -> List[Dict]:
    if query:
        v = embed(query)
        base = top_k_by_vector(v, k=limit * 2)
    elif page and page in PAGE_CONTEXT:
        v = embed(PAGE_CONTEXT[page])
        base = top_k_by_vector(v, k=limit * 2)
    else:
        base = [{"q": q, "score": 0.0} for q in QUESTIONS]

    # ترکیب با محبوبیت (برای نمایش “هوشمندتر”)
    out = []
    for it in base:
        pop = usage_score(it["q"])
        if query:
            final = 0.85 * it["score"] + 0.15 * pop
        elif page:
            final = 0.70 * it["score"] + 0.30 * pop
        else:
            final = 0.10 * it["score"] + 0.90 * pop
        out.append({"q": it["q"], "score": float(final)})

    out.sort(key=lambda x: x["score"], reverse=True)
    return out[:limit]

# ---------- Endpoints ----------
@router.get("/ai/suggestions")
def suggestions(
    limit: int = Query(8, ge=3, le=20),
    page: Optional[str] = None,
    query: Optional[str] = None
):
    items = rank_suggestions(query=query, page=page, limit=limit)
    return {"items": items}

@router.post("/ai/chat", response_model=ChatOut)
def chat(payload: ChatIn) -> ChatOut:
    user_text = normalize_fa(payload.message)
    page = (payload.page or "").strip() or None

    if not user_text:
        sug = rank_suggestions(query=None, page=page, limit=8)
        return ChatOut(reply="برای شروع یکی از سوال‌های پیشنهادی را انتخاب کنید 🙂", suggestions=sug)

    qv = embed(user_text)
    scores = FAQ_EMB @ qv
    best_idx = int(np.argmax(scores))
    best_score = float(scores[best_idx])

    sug = rank_suggestions(query=user_text, page=page, limit=6)

    if best_score < SIM_THRESHOLD:
        return ChatOut(
            reply="جواب دقیقی پیدا نکردم. یکی از این موارد به سوال شما نزدیک است:",
            suggestions=sug
        )

    matched_q = QUESTIONS[best_idx]
    bump_usage(matched_q)

    return ChatOut(
        reply=ANSWERS[best_idx],
        match={"q": matched_q, "score": best_score},
        suggestions=sug
    )