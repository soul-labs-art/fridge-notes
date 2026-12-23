"""Add anonymous, time-travel-aware note likes."""

import sqlalchemy as sa
from alembic import op

revision = "0006_note_likes"
down_revision = "0005_cumulative_visits"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "note_likes",
        sa.Column("id", sa.BigInteger(), sa.Identity(always=True), primary_key=True),
        sa.Column(
            "note_id", sa.Uuid(), sa.ForeignKey("notes.id", ondelete="CASCADE"), nullable=False
        ),
        sa.Column("liker_hash", sa.LargeBinary(), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("removed_at", sa.DateTime(timezone=True), nullable=True),
    )
    op.create_index(
        "uq_note_likes_active",
        "note_likes",
        ["note_id", "liker_hash"],
        unique=True,
        postgresql_where=sa.text("liker_hash IS NOT NULL AND removed_at IS NULL"),
    )
    op.create_index("ix_note_likes_note_created", "note_likes", ["note_id", "created_at"])
    op.create_index(
        "ix_note_likes_hash_created",
        "note_likes",
        ["liker_hash", "created_at"],
        postgresql_where=sa.text("liker_hash IS NOT NULL"),
    )
    op.create_index(
        "ix_note_likes_hash_removed",
        "note_likes",
        ["liker_hash", "removed_at"],
        postgresql_where=sa.text("liker_hash IS NOT NULL AND removed_at IS NOT NULL"),
    )


def downgrade() -> None:
    op.drop_table("note_likes")
