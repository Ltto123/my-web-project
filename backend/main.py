from datetime import datetime, timezone

from typing import Optional

import json

import os

from pathlib import Path

from dotenv import load_dotenv

load_dotenv()

import uuid

from fastapi import FastAPI, Depends, Query, UploadFile, File, HTTPException, Request, Response

from fastapi.middleware.cors import CORSMiddleware

from fastapi.responses import FileResponse

from fastapi.staticfiles import StaticFiles
from starlette.concurrency import run_in_threadpool

from sqlalchemy import inspect, text

from sqlalchemy.orm import Session

from backend.models import engine, Base, get_db
from backend.auth import (
    GUEST_PASSWORD, auth_body, auth_docs, duplicate_name, get_current_user, hash_password, issued_session,
    name_taken, verify_password,
)
from backend.auth_limits import limit_registration, verify_attempt
from backend import guest_routes
from backend.herb_routes import router as herb_router
from backend.postcard_routes import router as postcard_router
from backend.weather_postcards import router as weather_card_router
from backend.tree_routes import router as tree_router
from backend.weather_routes import router as weather_router
from backend.vocab_routes import router as vocab_router, recover_expired_vocab_jobs

import backend.models as models

import backend.schemas as schemas



FRONTEND_DIR = Path(__file__).resolve().parent.parent / "frontend"

UPLOADS_DIR = Path(__file__).resolve().parent.parent / "uploads"
MAX_UPLOAD_SIZE = 1000 * 1024 * 1024
HOT_LIKE_THRESHOLD = 1

UPLOADS_DIR.mkdir(parents=True, exist_ok=True)



Base.metadata.create_all(bind=engine)





def _ensure_posts_created_at_column():

    inspector = inspect(engine)

    if "posts" not in inspector.get_table_names():

        return

    column_names = [col["name"] for col in inspector.get_columns("posts")]

    if "created_at" not in column_names:

        with engine.begin() as conn:

            conn.execute(text("ALTER TABLE posts ADD COLUMN created_at DATETIME"))


def _ensure_personal_posts_media_columns():

    inspector = inspect(engine)

    if "personal_posts" not in inspector.get_table_names():

        return

    column_names = [col["name"] for col in inspector.get_columns("personal_posts")]

    if "image_urls" not in column_names:

        with engine.begin() as conn:

            conn.execute(text("ALTER TABLE personal_posts ADD COLUMN image_urls TEXT"))

    if "file_urls" not in column_names:

        with engine.begin() as conn:

            conn.execute(text("ALTER TABLE personal_posts ADD COLUMN file_urls TEXT"))





_ensure_posts_created_at_column()

_ensure_personal_posts_media_columns()


def _ensure_vocab_set_status_columns():
    # 多个 worker 同时启动时，在同一写事务内检查并迁移，避免重复添加列。
    with engine.begin() as conn:
        conn.execute(text("BEGIN IMMEDIATE"))
        inspector = inspect(conn)
        if "vocab_sets" not in inspector.get_table_names():
            return
        column_names = [col["name"] for col in inspector.get_columns("vocab_sets")]
        if "status" not in column_names:
            conn.execute(text("ALTER TABLE vocab_sets ADD COLUMN status VARCHAR(20) DEFAULT 'completed'"))
        if "error_message" not in column_names:
            conn.execute(text("ALTER TABLE vocab_sets ADD COLUMN error_message TEXT"))
        if "processing_expires_at" not in column_names:
            conn.execute(text("ALTER TABLE vocab_sets ADD COLUMN processing_expires_at DATETIME"))
        progress_columns = {
            "processing_deadline_at": "DATETIME",
            "processing_finished_at": "DATETIME",
            "parse_stage": "VARCHAR(20)",
            "parse_progress_pct": "INTEGER DEFAULT 0",
            "parse_stage_progress_pct": "INTEGER DEFAULT 0",
            "processed_words": "INTEGER DEFAULT 0",
            "total_words": "INTEGER DEFAULT 0",
            "completed_batches": "INTEGER DEFAULT 0",
            "total_batches": "INTEGER DEFAULT 0",
            "progress_message": "TEXT",
        }
        for column, definition in progress_columns.items():
            if column not in column_names:
                conn.execute(text(f"ALTER TABLE vocab_sets ADD COLUMN {column} {definition}"))


