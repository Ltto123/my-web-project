from datetime import datetime, timezone
import os

from sqlalchemy import (
    Boolean, Column, DateTime, ForeignKey, Integer, JSON, LargeBinary, String,
    Text, UniqueConstraint, create_engine, event, text,
)
from sqlalchemy.orm import deferred, sessionmaker, declarative_base, Session

# ── 数据库连接 ──
SQLALCHEMY_DATABASE_URL = os.getenv("DATABASE_URL", "").strip() or "sqlite:///./blog.db"

engine = create_engine(
    SQLALCHEMY_DATABASE_URL, connect_args={"check_same_thread": False}, hide_parameters=True
)

# Enable WAL mode for concurrent read/write (background threads + HTTP requests)
@event.listens_for(engine, "connect")
def _set_sqlite_pragma(dbapi_connection, connection_record):
    cursor = dbapi_connection.cursor()
    cursor.execute("PRAGMA journal_mode=WAL")
    cursor.execute("PRAGMA foreign_keys=ON")
    cursor.close()

SessionLocal = sessionmaker(autocommit=False, autoflush=False, bind=engine)

Base = declarative_base()


def get_db():
    """FastAPI 依赖注入：每个请求获取一个数据库会话"""
    db: Session = SessionLocal()
    try:
        yield db
    finally:
        db.close()


def begin_serialized_write(db: Session):
    """SQLite 写入先取得锁，使权限核对、查重和修改成为一个短事务。"""
    db.execute(text("BEGIN IMMEDIATE"))


# ── ORM 模型 ──


class UserModel(Base):
    __tablename__ = "users"

    id = Column(Integer, primary_key=True, index=True)
    username = Column(String(50), unique=True, nullable=False, index=True)
    email = Column(String(100), unique=True, nullable=False, index=True)
    password_hash = Column(String(255), nullable=False)


class UserSessionVersionModel(Base):
    """每个新注册或改过密码的账号一行。旧账号无记录时仍接受原有会话。"""
    __tablename__ = "user_session_versions"

    user_id = Column(Integer, ForeignKey("users.id", ondelete="CASCADE"), primary_key=True)
    version = Column(String(32), nullable=False)


class GuestProfileModel(Base):
    """升级后保留同一用户 ID 和彩蛋。"""
    __tablename__ = "guest_profiles"
    user_id = Column(Integer, ForeignKey("users.id", ondelete="CASCADE"), primary_key=True)
    charm = Column(String(32), nullable=False)
    is_guest = Column(Boolean, default=True, nullable=False)


class GuestDeviceModel(Base):
    __tablename__ = "guest_devices"
    id = Column(String(32), primary_key=True)
    user_id = Column(Integer, ForeignKey("guest_profiles.user_id", ondelete="CASCADE"), nullable=False, index=True)
    token_hash = Column(LargeBinary(32), unique=True, nullable=False)
    expires_at = Column(Integer, index=True, nullable=False)


class GuestTransferModel(Base):
    __tablename__ = "guest_transfers"
    user_id = Column(Integer, ForeignKey("guest_profiles.user_id", ondelete="CASCADE"), primary_key=True)
    code_hash = Column(LargeBinary(32), unique=True, nullable=False)
    expires_at = Column(Integer, index=True, nullable=False)


class PostModel(Base):
    __tablename__ = "posts"

    id = Column(Integer, primary_key=True, index=True)
    title = Column(String(150), nullable=False)
    content = Column(Text, nullable=False)
    author = Column(String(50), nullable=False)
    created_at = Column(DateTime, default=lambda: datetime.now(timezone.utc), nullable=True)


class PostcardModel(Base):
    """仅保留分享时的文字和预设编号，不复制背景图、录音或用户信息。"""
    __tablename__ = "postcards"

    code = Column(String(12), primary_key=True)
    fingerprint = Column(String(64), unique=True, nullable=False)
    payload = Column(Text, nullable=False)
    created_at = Column(DateTime, default=lambda: datetime.now(timezone.utc), index=True, nullable=False)


class WishTreeModel(Base):
    """每棵树有独立的分享短码，只有登录的树主能修改设置。"""
    __tablename__ = "wish_trees"

    code = Column(String(12), primary_key=True)
    owner_id = Column(Integer, ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True)
    name = Column(String(32), nullable=False)
    invitation = Column(String(120), nullable=False)
    scene = Column(String(32), nullable=False)
    seed = Column(Integer, nullable=False)
    accepting = Column(Boolean, nullable=False)
    created_at = Column(Integer, nullable=False)


