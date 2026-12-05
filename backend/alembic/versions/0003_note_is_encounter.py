"""Mark which notes record a visit and derive patients.last_visit from them.

Revision ID: 0003_note_is_encounter
Revises: 0002_agent_tasks
Create Date: 2026-12-04 12:00:00.000000

Before this, any new note (even one with no encounter time, which the server
stamped "now") moved last_visit forward, deleting a note never moved it back, and a
patient edit could write back a stale copy. Notes written before this migration have
no record of whether the clinician gave an encounter time, so visit-category notes
count as visits and lab/medication notes don't.
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "0003_note_is_encounter"
down_revision: str | None = "0002_agent_tasks"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.add_column(
        "patient_notes",
        sa.Column("is_encounter", sa.Boolean(), nullable=False, server_default=sa.false()),
    )
    op.execute(
        "UPDATE patient_notes SET is_encounter = TRUE WHERE category IN ('progress', 'consultation', 'discharge')"
    )
    op.execute(
        "UPDATE patients SET last_visit = ("
        "  SELECT MAX(n.note_timestamp) FROM patient_notes n"
        "  WHERE n.patient_id = patients.id AND n.is_encounter"
        ")"
    )


def downgrade() -> None:
    op.drop_column("patient_notes", "is_encounter")
