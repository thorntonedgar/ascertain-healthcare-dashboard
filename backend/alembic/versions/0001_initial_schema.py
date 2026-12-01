"""Initial patients and patient_notes schema.

Revision ID: 0001_initial_schema
Revises:
Create Date: 2026-12-01 10:50:00.000000
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "0001_initial_schema"
down_revision: str | None = None
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.create_table(
        "patients",
        sa.Column("id", sa.String(length=36), primary_key=True),
        sa.Column("mrn", sa.String(length=32), nullable=False),
        sa.Column("first_name", sa.String(length=100), nullable=False),
        sa.Column("last_name", sa.String(length=100), nullable=False),
        sa.Column("date_of_birth", sa.Date(), nullable=False),
        sa.Column("email", sa.String(length=255), nullable=False),
        sa.Column("phone", sa.String(length=40), nullable=False),
        sa.Column("address", sa.String(length=500), nullable=False),
        sa.Column("blood_type", sa.String(length=16), nullable=False, server_default="Unknown"),
        sa.Column("status", sa.String(length=24), nullable=False, server_default="active"),
        sa.Column("allergies", sa.JSON(), nullable=False),
        sa.Column("conditions", sa.JSON(), nullable=False),
        sa.Column("last_visit", sa.DateTime(timezone=True), nullable=True),
        sa.Column("version", sa.Integer(), nullable=False, server_default="1"),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
    )
    op.create_index("ix_patients_mrn", "patients", ["mrn"], unique=True)
    op.create_index("ix_patients_status", "patients", ["status"])
    op.create_index("ix_patients_last_name_first_name", "patients", ["last_name", "first_name"])
    op.create_index("ix_patients_last_visit", "patients", ["last_visit"])

    op.create_table(
        "patient_notes",
        sa.Column("id", sa.String(length=36), primary_key=True),
        sa.Column(
            "patient_id",
            sa.String(length=36),
            sa.ForeignKey("patients.id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column("author", sa.String(length=120), nullable=False, server_default="Attending Clinician"),
        sa.Column("category", sa.String(length=32), nullable=False, server_default="progress"),
        sa.Column("content", sa.Text(), nullable=False),
        sa.Column("note_timestamp", sa.DateTime(timezone=True), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
    )
    op.create_index("ix_patient_notes_patient_id", "patient_notes", ["patient_id"])
    op.create_index("ix_patient_notes_patient_ts", "patient_notes", ["patient_id", "note_timestamp"])


def downgrade() -> None:
    op.drop_index("ix_patient_notes_patient_ts", table_name="patient_notes")
    op.drop_index("ix_patient_notes_patient_id", table_name="patient_notes")
    op.drop_table("patient_notes")
    op.drop_index("ix_patients_last_visit", table_name="patients")
    op.drop_index("ix_patients_last_name_first_name", table_name="patients")
    op.drop_index("ix_patients_status", table_name="patients")
    op.drop_index("ix_patients_mrn", table_name="patients")
    op.drop_table("patients")