_ensure_vocab_set_status_columns()
with models.SessionLocal() as startup_db:
    recover_expired_vocab_jobs(startup_db)





def _utc_iso(dt: Optional[datetime]) -> Optional[str]:

    if dt is None:

        return None

    if dt.tzinfo is None:

        dt = dt.replace(tzinfo=timezone.utc)

    return dt.isoformat()





def _get_like_count(db: Session, post_id: int) -> int:

    return db.query(models.LikeModel).filter(models.LikeModel.post_id == post_id).count()





def _get_comment_count(db: Session, post_id: int) -> int:

    return db.query(models.CommentModel).filter(models.CommentModel.post_id == post_id).count()





def _user_liked_post(db: Session, post_id: int, user_id: Optional[int]) -> bool:

    if not user_id:

        return False

    return (

        db.query(models.LikeModel)

        .filter(

            models.LikeModel.post_id == post_id,

            models.LikeModel.user_id == user_id,

        )

        .first()

        is not None

    )





def _serialize_post(db: Session, post: models.PostModel, user_id: Optional[int] = None) -> dict:

    like_count = _get_like_count(db, post.id)

    return {

        "id": post.id,

        "title": post.title,

        "content": post.content,

        "author": post.author,

        "created_at": _utc_iso(post.created_at),

        "like_count": like_count,

        "comment_count": _get_comment_count(db, post.id),

        "liked": _user_liked_post(db, post.id, user_id),

        "is_hot": like_count >= HOT_LIKE_THRESHOLD,

    }





def _serialize_comment(comment) -> dict:

    return {

        "id": comment.id,

        "author": comment.author,

        "content": comment.content,

        "created_at": _utc_iso(comment.created_at),

    }





BLOG_OWNER_USERNAME = os.getenv("BLOG_OWNER_USERNAME", "").strip()

if not BLOG_OWNER_USERNAME:
    print("⚠ 警告：未设置 BLOG_OWNER_USERNAME 环境变量，无人拥有博主权限")


def _is_blog_owner(user: Optional[models.UserModel]) -> bool:
    """判断当前登录用户是否为博主"""
    if not BLOG_OWNER_USERNAME or not user:
        return False
    return user.username == BLOG_OWNER_USERNAME


app = FastAPI(title="Blog System API")

# 注册中药识别路由（必须在静态文件挂载之前）
app.include_router(herb_router)
app.include_router(vocab_router)
app.include_router(postcard_router)
app.include_router(weather_card_router)
app.include_router(tree_router)
app.include_router(weather_router)
app.include_router(guest_routes.router)



app.add_middleware(

    CORSMiddleware,

    allow_origins=["*"],

    allow_credentials=False,

    allow_methods=["*"],

    allow_headers=["*"],

)





@app.post("/api/v1/auth/register", response_model=schemas.HttpResponseSchema,
          openapi_extra=auth_docs(schemas.UserRegisterSchema))
def register_user(
    request: Request,
    payload: schemas.UserRegisterSchema = Depends(auth_body(schemas.UserRegisterSchema)),
    db: Session = Depends(get_db),
):
    limit_registration(request)
    if name_taken(db, payload.username, BLOG_OWNER_USERNAME):
        return duplicate_name()
    db.rollback()
    password_hash = hash_password(payload.password)
    models.begin_serialized_write(db)
    if name_taken(db, payload.username, BLOG_OWNER_USERNAME):
        return duplicate_name()
    user = models.UserModel(username=payload.username, email=f"{payload.username}@local", password_hash=password_hash)
    db.add(user)
    db.flush()
    uid = user.id
    db.add(models.UserSessionVersionModel(user_id=uid, version=uuid.uuid4().hex))
    db.commit()
    return schemas.HttpResponseSchema(code=0, msg="注册成功", data={"user_id": uid})


@app.post("/api/v1/auth/login", response_model=schemas.HttpResponseSchema,
          openapi_extra=auth_docs(schemas.UserLoginSchema))
