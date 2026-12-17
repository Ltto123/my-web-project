from pydantic import AfterValidator, BaseModel, ConfigDict, Field, field_validator, model_validator
from typing import Annotated, Any, List, Optional
import unicodedata


class HttpResponseSchema(BaseModel):
    code: int
    msg: str
    data: Optional[Any] = None


class PostcardSchema(BaseModel):
    """与明信片第一版预设顺序一致，0 表示没有关联文章。"""
    model_config = ConfigDict(strict=True, extra="forbid")

    text: str = Field(min_length=1, max_length=60)
    effect: int = Field(ge=0, le=3)
    scene: int = Field(ge=0, le=4)
    sound: int = Field(ge=0, le=8)
    post_id: int = Field(ge=0, le=9007199254740991)

    @field_validator("text")
    @classmethod
    def validate_text(cls, value: str) -> str:
        if not value.replace("\ufeff", "").strip() or any(
            ord(c) < 32 or 127 <= ord(c) <= 159
            or "\u202a" <= c <= "\u202e" or "\u2066" <= c <= "\u2069"
            for c in value
        ):
            raise ValueError("请输入一行有效的文字")
        return value


class _TreeInput(BaseModel):
    model_config = ConfigDict(
        strict=True, extra="forbid", allow_inf_nan=False, str_strip_whitespace=True
    )


class TreeSettings(_TreeInput):
    name: str = Field(default="心愿圣诞树", min_length=1, max_length=32)
    invitation: str = Field(default="", max_length=120)
    scene: str = Field(default="forest", pattern=r"^[a-z0-9_-]{1,32}$")
    seed: int = Field(default=0, ge=0, le=4294967295)
    accepting: bool = True
    members_only: bool = False
    primary: bool = False
    featured: bool = False


class ItemPosition(_TreeInput):
    x: float = Field(default=0.5, ge=0, le=1)
    y: float = Field(default=0.5, ge=0, le=1)
    scale: float = Field(default=1.0, ge=0.3, le=3)
    rotation: float = Field(default=0.0, ge=-360, le=360)