class WishTreePreferencesModel(Base):
    """主树和博主公开展示独立选择，删除树后只清除对应选择。"""
    __tablename__ = "wish_tree_preferences"

    owner_id = Column(Integer, ForeignKey("users.id", ondelete="CASCADE"), primary_key=True)
    primary_code = Column(String(12), ForeignKey("wish_trees.code", ondelete="SET NULL"), index=True)
    featured_code = Column(String(12), ForeignKey("wish_trees.code", ondelete="SET NULL"), index=True)


class WishTreeMembersOnlyModel(Base):
    """只记录限制登录后挂件的树，旧树继续允许访客参与。"""
    __tablename__ = "wish_tree_members_only"

    tree_code = Column(String(12), ForeignKey("wish_trees.code", ondelete="CASCADE"), primary_key=True)


class WishItemModel(Base):
    """公开外观和封存的礼物分开，浏览整棵树时不取图片和信件正文。"""
    __tablename__ = "wish_items"

    id = Column(String(12), primary_key=True)
    tree_code = Column(String(12), ForeignKey("wish_trees.code", ondelete="CASCADE"), index=True, nullable=False)
    created_at = Column(Integer, nullable=False)
    kind = Column(String(48), nullable=False)
    position = Column(JSON, nullable=False)
    nickname = Column(String(24), nullable=False)
    anonymous = Column(Boolean, nullable=False)
    private = Column(Boolean, nullable=False)
    unlock_at = Column(Integer, nullable=True)
    question = Column(String(120), nullable=False)
    choices = Column(JSON, nullable=False)
    hint = Column(String(100), nullable=False)
    has_message = Column(Boolean, nullable=False)
    has_image = Column(Boolean, nullable=False)
    has_gift = Column(Boolean, nullable=False)
    answer_digest = deferred(Column(LargeBinary, nullable=True))
    message = deferred(Column(Text, nullable=False), group="letter")
    gift = deferred(Column(LargeBinary, nullable=True), group="letter")
    image = deferred(Column(LargeBinary, nullable=True))


class WishItemWithdrawalModel(Base):
    """只保留撤回凭据的摘要，挂件取下后自动清理。"""
    __tablename__ = "wish_item_withdrawals"

    item_id = Column(String(12), ForeignKey("wish_items.id", ondelete="CASCADE"), primary_key=True)
    digest = Column(LargeBinary(32), nullable=False)


class LikeModel(Base):
    __tablename__ = "likes"

    id = Column(Integer, primary_key=True, index=True)
    post_id = Column(Integer, ForeignKey("posts.id", ondelete="CASCADE"), nullable=False, index=True)
    user_id = Column(Integer, ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True)
    created_at = Column(DateTime, default=lambda: datetime.now(timezone.utc), nullable=True)

    __table_args__ = (UniqueConstraint("post_id", "user_id", name="uq_post_user_like"),)


class CommentModel(Base):
    __tablename__ = "comments"

    id = Column(Integer, primary_key=True, index=True)
    post_id = Column(Integer, ForeignKey("posts.id", ondelete="CASCADE"), nullable=False, index=True)
    user_id = Column(Integer, ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True)
    author = Column(String(50), nullable=False)
    content = Column(Text, nullable=False)
    created_at = Column(DateTime, default=lambda: datetime.now(timezone.utc), nullable=True)


class PersonalPostModel(Base):
    __tablename__ = "personal_posts"

    id = Column(Integer, primary_key=True, index=True)
    content = Column(Text, nullable=False)
    image_urls = Column(Text, nullable=True)
    file_urls = Column(Text, nullable=True)
    author = Column(String(50), nullable=False)
    created_at = Column(DateTime, default=lambda: datetime.now(timezone.utc), nullable=True)


class ResourceModel(Base):
    __tablename__ = "resources"

    id = Column(Integer, primary_key=True, index=True)
    title = Column(String(150), nullable=False)
    description = Column(Text, nullable=True)
    file_url = Column(Text, nullable=False)
    file_name = Column(String(255), nullable=False)
    category = Column(String(50), nullable=False)
    author = Column(String(50), nullable=False)
    created_at = Column(DateTime, default=lambda: datetime.now(timezone.utc), nullable=True)


