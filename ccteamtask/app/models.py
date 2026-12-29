"""Pydantic v2 请求模型：请求字段 snake_case，响应 DTO 驼峰。"""
from __future__ import annotations

import re
from datetime import datetime
from typing import Any, Literal

from pydantic import BaseModel, ConfigDict, Field, field_validator, model_validator

Role = Literal["system_admin", "task_admin", "task_owner"]
UserStatus = Literal["active", "disabled"]
TaskStatus = Literal["待启动", "进行中", "已完成", "暂停", "取消"]
TASK_STATUSES = ("待启动", "进行中", "已完成", "暂停", "取消")

_DATE_FORMAT = "%Y-%m-%d"


def _check_date(value: str | None) -> str | None:
    if value is None:
        return None
    try:
        datetime.strptime(value, _DATE_FORMAT)
    except (TypeError, ValueError):
        raise ValueError("日期格式必须为 YYYY-MM-DD")
    return value


class ApiModel(BaseModel):
    model_config = ConfigDict(extra="forbid")


class AdminUserCreate(ApiModel):
    name: str = Field(min_length=1, max_length=100)
    role: Role

    @field_validator("name")
    @classmethod
    def _strip_name(cls, value: str) -> str:
        value = value.strip()
        if not value:
            raise ValueError("用户名不能为空")
        return value


class AdminUserPatch(ApiModel):
    name: str | None = Field(default=None, min_length=1, max_length=100)
    role: Role | None = None
    status: UserStatus | None = None

    @field_validator("name", "role", "status", mode="before")
    @classmethod
    def _reject_null(cls, value):
        if value is None:
            raise ValueError("字段不能为 null")
        return value

    @field_validator("name")
    @classmethod
    def _strip_name(cls, value: str) -> str:
        value = value.strip()
        if not value:
            raise ValueError("用户名不能为空")
        return value


class TaskTypeCreate(ApiModel):
    code: str = Field(min_length=1, max_length=4)
    name: str = Field(min_length=1, max_length=100)

    @field_validator("code")
    @classmethod
    def _code(cls, value: str) -> str:
        value = value.strip().upper()
        if not re.fullmatch(r"[A-Z]{1,4}", value):
            raise ValueError("任务类型编码必须为 1-4 位大写字母")
        return value

    @field_validator("name")
    @classmethod
    def _name(cls, value: str) -> str:
        value = value.strip()
        if not value:
            raise ValueError("任务类型名称不能为空")
        return value


class TaskTypeUpdate(ApiModel):
    code: str | None = Field(default=None, min_length=1, max_length=4)
    name: str | None = Field(default=None, min_length=1, max_length=100)

    @field_validator("code", "name", mode="before")
    @classmethod
    def _reject_null(cls, value):
        if value is None:
            raise ValueError("字段不能为 null")
        return value

    @field_validator("code")
    @classmethod
    def _code(cls, value: str) -> str:
        value = value.strip().upper()
        if not re.fullmatch(r"[A-Z]{1,4}", value):
            raise ValueError("任务类型编码必须为 1-4 位大写字母")
        return value

    @field_validator("name")
    @classmethod
    def _name(cls, value: str) -> str:
        value = value.strip()
        if not value:
            raise ValueError("任务类型名称不能为空")
        return value

    @model_validator(mode="after")
    def _require_field(self):
        if self.code is None and self.name is None:
            raise ValueError("至少提供 code 或 name")
        return self


class TaskRevBody(ApiModel):
    base_rev: int


class TaskAssignBody(ApiModel):
    base_rev: int
    owner_id: int


class TaskMoveBody(ApiModel):
    base_rev: int
    parent_id: str | None = None


class TaskCreate(ApiModel):
    code: str = Field(min_length=1, max_length=100)
    name: str = Field(min_length=1, max_length=200)
    parent_id: str | None = None
    owner_id: int | None = None
    task_type: str | None = Field(default=None, max_length=64)
    task_tag: str | None = Field(default=None, max_length=500)
    status: TaskStatus = "待启动"
    planned_date: str | None = None
    actual_date: str | None = None
    workload: float | None = Field(default=None, ge=0)
    co_owners: str | None = Field(default=None, max_length=500)
    progress: str | None = Field(default=None, max_length=5000)
    risk_next: str | None = Field(default=None, max_length=5000)
    deliverable: str | None = Field(default=None, max_length=5000)

    @field_validator("code")
    @classmethod
    def _strip_code(cls, value: str) -> str:
        value = value.strip()
        if not value:
            raise ValueError("任务ID不能为空")
        return value

    @field_validator("name")
    @classmethod
    def _strip_name(cls, value: str) -> str:
        value = value.strip()
        if not value:
            raise ValueError("任务名称不能为空")
        return value

    @field_validator("planned_date", "actual_date")
    @classmethod
    def _date(cls, value: str | None) -> str | None:
        return _check_date(value)