MAX_TREE_ITEMS = 80
MAX_TREE_IMAGE_BYTES = 96 * 1024
TreeImage = Annotated[str, Field(max_length=4 * (MAX_TREE_IMAGE_BYTES // 3) + 24)]
TreeChoice = Annotated[str, Field(min_length=1, max_length=60)]


class TreeItemInput(ItemPosition):
    kind: str = Field(pattern=r"^[A-Za-z0-9_-]{1,48}$")
    nickname: str = Field(default="", max_length=24)
    anonymous: bool = False
    private: bool = False
    unlock_at: Optional[int] = Field(default=None, ge=0, le=253402300799999)
    message: str = Field(default="", max_length=500)
    question: str = Field(default="", max_length=120)
    hint: str = Field(default="", max_length=100)
    choices: list[TreeChoice] = Field(default_factory=list, max_length=6)
    answer: str = Field(default="", max_length=100)
    image: Optional[TreeImage] = None
    gift: Optional[TreeImage] = None

    @model_validator(mode="after")
    def validate_question(self):
        if bool(self.question) != bool(self.answer) or self.hint and not self.question:
            raise ValueError("问题和答案请一起填写。")
        if self.choices:
            options = {choice.casefold() for choice in self.choices}
            if len(options) < 2 or len(options) != len(self.choices) or self.answer.casefold() not in options:
                raise ValueError("请填写不同的选项并选择正确答案。")
        return self


class TreeCreateInput(TreeSettings):
    items: list[TreeItemInput] = Field(default_factory=list, max_length=MAX_TREE_ITEMS)


class TreeOpenInput(_TreeInput):
    answer: str = Field(default="", max_length=100)


class TreeWithdrawInput(_TreeInput):
    token: str = Field(pattern=r"^[A-Za-z0-9_-]{43}$")


class PasswordInputSchema(BaseModel):
    model_config = ConfigDict(hide_input_in_errors=True)

    @field_validator("password", "current_password", "new_password", check_fields=False)
    @classmethod
    def validate_password_bytes(cls, value: str) -> str:
        # bcrypt 的上限按 UTF-8 字节计算，中文密码也必须在这里检查。
        if len(value.encode("utf-8")) > 72:
            raise ValueError("密码的 UTF-8 长度不能超过 72 字节")
        return value


def _single_line_password(value: str) -> str:
    if not value.strip() or any(char in value for char in ("\n", "\r", "\x00")):
        raise ValueError("请使用一行有效文字作为新密码")
    return value


# 仅限制新设置的密码，登录及验证原密码时仍按旧规则处理。
NewPassword = Annotated[str, Field(min_length=6), AfterValidator(_single_line_password)]


def _clean_username(value):
    if not isinstance(value, str):
        return value
    if any(unicodedata.category(c) in {"Cc", "Cf", "Zl", "Zp"} for c in value):
        raise ValueError("用户名不能包含控制符")
    value = value.strip()
    if any(c.isspace() for c in value):
        raise ValueError("用户名不能包含空格")
    return value


class UserRegisterSchema(PasswordInputSchema):
    username: str = Field(..., min_length=3, max_length=20, description="用户名")
    password: NewPassword = Field(..., repr=False, description="登录密码")
    _normalize = field_validator("username", mode="before")(_clean_username)


class UserLoginSchema(PasswordInputSchema):
    username: str = Field(..., max_length=50, description="用户名")
    password: str = Field(..., repr=False, description="登录密码")


class GuestActionSchema(BaseModel):
    model_config = ConfigDict(extra="forbid", hide_input_in_errors=True)


class GuestCreateSchema(GuestActionSchema):
    nickname: str = Field(min_length=2, max_length=20)
    _normalize = field_validator("nickname", mode="before")(_clean_username)


class GuestRedeemSchema(GuestActionSchema):
    code: str = Field(pattern=r"^[0-9]{8}$", repr=False)


class GuestUpgradeSchema(PasswordInputSchema):
    model_config = ConfigDict(extra="forbid")
    password: NewPassword = Field(repr=False)


class ChangePasswordSchema(PasswordInputSchema):
    model_config = ConfigDict(extra="forbid")
    current_password: str = Field(min_length=1, repr=False)
    new_password: NewPassword = Field(repr=False)


class PostCreateSchema(BaseModel):
    title: str = Field(..., description="文章标题")
    content: str = Field(..., description="文章正文")
    author: Optional[str] = Field(None, description="兼容旧客户端，服务端以登录用户为作者")


class CommentCreateSchema(BaseModel):
    content: str = Field(..., min_length=1, max_length=500, description="评论内容")


class PersonalPostCreateSchema(BaseModel):
    content: str = Field(..., min_length=1, description="个人内容正文")
    image_urls: Optional[List[str]] = Field(None, description="图片 URL 列表")
    file_urls: Optional[List[str]] = Field(None, description="文件 URL 列表")


class ResourceCreateSchema(BaseModel):
    title: str = Field(..., min_length=1, max_length=150, description="资源标题")
    description: Optional[str] = Field(None, description="资源描述")
    category: str = Field(..., description="分类")
    file_url: str = Field(..., description="文件 URL")
    file_name: str = Field(..., description="文件名")


class PersonalCommentCreateSchema(BaseModel):
    content: str = Field(..., min_length=1, max_length=500, description="评论内容")


class StarToggleSchema(BaseModel):
    pass  # 保留占位，兼容其他可能的引用


# ── 不背单词 Vocab Schemas ──


class VocabWordOut(BaseModel):
    id: int
    word: str
    pos: Optional[str] = None
    def_en: Optional[str] = None
    def_zh: Optional[str] = None
    example_en: Optional[str] = None
    example_zh: Optional[str] = None
    is_phrase: int = 0
    sort_order: int = 0


class VocabSetOut(BaseModel):
    id: int
    name: str
    description: Optional[str] = None
    word_count: int = 0
    user_id: Optional[int] = None
    created_at: Optional[str] = None


class VocabSetDetailOut(VocabSetOut):
    words: List[VocabWordOut] = []


class VocabProgressOut(BaseModel):
    word_id: int
    stage: int = 0
    correct_count: int = 0
    wrong_count: int = 0
    spelling_passed: int = 0


class VocabProgressUpdate(BaseModel):
    word_id: int = Field(..., gt=0)
    stage: int = Field(0, ge=0, le=1)
    correct_count: int = Field(0, ge=0, le=2147483647)
    wrong_count: int = Field(0, ge=0, le=2147483647)


class VocabSpellUpdate(BaseModel):
    word_id: int = Field(..., gt=0)