class PersonalLikeModel(Base):
    __tablename__ = "personal_likes"

    id = Column(Integer, primary_key=True, index=True)
    personal_post_id = Column(Integer, ForeignKey("personal_posts.id", ondelete="CASCADE"), nullable=False, index=True)
    user_id = Column(Integer, ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True)
    created_at = Column(DateTime, default=lambda: datetime.now(timezone.utc), nullable=True)

    __table_args__ = (UniqueConstraint("personal_post_id", "user_id", name="uq_personal_post_user_like"),)


class PersonalCommentModel(Base):
    __tablename__ = "personal_comments"

    id = Column(Integer, primary_key=True, index=True)
    personal_post_id = Column(Integer, ForeignKey("personal_posts.id", ondelete="CASCADE"), nullable=False, index=True)
    user_id = Column(Integer, ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True)
    author = Column(String(50), nullable=False)
    content = Column(Text, nullable=False)
    created_at = Column(DateTime, default=lambda: datetime.now(timezone.utc), nullable=True)


class ResourceStarModel(Base):
    __tablename__ = "resource_stars"

    id = Column(Integer, primary_key=True, index=True)
    resource_id = Column(Integer, ForeignKey("resources.id", ondelete="CASCADE"), nullable=False, index=True)
    user_id = Column(Integer, ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True)
    created_at = Column(DateTime, default=lambda: datetime.now(timezone.utc), nullable=True)

    __table_args__ = (UniqueConstraint("resource_id", "user_id", name="uq_resource_user_star"),)


# ── 不背单词 Vocab Models ──


class VocabSetModel(Base):
    __tablename__ = "vocab_sets"

    id = Column(Integer, primary_key=True, index=True)
    name = Column(String(100), nullable=False)
    description = Column(Text, nullable=True)
    word_count = Column(Integer, default=0)
    user_id = Column(Integer, ForeignKey("users.id", ondelete="SET NULL"), nullable=True)
    created_at = Column(DateTime, default=lambda: datetime.now(timezone.utc), nullable=True)
    status = Column(String(20), default="completed")  # pending/processing/completed/error
    error_message = Column(Text, nullable=True)
    processing_expires_at = Column(DateTime, nullable=True)
    processing_deadline_at = Column(DateTime, nullable=True)
    processing_finished_at = Column(DateTime, nullable=True)
    parse_stage = Column(String(20), nullable=True)
    parse_progress_pct = Column(Integer, default=0)
    parse_stage_progress_pct = Column(Integer, default=0)
    processed_words = Column(Integer, default=0)
    total_words = Column(Integer, default=0)
    completed_batches = Column(Integer, default=0)
    total_batches = Column(Integer, default=0)
    progress_message = Column(Text, nullable=True)


class VocabWordModel(Base):
    __tablename__ = "vocab_words"

    id = Column(Integer, primary_key=True, index=True)
    set_id = Column(Integer, ForeignKey("vocab_sets.id", ondelete="CASCADE"), nullable=False, index=True)
    word = Column(String(100), nullable=False)
    pos = Column(String(30), nullable=True)
    def_en = Column(Text, nullable=True)
    def_zh = Column(Text, nullable=True)
    example_en = Column(Text, nullable=True)
    example_zh = Column(Text, nullable=True)
    is_phrase = Column(Integer, default=0)  # 0=word, 1=phrase
    sort_order = Column(Integer, default=0)


class VocabProgressModel(Base):
    __tablename__ = "vocab_progress"

    id = Column(Integer, primary_key=True, index=True)
    user_id = Column(Integer, ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True)
    word_id = Column(Integer, ForeignKey("vocab_words.id", ondelete="CASCADE"), nullable=False, index=True)
    stage = Column(Integer, default=0)  # 0=needs review, 1=mastered
    correct_count = Column(Integer, default=0)
    wrong_count = Column(Integer, default=0)
    spelling_passed = Column(Integer, default=0)  # 0/1
    last_reviewed = Column(Integer, default=0)  # unix timestamp ms

    __table_args__ = (UniqueConstraint("user_id", "word_id", name="uq_user_word_progress"),)
