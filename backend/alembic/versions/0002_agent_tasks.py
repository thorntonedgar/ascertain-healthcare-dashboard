"""Add agent_tasks table for Redis-queued AI clinical operations workflows.

Revision ID: 0002_agent_tasks
Revises: 0001_initial_schema
Create Date: 2026-12-01 11:09:00.000000
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "0002_agent_tasks"
down_revision: str | None = "0001_initial_schema"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.create_table(
        "agent_tasks",
        sa.Column("id", sa.String(length=36), primary_key=True),
        sa.Column(
            "patient_id",
            sa.String(length=36),
            sa.ForeignKey("patients.id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column("workflow_type", sa.String(length=32), nullable=False),
        sa.Column("payer_name", sa.String(length=120), nullable=False),
        sa.Column("procedure_or_service", sa.String(length=255), nullable=False),
        sa.Column("clinical_context", sa.Text(), nullable=False, server_default=""),
        sa.Column("status", sa.String(length=24), nullable=False, server_default="queued"),
        sa.Column("confidence_score", sa.Float(), nullable=True),
        sa.Column("icd10_codes", sa.JSON(), nullable=False),
        sa.Column("cpt_codes", sa.JSON(), nullable=False),
        sa.Column("guardrail_flags", sa.JSON(), nullable=False),
        sa.Column("escalation_reason", sa.Text(), nullable=True),
        sa.Column("output_artifact", sa.Text(), nullable=True),
        sa.Column("source", sa.String(length=24), nullable=True),
        sa.Column("model", sa.String(length=80), nullable=True),
        sa.Column("queued_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("started_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("completed_at", sa.DateTime(timezone=True), nullable=True),
    )
    op.create_index("ix_agent_tasks_patient_id", "agent_tasks", ["patient_id"])
    op.create_index("ix_agent_tasks_status", "agent_tasks", ["status"])
    op.create_index("ix_agent_tasks_queued_at", "agent_tasks", ["queued_at"])


def downgrade() -> None:
    op.drop_index("ix_agent_tasks_queued_at", table_name="agent_tasks")
    op.drop_index("ix_agent_tasks_status", table_name="agent_tasks")
    op.drop_index("ix_agent_tasks_patient_id", table_name="agent_tasks")
    op.drop_table("agent_tasks")
