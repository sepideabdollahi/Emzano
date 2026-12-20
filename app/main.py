from pathlib import Path

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from fastapi.staticfiles import StaticFiles
from fastapi.responses import FileResponse, Response

from .db import Base, engine, SessionLocal
from . import models
from .api import router as api_router
from .chatbot import router as chatbot_router
from .security import get_password_hash


def seed_data() -> None:
    """
    دیتای نمونه برای پروژه دانشجویی (اختیاری).
    اگر نمی‌خواهی، می‌توانی کل این تابع و فراخوانی‌اش را حذف کنی.
    """
    db = SessionLocal()
    try:
        phone = "09123456789"
        email = "test@example.com"

        user = db.query(models.User).filter(models.User.phone == phone).first()
        if not user:
            user = models.User(
                email=email,
                phone=phone,
                password_hash=get_password_hash("password123"),
            )
            db.add(user)
            db.commit()
            db.refresh(user)

        contract = (
            db.query(models.Contract)
            .filter(models.Contract.owner_id == user.id)
            .first()
        )
        if not contract:
            contract = models.Contract(
                owner_id=user.id,
                title="نمونه قرارداد تست",
                category="تست",
                file_path="data/contracts/sample.pdf",
                file_sha256="dummy",
                status="pending_parties",
                tracking_code="DEMO123456",
            )
            db.add(contract)
            db.commit()
            db.refresh(contract)

        parties = (
            db.query(models.ContractParty)
            .filter(models.ContractParty.contract_id == contract.id)
            .all()
        )
        if not parties:
            p1 = models.ContractParty(
                contract_id=contract.id,
                first_name="علی",
                last_name="نمونه",
                email="ali@example.com",
                phone="09111111111",
            )
            p2 = models.ContractParty(
                contract_id=contract.id,
                first_name="مریم",
                last_name="نمونه",
                email="maryam@example.com",
                phone="09222222222",
            )
            db.add_all([p1, p2])
            db.commit()
    finally:
        db.close()


def create_app() -> FastAPI:
    app = FastAPI(title="Emzano API", version="0.1.0")

    # CORS (برای اینکه اگر فرانت جدا اجرا شد هم مشکل نداشته باشی)
    app.add_middleware(
        CORSMiddleware,
        allow_origins=["*"],
        allow_methods=["*"],
        allow_headers=["*"],
        allow_credentials=True,
    )

    # Startup: ساخت جدول‌ها + seed
    @app.on_event("startup")
    def on_startup():
        Base.metadata.create_all(bind=engine)

        # مطمئن شو پوشه data وجود دارد
        Path("data").mkdir(exist_ok=True)
        Path("data/contracts").mkdir(parents=True, exist_ok=True)

        seed_data()

    # Routerها (خیلی مهم: قبل از mount کردن static)
    app.include_router(api_router)
    app.include_router(chatbot_router)

    @app.get("/health", include_in_schema=False)
    def health():
        return {"status": "ok"}

    # favicon: یا فایل را بده یا 204 برگردان (تا خطای console کم شود)
    @app.get("/favicon.ico", include_in_schema=False)
    def favicon():
        static_dir = Path(__file__).resolve().parent / "static"
        icon = static_dir / "favicon.ico"
        if icon.exists():
            return FileResponse(str(icon))
        return Response(status_code=204)

    # Static files (صفحات HTML پروژه)
    static_dir = Path(__file__).resolve().parent / "static"
    app.mount("/", StaticFiles(directory=str(static_dir), html=True), name="static")

    return app


app = create_app()