def login_user(
    request: Request, response: Response,
    payload: schemas.UserLoginSchema = Depends(auth_body(schemas.UserLoginSchema)),
    db: Session = Depends(get_db),
):
    users, versions, profiles = models.UserModel, models.UserSessionVersionModel, models.GuestProfileModel
    # 同一快照内读取登录凭据和会话版本，旧密码永远不能签发新版本的令牌。
    user = (db.query(users.id, users.username, users.password_hash, versions.version, profiles.is_guest, profiles.charm)
            .select_from(users).outerjoin(versions, versions.user_id == users.id)
            .outerjoin(profiles, profiles.user_id == users.id).filter(users.username == payload.username).first())
    db.rollback()
    valid = verify_attempt(request, payload.username,
                           lambda: user is not None and not user.is_guest
                           and verify_password(payload.password, user.password_hash))
    if not user:
        return schemas.HttpResponseSchema(code=10003, msg="用户不存在")
    if not valid:
        return schemas.HttpResponseSchema(code=10004, msg="用户名或密码不正确。")
    guest_routes.forget_on_login(request, response, db)
    return issued_session(response, user.id, user.username, user.version, "登录成功", user.charm)


@app.post("/api/v1/auth/change-password", response_model=schemas.HttpResponseSchema,
          openapi_extra=auth_docs(schemas.ChangePasswordSchema))
