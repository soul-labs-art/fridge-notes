"""Add note reports, the per-fridge report threshold and the indexes the rate limits read."""

import sqlalchemy as sa
from alembic import op

revision = "0002_reports_and_abuse_guards"
down_revision = "0001_initial_fridge"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column(
        "fridges",
        sa.Column("report_threshold", sa.Integer(), nullable=False, server_default=sa.text("3")),
    )
    op.create_table(
        "note_reports",
        sa.Column("note_id", sa.Uuid(), sa.ForeignKey("notes.id"), primary_key=True),
        sa.Column("reporter_hash", sa.LargeBinary(), primary_key=True),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
    )
    op.create_index(
        "ix_note_reports_reporter_hash_created_at",
        "note_reports",
        ["reporter_hash", "created_at"],
    )
    op.create_index("ix_notes_author_hash_created_at", "notes", ["author_hash", "created_at"])


def downgrade() -> None:
    op.drop_index("ix_notes_author_hash_created_at", table_name="notes")
    op.drop_index("ix_note_reports_reporter_hash_created_at", table_name="note_reports")
    op.drop_table("note_reports")
    op.drop_column("fridges", "report_threshold")
