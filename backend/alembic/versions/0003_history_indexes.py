"""Index the predicates of the current and the as-of view and of the calendar."""

from alembic import op

revision = "0003_history_indexes"
down_revision = "0002_reports_and_abuse_guards"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_index(
        "ix_notes_fridge_status_expires_at", "notes", ["fridge_id", "status", "expires_at"]
    )
    op.create_index("ix_notes_fridge_created_at", "notes", ["fridge_id", "created_at"])


def downgrade() -> None:
    op.drop_index("ix_notes_fridge_created_at", table_name="notes")
    op.drop_index("ix_notes_fridge_status_expires_at", table_name="notes")