def change_password(
    request: Request, response: Response,
    payload: schemas.ChangePasswordSchema = Depends(auth_body(schemas.ChangePasswordSchema)),
    user: Optional[models.UserModel] = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    if user is None:
        raise HTTPException(401, "请先登录。")
    uid, name, old_hash = user.id, user.username, user.password_hash
    if old_hash == GUEST_PASSWORD:
        raise HTTPException(403, "访客请先设置登录密码。")
    db.rollback()
    if not verify_attempt(request, name, lambda: verify_password(payload.current_password, old_hash)):
        raise HTTPException(403, "原密码不正确。")
    if payload.current_password == payload.new_password:
        raise HTTPException(422, "新密码不能与原密码相同。")
    password_hash = hash_password(payload.new_password)
    models.begin_serialized_write(db)
    latest = db.get(models.UserModel, uid, populate_existing=True)
    if latest is None or latest.password_hash != old_hash:
        raise HTTPException(409, "密码已在其他页面修改，请重新登录。")
    latest.password_hash = password_hash
    version = uuid.uuid4().hex
    db.merge(models.UserSessionVersionModel(user_id=uid, version=version))
    profile = db.get(models.GuestProfileModel, uid)
    charm = profile.charm if profile else ""
    db.commit()
    return issued_session(response, uid, name, version, "密码已修改", charm)


@app.get("/api/v1/posts", response_model=schemas.HttpResponseSchema)

def get_all_posts(

    current_user: Optional[models.UserModel] = Depends(get_current_user),

    search: Optional[str] = Query(None, description="搜索文章标题或内容"),
    page: int = Query(1, ge=1, description="页码"),
    page_size: int = Query(15, ge=1, le=50, description="每页数量"),

    db: Session = Depends(get_db),

):
    user_id = current_user.id if current_user else None
    query = db.query(models.PostModel).order_by(models.PostModel.id.desc())

    # 搜索功能：对标题和内容做模糊匹配
    if search and (keyword := search.strip()):
        # 转义 LIKE 通配符，防止用户输入的 % 和 _ 被误解析
        safe_keyword = keyword.replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_")
        query = query.filter(
            models.PostModel.title.contains(safe_keyword, escape="\\") |
            models.PostModel.content.contains(safe_keyword, escape="\\")
        )

    total = query.count()
    total_pages = max(1, -(-total // page_size))  # ceil division
    offset = (page - 1) * page_size
    raw_posts = query.offset(offset).limit(page_size).all()

    serialized_posts = [_serialize_post(db, post, user_id) for post in raw_posts]

    return schemas.HttpResponseSchema(code=0, msg="success", data={
        "posts": serialized_posts,
        "total": total,
        "page": page,
        "page_size": page_size,
        "total_pages": total_pages,
    })





@app.get("/api/v1/posts/{post_id}", response_model=schemas.HttpResponseSchema)

def get_post_detail(

    post_id: int,

    current_user: Optional[models.UserModel] = Depends(get_current_user),

    db: Session = Depends(get_db),

):
    user_id = current_user.id if current_user else None

    post = db.query(models.PostModel).filter(models.PostModel.id == post_id).first()

    if not post:

        return schemas.HttpResponseSchema(code=404, msg="文章不存在", data=None)

    return schemas.HttpResponseSchema(code=0, msg="success", data=_serialize_post(db, post, user_id))





@app.post("/api/v1/posts", response_model=schemas.HttpResponseSchema)

def create_new_post(
    payload: schemas.PostCreateSchema,
    current_user: Optional[models.UserModel] = Depends(get_current_user),
    db: Session = Depends(get_db),
):

    if not current_user:
        return schemas.HttpResponseSchema(code=403, msg="请先登录", data=None)

    new_post = models.PostModel(

        title=payload.title,

        content=payload.content,

        author=current_user.username,

        created_at=datetime.now(timezone.utc),

    )

    db.add(new_post)

    db.commit()

    db.refresh(new_post)

    return schemas.HttpResponseSchema(code=0, msg="Post created successfully", data=None)





@app.delete("/api/v1/posts/{post_id}", response_model=schemas.HttpResponseSchema)

def delete_post(
    post_id: int,
    current_user: Optional[models.UserModel] = Depends(get_current_user),
    db: Session = Depends(get_db),
):

    post_target = db.query(models.PostModel).filter(models.PostModel.id == post_id).first()

    if not post_target:

        return schemas.HttpResponseSchema(code=404, msg="Post not found", data=None)

    # 权限检查：必须登录
    if not current_user:
        return schemas.HttpResponseSchema(code=403, msg="请先登录", data=None)
    user = current_user

    # 允许删除的条件：博主（可删所有人）或 作者本人
    if not _is_blog_owner(user) and user.username != post_target.author:
        return schemas.HttpResponseSchema(code=403, msg="无权删除他人文章", data=None)

    db.query(models.LikeModel).filter(models.LikeModel.post_id == post_id).delete()

    db.query(models.CommentModel).filter(models.CommentModel.post_id == post_id).delete()

    db.delete(post_target)

    db.commit()

    return schemas.HttpResponseSchema(code=0, msg="Post deleted successfully", data=None)





@app.post("/api/v1/posts/{post_id}/like", response_model=schemas.HttpResponseSchema)

def toggle_post_like(

    post_id: int,

    current_user: Optional[models.UserModel] = Depends(get_current_user),

    db: Session = Depends(get_db),

):

    if not current_user:
        return schemas.HttpResponseSchema(code=403, msg="请先登录", data=None)

    models.begin_serialized_write(db)
    post = db.query(models.PostModel).filter(models.PostModel.id == post_id).first()

    if not post:

        return schemas.HttpResponseSchema(code=404, msg="文章不存在", data=None)

    existing_like = (

        db.query(models.LikeModel)

        .filter(

            models.LikeModel.post_id == post_id,

            models.LikeModel.user_id == current_user.id,

        )

        .first()

    )



    if existing_like:

        db.delete(existing_like)

        liked = False

    else:

        db.add(

            models.LikeModel(

                post_id=post_id,

                user_id=current_user.id,

                created_at=datetime.now(timezone.utc),

            )

        )

        liked = True



    db.flush()
    like_count = _get_like_count(db, post_id)
    db.commit()

    return schemas.HttpResponseSchema(

        code=0,

        msg="success",

        data={"like_count": like_count, "liked": liked, "is_hot": like_count >= HOT_LIKE_THRESHOLD},

    )





@app.get("/api/v1/posts/{post_id}/comments", response_model=schemas.HttpResponseSchema)

def get_post_comments(post_id: int, db: Session = Depends(get_db)):

    post = db.query(models.PostModel).filter(models.PostModel.id == post_id).first()

    if not post:

        return schemas.HttpResponseSchema(code=404, msg="文章不存在", data=None)



    comments = (

        db.query(models.CommentModel)

        .filter(models.CommentModel.post_id == post_id)

        .order_by(models.CommentModel.id.asc())

        .all()

    )

    return schemas.HttpResponseSchema(

        code=0,

        msg="success",

        data=[_serialize_comment(comment) for comment in comments],

    )





@app.post("/api/v1/posts/{post_id}/comments", response_model=schemas.HttpResponseSchema)

def create_post_comment(

    post_id: int,

    payload: schemas.CommentCreateSchema,

    current_user: Optional[models.UserModel] = Depends(get_current_user),

    db: Session = Depends(get_db),

):

    if not current_user:
        return schemas.HttpResponseSchema(code=403, msg="请先登录", data=None)

    post = db.query(models.PostModel).filter(models.PostModel.id == post_id).first()

    if not post:

        return schemas.HttpResponseSchema(code=404, msg="文章不存在", data=None)

    new_comment = models.CommentModel(

        post_id=post_id,

        user_id=current_user.id,

        author=current_user.username,

        content=payload.content.strip(),

        created_at=datetime.now(timezone.utc),

    )

    db.add(new_comment)

    db.commit()

    db.refresh(new_comment)

    return schemas.HttpResponseSchema(

        code=0,

        msg="评论成功",

        data=_serialize_comment(new_comment),

    )





def _parse_json_urls(raw: Optional[str]) -> list:
    """将 JSON 字符串安全解析为列表"""
    if not raw or not raw.strip():
        return []
    try:
        parsed = json.loads(raw)
        return parsed if isinstance(parsed, list) else []
    except (json.JSONDecodeError, TypeError):
        return []


def _serialize_personal_post(post: models.PersonalPostModel, db: Session, user_id: Optional[int] = None) -> dict:
    like_count = db.query(models.PersonalLikeModel).filter(
        models.PersonalLikeModel.personal_post_id == post.id).count()
    comment_count = db.query(models.PersonalCommentModel).filter(
        models.PersonalCommentModel.personal_post_id == post.id).count()
    liked = False
    if user_id:
        liked = db.query(models.PersonalLikeModel).filter(
            models.PersonalLikeModel.personal_post_id == post.id,
            models.PersonalLikeModel.user_id == user_id,
        ).first() is not None
    return {
        "id": post.id,
        "content": post.content,
        "image_urls": _parse_json_urls(post.image_urls),
        "file_urls": _parse_json_urls(post.file_urls),
        "author": post.author,
        "created_at": _utc_iso(post.created_at),
        "like_count": like_count,
        "comment_count": comment_count,
        "liked": liked,
    }


@app.get("/api/v1/personal", response_model=schemas.HttpResponseSchema)
def get_personal_posts(
    current_user: Optional[models.UserModel] = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    user_id = current_user.id if current_user else None
    posts = (
        db.query(models.PersonalPostModel)
        .order_by(models.PersonalPostModel.id.desc())
        .all()
    )
    return schemas.HttpResponseSchema(
        code=0,
        msg="success",
        data=[_serialize_personal_post(p, db, user_id) for p in posts],
    )


@app.post("/api/v1/personal", response_model=schemas.HttpResponseSchema)
def create_personal_post(
    payload: schemas.PersonalPostCreateSchema,
    current_user: Optional[models.UserModel] = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    if not current_user:
        return schemas.HttpResponseSchema(code=403, msg="请先登录", data=None)
    user = current_user

    if not _is_blog_owner(user):
        return schemas.HttpResponseSchema(code=403, msg="仅博主可发布个人内容", data=None)

    content = payload.content.strip()
    if not content:
        return schemas.HttpResponseSchema(code=400, msg="内容不能为空", data=None)

    image_urls_json = json.dumps(payload.image_urls) if payload.image_urls else None
    file_urls_json = json.dumps(payload.file_urls) if payload.file_urls else None

    new_post = models.PersonalPostModel(
        content=content,
        image_urls=image_urls_json,
        file_urls=file_urls_json,
        author=user.username,
        created_at=datetime.now(timezone.utc),
    )
    db.add(new_post)
    db.commit()
    db.refresh(new_post)
    return schemas.HttpResponseSchema(
        code=0,
        msg="发布成功",
        data=_serialize_personal_post(new_post, db, user.id),
    )


@app.delete("/api/v1/personal/{post_id}", response_model=schemas.HttpResponseSchema)
def delete_personal_post(
    post_id: int,
    current_user: Optional[models.UserModel] = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    if not current_user:
        return schemas.HttpResponseSchema(code=403, msg="请先登录", data=None)
    user = current_user

    if not _is_blog_owner(user):
        return schemas.HttpResponseSchema(code=403, msg="仅博主可删除个人内容", data=None)

    post = db.query(models.PersonalPostModel).filter(models.PersonalPostModel.id == post_id).first()
    if not post:
        return schemas.HttpResponseSchema(code=404, msg="内容不存在", data=None)

    db.delete(post)
    db.commit()
    return schemas.HttpResponseSchema(code=0, msg="删除成功", data=None)


@app.post("/api/v1/personal/{post_id}/like", response_model=schemas.HttpResponseSchema)
def toggle_personal_like(
    post_id: int,
    current_user: Optional[models.UserModel] = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    if not current_user:
        return schemas.HttpResponseSchema(code=403, msg="请先登录", data=None)
    models.begin_serialized_write(db)
    post = db.query(models.PersonalPostModel).filter(models.PersonalPostModel.id == post_id).first()
    if not post:
        return schemas.HttpResponseSchema(code=404, msg="内容不存在", data=None)
    existing = db.query(models.PersonalLikeModel).filter(
        models.PersonalLikeModel.personal_post_id == post_id,
        models.PersonalLikeModel.user_id == current_user.id,
    ).first()
    if existing:
        db.delete(existing)
        liked = False
    else:
        db.add(models.PersonalLikeModel(
            personal_post_id=post_id,
            user_id=current_user.id,
            created_at=datetime.now(timezone.utc),
        ))
        liked = True
    db.flush()
    like_count = db.query(models.PersonalLikeModel).filter(
        models.PersonalLikeModel.personal_post_id == post_id).count()
    db.commit()
    return schemas.HttpResponseSchema(code=0, msg="success", data={"like_count": like_count, "liked": liked})


@app.get("/api/v1/personal/{post_id}/comments", response_model=schemas.HttpResponseSchema)
def get_personal_comments(post_id: int, db: Session = Depends(get_db)):
    post = db.query(models.PersonalPostModel).filter(models.PersonalPostModel.id == post_id).first()
    if not post:
        return schemas.HttpResponseSchema(code=404, msg="内容不存在", data=None)
    comments = db.query(models.PersonalCommentModel).filter(
        models.PersonalCommentModel.personal_post_id == post_id
    ).order_by(models.PersonalCommentModel.id.asc()).all()
    return schemas.HttpResponseSchema(code=0, msg="success", data=[_serialize_comment(c) for c in comments])


@app.post("/api/v1/personal/{post_id}/comments", response_model=schemas.HttpResponseSchema)
def create_personal_comment(
    post_id: int,
    payload: schemas.PersonalCommentCreateSchema,
    current_user: Optional[models.UserModel] = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    post = db.query(models.PersonalPostModel).filter(models.PersonalPostModel.id == post_id).first()
    if not post:
        return schemas.HttpResponseSchema(code=404, msg="内容不存在", data=None)
    if not current_user:
        return schemas.HttpResponseSchema(code=403, msg="请先登录", data=None)
    user = current_user
    comment = models.PersonalCommentModel(
        personal_post_id=post_id,
        user_id=current_user.id,
        author=user.username,
        content=payload.content.strip(),
        created_at=datetime.now(timezone.utc),
    )
    db.add(comment)
    db.commit()
    db.refresh(comment)
    return schemas.HttpResponseSchema(code=0, msg="评论成功", data=_serialize_comment(comment))


def _save_upload_stream(source, destination: Path, max_size: int):
    """在工作线程按块写入，超限/异常时清理未完成文件。"""
    total = 0
    created = False
    try:
        with destination.open("xb") as output:
            created = True
            while chunk := source.read(min(1024 * 1024, max_size - total + 1)):
                total += len(chunk)
                if total > max_size:
                    raise ValueError("文件大小超过限制（1000MB）")
                output.write(chunk)
    except Exception:
        if created:
            destination.unlink(missing_ok=True)
        raise


@app.post("/api/v1/upload", response_model=schemas.HttpResponseSchema)
async def upload_file(
    file: UploadFile = File(...),
    current_user: Optional[models.UserModel] = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    # 鉴权
    if not current_user:
        return schemas.HttpResponseSchema(code=403, msg="请先登录", data=None)
    user = current_user
    if not _is_blog_owner(user):
        return schemas.HttpResponseSchema(code=403, msg="仅博主可上传文件", data=None)

    # 校验文件名
    if not file.filename or not file.filename.strip():
        return schemas.HttpResponseSchema(code=400, msg="请选择有效的文件", data=None)

    # 生成存储路径：uploads/YYYYMM/uuid.ext
    try:
        month_dir = datetime.now(timezone.utc).strftime("%Y%m")
        dest_dir = UPLOADS_DIR / month_dir
        dest_dir.mkdir(parents=True, exist_ok=True)

        ext = Path(file.filename).suffix if file.filename else ""
        safe_name = f"{uuid.uuid4().hex}{ext}"
        dest_path = dest_dir / safe_name

        await run_in_threadpool(_save_upload_stream, file.file, dest_path, MAX_UPLOAD_SIZE)
    except ValueError as e:
        return schemas.HttpResponseSchema(code=400, msg=str(e), data=None)
    except OSError as e:
        return schemas.HttpResponseSchema(code=500, msg=f"文件写入失败（磁盘满或权限不足）: {e}", data=None)
    except Exception as e:
        return schemas.HttpResponseSchema(code=500, msg=f"保存文件失败: {e}", data=None)

    url = f"/uploads/{month_dir}/{safe_name}"
    return schemas.HttpResponseSchema(code=0, msg="上传成功", data={"url": url, "filename": file.filename})


VALID_RESOURCE_CATEGORIES = {"PPT", "课件", "学习笔记", "电子书", "其他"}


def _serialize_resource(resource: models.ResourceModel, db: Session, user_id: Optional[int] = None) -> dict:
    star_count = db.query(models.ResourceStarModel).filter(
        models.ResourceStarModel.resource_id == resource.id).count()
    starred = False
    if user_id:
        starred = db.query(models.ResourceStarModel).filter(
            models.ResourceStarModel.resource_id == resource.id,
            models.ResourceStarModel.user_id == user_id,
        ).first() is not None
    return {
        "id": resource.id,
        "title": resource.title,
        "description": resource.description or "",
        "file_url": resource.file_url,
        "file_name": resource.file_name,
        "category": resource.category,
        "author": resource.author,
        "created_at": _utc_iso(resource.created_at),
        "star_count": star_count,
        "starred": starred,
    }


@app.get("/api/v1/resources", response_model=schemas.HttpResponseSchema)
def get_resources(
    category: Optional[str] = Query(None),
    current_user: Optional[models.UserModel] = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    user_id = current_user.id if current_user else None
    query = db.query(models.ResourceModel).order_by(models.ResourceModel.id.desc())
    if category and category.strip():
        query = query.filter(models.ResourceModel.category == category.strip())
    resources = query.all()
    return schemas.HttpResponseSchema(
        code=0,
        msg="success",
        data=[_serialize_resource(r, db, user_id) for r in resources],
    )


@app.post("/api/v1/resources", response_model=schemas.HttpResponseSchema)
def create_resource(
    payload: schemas.ResourceCreateSchema,
    current_user: Optional[models.UserModel] = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    if not current_user:
        return schemas.HttpResponseSchema(code=403, msg="请先登录", data=None)
    user = current_user
    if not _is_blog_owner(user):
        return schemas.HttpResponseSchema(code=403, msg="仅博主可上传资源", data=None)

    category = payload.category.strip()
    if category not in VALID_RESOURCE_CATEGORIES:
        return schemas.HttpResponseSchema(code=400, msg=f"无效分类，可选：{', '.join(sorted(VALID_RESOURCE_CATEGORIES))}", data=None)

    resource = models.ResourceModel(
        title=payload.title.strip(),
        description=payload.description.strip() if payload.description else None,
        file_url=payload.file_url.strip(),
        file_name=payload.file_name.strip(),
        category=category,
        author=user.username,
        created_at=datetime.now(timezone.utc),
    )
    db.add(resource)
    db.commit()
    db.refresh(resource)
    return schemas.HttpResponseSchema(code=0, msg="上传成功", data=_serialize_resource(resource, db, user.id))


@app.delete("/api/v1/resources/{resource_id}", response_model=schemas.HttpResponseSchema)
def delete_resource(
    resource_id: int,
    current_user: Optional[models.UserModel] = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    if not current_user:
        return schemas.HttpResponseSchema(code=403, msg="请先登录", data=None)
    user = current_user
    if not _is_blog_owner(user):
        return schemas.HttpResponseSchema(code=403, msg="仅博主可删除资源", data=None)
    resource = db.query(models.ResourceModel).filter(models.ResourceModel.id == resource_id).first()
    if not resource:
        return schemas.HttpResponseSchema(code=404, msg="资源不存在", data=None)
    db.delete(resource)
    db.commit()
    return schemas.HttpResponseSchema(code=0, msg="删除成功", data=None)


@app.post("/api/v1/resources/{resource_id}/star", response_model=schemas.HttpResponseSchema)
def toggle_resource_star(
    resource_id: int,
    current_user: Optional[models.UserModel] = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    if not current_user:
        return schemas.HttpResponseSchema(code=403, msg="请先登录", data=None)
    models.begin_serialized_write(db)
    resource = db.query(models.ResourceModel).filter(models.ResourceModel.id == resource_id).first()
    if not resource:
        return schemas.HttpResponseSchema(code=404, msg="资源不存在", data=None)
    existing = db.query(models.ResourceStarModel).filter(
        models.ResourceStarModel.resource_id == resource_id,
        models.ResourceStarModel.user_id == current_user.id,
    ).first()
    if existing:
        db.delete(existing)
        starred = False
    else:
        db.add(models.ResourceStarModel(
            resource_id=resource_id,
            user_id=current_user.id,
            created_at=datetime.now(timezone.utc),
        ))
        starred = True
    db.flush()
    star_count = db.query(models.ResourceStarModel).filter(
        models.ResourceStarModel.resource_id == resource_id).count()
    db.commit()
    return schemas.HttpResponseSchema(code=0, msg="success", data={"star_count": star_count, "starred": starred})


@app.get("/api/v1/site-config")
def site_config():
    return schemas.HttpResponseSchema(
        code=0,
        msg="success",
        data={"owner_username": BLOG_OWNER_USERNAME or None},
    )


@app.get("/api/v1/health")

def health_check():

    return {"code": 0, "msg": "success", "data": "healthy"}





@app.get("/")

def serve_blog():

    return FileResponse(FRONTEND_DIR / "BLOG.html")


@app.get("/personal")
def serve_personal():
    return FileResponse(FRONTEND_DIR / "personal.html")


@app.get("/library")
def serve_library():
    return FileResponse(FRONTEND_DIR / "library.html")


@app.get("/herb")
def serve_herb():
    return FileResponse(FRONTEND_DIR / "HERB.html")


@app.get("/vocab")
def serve_vocab():
    return FileResponse(FRONTEND_DIR / "VOCAB.html")


@app.get("/lab")
def serve_lab():
    return FileResponse(FRONTEND_DIR / "LAB.html")


class UploadStaticFiles(StaticFiles):
    """上传文件始终作为不可信文档展示，直接打开也不能执行同源脚本。"""

    async def get_response(self, path, scope):
        response = await super().get_response(path, scope)
        # 在 StaticFiles 生成响应后添加，覆盖普通、缓存 304 和 PDF Range 响应。
        response.headers["Content-Security-Policy"] = "sandbox"
        response.headers["X-Content-Type-Options"] = "nosniff"
        return response


app.mount("/uploads", UploadStaticFiles(directory=UPLOADS_DIR), name="uploads")

app.mount("/", StaticFiles(directory=FRONTEND_DIR), name="frontend")