class TaskPatch(ApiModel):
    base_rev: int
    code: str | None = Field(default=None, min_length=1, max_length=100)
    name: str | None = Field(default=None, min_length=1, max_length=200)
    task_type: str | None = Field(default=None, max_length=64)
    task_tag: str | None = Field(default=None, max_length=500)
    status: TaskStatus | None = None
    planned_date: str | None = None
    actual_date: str | None = None
    workload: float | None = Field(default=None, ge=0)
    co_owners: str | None = Field(default=None, max_length=500)
    progress: str | None = Field(default=None, max_length=5000)
    risk_next: str | None = Field(default=None, max_length=5000)
    deliverable: str | None = Field(default=None, max_length=5000)

    @field_validator("code", "name", "status", mode="before")
    @classmethod
    def _reject_null(cls, value):
        if value is None:
            raise ValueError("字段不能为 null")
        return value

    @field_validator("code")
    @classmethod
    def _strip_code(cls, value: str) -> str:
        value = value.strip()
        if not value:
            raise ValueError("任务ID不能为空")
        return value

    @field_validator("name")
    @classmethod
    def _strip_name(cls, value: str) -> str:
        value = value.strip()
        if not value:
            raise ValueError("任务名称不能为空")
        return value

    @field_validator("planned_date", "actual_date")
    @classmethod
    def _date(cls, value: str | None) -> str | None:
        return _check_date(value)


class BackupRestoreBody(ApiModel):
    backup_id: str = Field(min_length=1, max_length=500)

    @field_validator("backup_id")
    @classmethod
    def _strip_backup_id(cls, value: str) -> str:
        value = value.strip()
        if not value:
            raise ValueError("备份ID不能为空")
        return value


MigrationMode = Literal["overwrite", "merge", "selective"]
MigrationDomain = Literal["users", "tasks", "audit"]


class MigrationPreviewBody(ApiModel):
    snapshot: dict[str, Any]
    mode: MigrationMode
    domains: list[MigrationDomain] = Field(default_factory=list)


class MigrationRestoreBody(MigrationPreviewBody):
    commit_id: str | None = Field(default=None, max_length=100)


class HelpUpdate(ApiModel):
    title: str = Field(min_length=1, max_length=200)
    content: str = Field(min_length=1, max_length=200000)

    @field_validator("title")
    @classmethod
    def _title(cls, value: str) -> str:
        value = value.strip()
        if not value:
            raise ValueError("帮助文档标题不能为空")
        return value

    @field_validator("content")
    @classmethod
    def _content(cls, value: str) -> str:
        if not value.strip():
            raise ValueError("帮助文档内容不能为空")
        return value


class FeedbackCreate(ApiModel):
    title: str = Field(min_length=1, max_length=200)
    content: str = Field(min_length=1, max_length=5000)

    @field_validator("title")
    @classmethod
    def _title(cls, value: str) -> str:
        value = value.strip()
        if not value:
            raise ValueError("反馈标题不能为空")
        return value

    @field_validator("content")
    @classmethod
    def _content(cls, value: str) -> str:
        value = value.strip()
        if not value:
            raise ValueError("反馈内容不能为空")
        return value


class FeedbackUpdate(ApiModel):
    title: str | None = Field(default=None, min_length=1, max_length=200)
    content: str | None = Field(default=None, min_length=1, max_length=5000)

    @field_validator("title", "content", mode="before")
    @classmethod
    def _reject_null(cls, value):
        if value is None:
            raise ValueError("字段不能为 null")
        return value

    @field_validator("title")
    @classmethod
    def _title(cls, value: str) -> str:
        value = value.strip()
        if not value:
            raise ValueError("反馈标题不能为空")
        return value

    @field_validator("content")
    @classmethod
    def _content(cls, value: str) -> str:
        value = value.strip()
        if not value:
            raise ValueError("反馈内容不能为空")
        return value

    @model_validator(mode="after")
    def _require_field(self):
        if self.title is None and self.content is None:
            raise ValueError("至少提供 title 或 content")
        return self
