"""Create fridges and notes and seed the global fridge."""

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision = "0001_initial_fridge"
down_revision = None
branch_labels = None
depends_on = None

paper_shape = postgresql.ENUM(
    "square", "heart", "flower", "star", "cloud", "circle", name="paper_shape"
)
note_status = postgresql.ENUM("visible", "hidden", "fallen", name="note_status")


def upgrade() -> None:
    op.create_table(
        "fridges",
        sa.Column("id", sa.Uuid(), primary_key=True),
        sa.Column("slug", sa.Text(), nullable=False, unique=True),
        sa.Column("name", sa.Text(), nullable=False),
        sa.Column("capacity", sa.Integer(), nullable=False),
        sa.Column("note_ttl", sa.Interval(), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
    )
    op.create_table(
        "notes",
        sa.Column("id", sa.Uuid(), primary_key=True),
        sa.Column("fridge_id", sa.Uuid(), sa.ForeignKey("fridges.id"), nullable=False),
        sa.Column("text", postgresql.JSONB(none_as_null=True), nullable=True),
        sa.Column("paper", sa.Text(), nullable=False),
        sa.Column("paper_shape", paper_shape, nullable=False),
        sa.Column("x", sa.REAL(), nullable=False),
        sa.Column("y", sa.REAL(), nullable=False),
        sa.Column("rotation", sa.REAL(), nullable=False),
        sa.Column("drawing", postgresql.JSONB(), nullable=False),
        sa.Column("stickers", postgresql.JSONB(), nullable=False),
        sa.Column("author_hash", sa.LargeBinary(), nullable=True),
        sa.Column("status", note_status, nullable=False),
        sa.Column("report_count", sa.Integer(), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("expires_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("fell_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("z", sa.BigInteger(), sa.Identity(always=True), nullable=False, unique=True),
    )
    op.create_index(
        "ix_notes_fridge_status_created_at", "notes", ["fridge_id", "status", "created_at"]
    )
    op.execute(
        """
        INSERT INTO fridges (id, slug, name, capacity, note_ttl, created_at)
        VALUES ('c5a7066f-83f4-480a-9961-67365f16bc83', 'global', 'Global Fridge',
                150, INTERVAL '7 days', CURRENT_TIMESTAMP)
        """
    )


def downgrade() -> None:
    op.drop_index("ix_notes_fridge_status_created_at", table_name="notes")
    op.drop_table("notes")
    op.drop_table("fridges")
    note_status.drop(op.get_bind())
    paper_shape.drop(op.get_bind())
